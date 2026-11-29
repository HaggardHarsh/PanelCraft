import { useSyncExternalStore } from 'react';
import { executeCommand, firstSceneId, type Command, type CommandResult } from '../domain/commands';
import { closeGroup, emptyHistory, record, redo, undo, type History } from '../domain/history';
import { findLayer } from '../domain/layers';
import { locatePanel } from '../domain/resolve';
import type { ID, Project } from '../domain/types';
import { logError, saveProject, SaveConflictError } from '../persistence/db';
import { DEFAULT_TOOLS, type ToolState } from '../draw/tools';
import type { PixelSelection } from '../draw/selection';

export const AUTOSAVE_DELAY_MS = 500;

export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'failed';
export type Workspace = 'write' | 'draw' | 'publish';

export type Selection = { kind: 'panel' } | { kind: 'layer'; layerId: ID; also: ID[] } | null;

export interface EditorState {
  project: Project;
  history: History;
  workspace: Workspace;
  /** Active scene, kept when the scene has no panels. */
  sceneId: ID;
  panelId: ID | null;
  selection: Selection;
  /** Paint on the active layer's raster mask instead of its pixels. */
  maskEdit: boolean;
  tool: ToolState;
  pixelSelection: PixelSelection | null;
  zoom: number | 'fit';
  saveStatus: SaveStatus;
  saveError: string | null;
  conflict: boolean;
  toast: { text: string; kind: 'info' | 'error'; at: number } | null;
}

/** Session-scoped blob storage (images and raster tiles). Never drops blobs during a session, so undo can always restore art. */
export class AssetStore {
  private blobs = new Map<string, Blob>();
  private urls = new Map<string, string>();
  private listeners = new Set<() => void>();
  add(hash: string, blob: Blob) {
    if (this.blobs.has(hash)) return;
    this.blobs.set(hash, blob);
    this.listeners.forEach((l) => l());
  }
  addAll(m: Map<string, Blob>) {
    m.forEach((b, h) => this.add(h, b));
  }
  get(hash: string) {
    return this.blobs.get(hash);
  }
  has(hash: string) {
    return this.blobs.has(hash);
  }
  url(hash: string): string | undefined {
    let u = this.urls.get(hash);
    if (!u) {
      const b = this.blobs.get(hash);
      if (!b) return undefined;
      u = URL.createObjectURL(b);
      this.urls.set(hash, u);
    }
    return u;
  }
  onAdd(l: () => void) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}

export class EditorStore {
  private state: EditorState;
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private saving = false;
  private pending = false;
  private token: string | null;
  private disposed = false;

  constructor(
    project: Project,
    token: string | null,
    readonly assets: AssetStore,
  ) {
    this.token = token;
    const sceneId = firstSceneId(project);
    const first = project.scenes[sceneId].beatIds[0];
    this.state = {
      project,
      history: emptyHistory(),
      workspace: 'write',
      sceneId,
      panelId: first ? project.beats[first].panelId : null,
      selection: null,
      maskEdit: false,
      tool: structuredClone(DEFAULT_TOOLS),
      pixelSelection: null,
      zoom: 'fit',
      saveStatus: token ? 'saved' : 'unsaved',
      saveError: null,
      conflict: false,
      toast: null,
    };
    if (!token) this.scheduleSave();
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  getState = () => this.state;
  get project() {
    return this.state.project;
  }

  set(patch: Partial<EditorState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  toast(text: string, kind: 'info' | 'error' = 'info') {
    this.set({ toast: { text, kind, at: Date.now() } });
  }

  /** Apply one command as one undo step. `groupKey` merges consecutive typing in one field. */
  dispatch(cmd: Command, opts: { groupKey?: string; quiet?: boolean } = {}): CommandResult {
    const before = this.state.project;
    const res = executeCommand(before, cmd);
    if (!res.ok) {
      if (!opts.quiet) this.toast(res.error, 'error');
      return res;
    }
    this.commit(res.project, record(this.state.history, before, res.project, res.label, opts.groupKey, Date.now()));
    return res;
  }

  /**
   * Apply an asynchronous system change (AI drafts arriving). Drafts and asset metadata are
   * not part of undo: the change is folded into every history snapshot so undo never loses a result.
   */
  applySystem(cmd: Command): CommandResult {
    const res = executeCommand(this.state.project, cmd);
    if (!res.ok) return res;
    const drafts = res.project.drafts;
    const assets = res.project.assets;
    const fix = (p: Project): Project => (p.drafts === drafts && p.assets === assets ? p : { ...p, drafts, assets: { ...p.assets, ...assets } });
    const h = this.state.history;
    const history: History = {
      ...h,
      past: h.past.map((e) => ({ ...e, before: fix(e.before), after: fix(e.after) })),
      future: h.future.map((e) => ({ ...e, before: fix(e.before), after: fix(e.after) })),
    };
    this.commit(res.project, history);
    return res;
  }

  private commit(project: Project, history: History) {
    let { panelId, selection, sceneId } = this.state;
    if (!project.scenes[sceneId]) sceneId = firstSceneId(project);
    if (panelId && !project.panels[panelId]) {
      const first = project.scenes[sceneId].beatIds[0];
      panelId = first ? project.beats[first].panelId : null;
      selection = null;
    }
    if (!panelId && project.scenes[sceneId].beatIds.length) {
      panelId = project.beats[project.scenes[sceneId].beatIds[0]].panelId;
      selection = { kind: 'panel' };
    }
    if (panelId) {
      const loc = locatePanel(project, panelId);
      if (loc) sceneId = loc.sceneId;
    }
    if (panelId && selection?.kind === 'layer' && !findLayer(project.panels[panelId].layers, selection.layerId)) selection = null;
    const pixelSelection = this.state.pixelSelection?.panelId === panelId ? this.state.pixelSelection : null;
    this.set({ project, history, panelId, sceneId, selection, pixelSelection, saveStatus: this.state.saveStatus === 'failed' ? 'failed' : 'unsaved' });
    this.scheduleSave();
  }

  endTypingGroup() {
    const h = closeGroup(this.state.history);
    if (h !== this.state.history) this.set({ history: h });
  }

  undo() {
    const r = undo(this.state.history, this.state.project);
    if (!r) return;
    this.commit(r.project, r.history);
    this.toast(`Undid: ${r.label}`);
  }

  redo() {
    const r = redo(this.state.history, this.state.project);
    if (!r) return;
    this.commit(r.project, r.history);
    this.toast(`Redid: ${r.label}`);
  }

  selectPanel(panelId: ID | null, selection: Selection = { kind: 'panel' }) {
    this.endTypingGroup();
    const loc = panelId ? locatePanel(this.state.project, panelId) : null;
    const pixelSelection = this.state.pixelSelection?.panelId === panelId ? this.state.pixelSelection : null;
    this.set({ panelId, selection: panelId ? selection : null, sceneId: loc?.sceneId ?? this.state.sceneId, pixelSelection, maskEdit: false });
  }
  selectScene(sceneId: ID) {
    const s = this.state.project.scenes[sceneId];
    if (!s) return;
    const first = s.beatIds[0];
    this.set({ sceneId, panelId: first ? this.state.project.beats[first].panelId : null, selection: first ? { kind: 'panel' } : null, pixelSelection: null });
  }
  select(selection: Selection) {
    this.set({ selection, maskEdit: selection?.kind === 'layer' ? this.state.maskEdit : false });
  }
  selectLayer(layerId: ID, additive = false) {
    const cur = this.state.selection;
    if (additive && cur?.kind === 'layer' && cur.layerId !== layerId) {
      const also = cur.also.includes(layerId) ? cur.also.filter((x) => x !== layerId) : [...cur.also, layerId];
      this.set({ selection: { kind: 'layer', layerId: cur.layerId, also } });
      return;
    }
    this.set({ selection: { kind: 'layer', layerId, also: [] }, maskEdit: cur?.kind === 'layer' && cur.layerId === layerId ? this.state.maskEdit : false });
  }
  setTool(patch: Partial<ToolState>) {
    this.set({ tool: { ...this.state.tool, ...patch } });
  }

  // ---------- Autosave ----------

  private scheduleSave() {
    if (this.state.conflict || this.disposed) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), AUTOSAVE_DELAY_MS);
  }

  async flush(): Promise<void> {
    if (this.state.conflict || this.disposed) return;
    if (this.saving) {
      this.pending = true;
      return;
    }
    this.saving = true;
    const snapshot = this.state.project;
    if (this.state.saveStatus !== 'failed') this.set({ saveStatus: 'saving' });
    try {
      this.token = await saveProject(snapshot, (h) => this.assets.get(h), this.token);
      if (this.state.project.revision === snapshot.revision) this.set({ saveStatus: 'saved', saveError: null });
      else {
        this.set({ saveStatus: 'unsaved' });
        this.pending = true;
      }
    } catch (e) {
      if (e instanceof SaveConflictError) this.set({ conflict: true, saveStatus: 'unsaved' });
      else {
        const msg = e instanceof Error ? e.message : String(e);
        void logError(`Save failed: ${msg}`);
        this.set({ saveStatus: 'failed', saveError: msg });
      }
    } finally {
      this.saving = false;
      if (this.pending && !this.state.conflict) {
        this.pending = false;
        this.scheduleSave();
      }
    }
  }

  dispose() {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
  }
}

export function useEditor<T>(store: EditorStore, pick: (s: EditorState) => T): T {
  return useSyncExternalStore(store.subscribe, () => pick(store.getState()));
}
