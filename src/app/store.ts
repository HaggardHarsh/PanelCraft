import { useSyncExternalStore } from 'react';
import { executeCommand, firstSceneId, type Command, type CommandResult } from '../domain/commands';
import { closeGroup, emptyHistory, record, redo, undo, type History } from '../domain/history';
import { findLayer, findLayerWhere } from '../domain/layers';
import { locatePanel } from '../domain/resolve';
import type { ID, Project } from '../domain/types';
import { blobHashes, logError, newSession, ProjectDeletedError, saveProject, SaveConflictError, storeBlobs } from '../persistence/db';
import { clearRecovery, toBase64, writeRecovery } from '../persistence/recovery';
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
  /** Draw workspace for paged comics: the whole page or one panel at full size (editor state only). */
  drawView: 'page' | 'panel';
  /** Active scene, kept when the scene has no panels. */
  sceneId: ID;
  panelId: ID | null;
  selection: Selection;
  /** Paint on the active layer's raster mask instead of its pixels. */
  maskEdit: boolean;
  /** Balloon whose text is being typed on the canvas (editor state only). */
  letterEdit: ID | null;
  tool: ToolState;
  pixelSelection: PixelSelection | null;
  zoom: number | 'fit';
  saveStatus: SaveStatus;
  saveError: string | null;
  conflict: boolean;
  /** The comic was deleted (here or in another tab). Nothing is saved any more. */
  deleted: boolean;
  toast: { text: string; kind: 'info' | 'error'; at: number } | null;
}

/** 'new': write to IndexedDB ahead of the next save; 'stored': already there; 'session': memory only (previews). */
export type BlobPersistence = 'new' | 'stored' | 'session';

/** Session-scoped blob storage (images and raster tiles). Never drops blobs during a session, so undo can always restore art. */
export class AssetStore {
  private blobs = new Map<string, Blob>();
  private urls = new Map<string, string>();
  private listeners = new Set<() => void>();
  private queue = new Map<string, Blob>();
  private queued = false;
  /** Hashes queued for, or already in, IndexedDB (never queued twice). */
  private requested = new Set<string>();
  /** Hashes IndexedDB has confirmed storing. Only these may be referenced by a snapshot without their bytes. */
  private confirmed = new Set<string>();
  /** Bytes of blobs that are not confirmed yet, so an unload snapshot can embed them synchronously. */
  private pendingBytes = new Map<string, Uint8Array>();
  private readonly write: (entries: [string, Blob][]) => Promise<void>;

  constructor(opts: { write?: (entries: [string, Blob][]) => Promise<void> } = {}) {
    this.write = opts.write ?? storeBlobs;
  }

  /**
   * Register a blob for this session. New art (tiles, uploads, drafts) is also written to IndexedDB
   * right away. Pass `bytes` when the caller has them, so an unload snapshot never has to wait.
   * Use 'stored' for blobs that were just read from storage and 'session' for previews.
   */
  add(hash: string, blob: Blob, persist: BlobPersistence = 'new', bytes?: Uint8Array) {
    const known = this.blobs.has(hash);
    if (!known) this.blobs.set(hash, blob);
    if (persist === 'stored') this.markStored([hash]);
    else if (persist === 'new') this.persist(hash, this.blobs.get(hash)!, bytes);
    if (!known) this.listeners.forEach((l) => l());
  }
  addAll(m: Map<string, Blob>, persist: BlobPersistence = 'new') {
    m.forEach((b, h) => this.add(h, b, persist));
  }
  /** Record that storage holds these blobs (read from it, or written by a successful project save). */
  markStored(hashes: Iterable<string>) {
    for (const h of hashes) {
      this.requested.add(h);
      this.confirmed.add(h);
      this.pendingBytes.delete(h);
    }
  }
  isStored(hash: string) {
    return this.confirmed.has(hash);
  }
  /** Bytes for a blob that storage has not confirmed yet (undefined while still being read). */
  unstoredBytes(hash: string): Uint8Array | undefined {
    return this.pendingBytes.get(hash);
  }
  private persist(hash: string, blob: Blob, bytes?: Uint8Array) {
    if (this.requested.has(hash)) return;
    this.requested.add(hash);
    if (bytes) this.pendingBytes.set(hash, bytes);
    else
      void blob.arrayBuffer().then((buf) => {
        if (!this.confirmed.has(hash)) this.pendingBytes.set(hash, new Uint8Array(buf));
      });
    if (typeof indexedDB === 'undefined') return;
    this.queue.set(hash, blob);
    if (this.queued) return;
    this.queued = true;
    setTimeout(() => {
      const batch = [...this.queue];
      this.queue.clear();
      this.queued = false;
      this.write(batch).then(
        () => this.markStored(batch.map(([h]) => h)),
        (e) => {
          // Let a later save write them instead.
          for (const [h] of batch) this.requested.delete(h);
          void logError(`Storing artwork failed: ${e instanceof Error ? e.message : String(e)}`);
        },
      );
    }, 0);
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

/** The newest store per project ID. Async results (AI drafts) are applied here, not to a store the author already left. */
const live = new Map<ID, EditorStore>();

export function liveStore(projectId: ID): EditorStore | undefined {
  return live.get(projectId);
}

export type SaveResult = { ok: true } | { ok: false; message: string };

export class EditorStore {
  private state: EditorState;
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Saves run strictly one after another. */
  private chain: Promise<void> = Promise.resolve();
  private token: string | null;
  /** Revision last written to storage (null when this document has never been saved). */
  private savedRevision: number | null;
  private disposed = false;
  /** A newer store opened the same project; this one never writes again. */
  private superseded = false;
  /** Saves from this store use tokens `${session}.${n}`, so a reload snapshot can tell its own later saves apart from another tab's. */
  private readonly session = newSession();
  private seq = 0;

  constructor(
    project: Project,
    token: string | null,
    readonly assets: AssetStore,
  ) {
    this.token = token;
    this.savedRevision = token ? project.revision : null;
    const prev = live.get(project.id);
    if (prev && prev !== this) prev.supersede();
    live.set(project.id, this);
    const sceneId = firstSceneId(project);
    const first = project.scenes[sceneId].beatIds[0];
    this.state = {
      project,
      history: emptyHistory(),
      workspace: 'write',
      drawView: project.output.format === 'paged' ? 'page' : 'panel',
      sceneId,
      panelId: first ? project.beats[first].panelId : null,
      selection: null,
      maskEdit: false,
      letterEdit: null,
      tool: structuredClone(DEFAULT_TOOLS),
      pixelSelection: null,
      zoom: 'fit',
      saveStatus: token ? 'saved' : 'unsaved',
      saveError: null,
      conflict: false,
      deleted: false,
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
      const previous = locatePanel(this.state.project, panelId);
      const beats = project.scenes[sceneId].beatIds;
      const neighbor = beats[Math.min(previous?.sceneId === sceneId ? previous.index : 0, beats.length - 1)];
      panelId = neighbor ? project.beats[neighbor].panelId : null;
      selection = panelId ? { kind: 'panel' } : null;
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
    this.set({ panelId, selection: panelId ? selection : null, sceneId: loc?.sceneId ?? this.state.sceneId, pixelSelection, maskEdit: false, letterEdit: null });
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
  selectBackground(panelId: ID) {
    const panel = this.project.panels[panelId];
    const bg = panel && findLayerWhere(panel.layers, (layer) => layer.kind === 'background');
    if (bg && this.state.panelId === panelId) this.selectLayer(bg.id);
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
    const retouch = patch.tool === 'warp' || patch.tool === 'smudge';
    this.set({ tool: { ...this.state.tool, ...patch }, ...(retouch && this.state.project.output.format === 'paged' && this.state.panelId ? { drawView: 'panel' as const } : {}) });
  }

  // ---------- Autosave ----------

  /** True while the open document has changes that are not yet in storage. */
  get hasUnsavedChanges() {
    return this.savedRevision !== this.state.project.revision;
  }

  private get halted() {
    return this.state.conflict || this.state.deleted || this.superseded;
  }

  private scheduleSave() {
    if (this.halted) return;
    if (this.timer) clearTimeout(this.timer);
    // After the author left the editor, late results (AI drafts) are written at once.
    if (this.disposed) void this.flush();
    else this.timer = setTimeout(() => void this.flush(), AUTOSAVE_DELAY_MS);
  }

  /** Write the current document now (after any save already running). */
  flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.chain = this.chain.then(() => this.writeOnce());
    return this.chain;
  }

  private async writeOnce(): Promise<void> {
    if (this.halted) return;
    const snapshot = this.state.project;
    if (this.savedRevision === snapshot.revision && this.token) {
      if (this.state.saveStatus !== 'saved') this.set({ saveStatus: 'saved', saveError: null });
      return;
    }
    if (this.state.saveStatus !== 'failed') this.set({ saveStatus: 'saving' });
    try {
      this.token = await saveProject(snapshot, (h) => this.assets.get(h), this.token, `${this.session}.${++this.seq}`);
      this.savedRevision = snapshot.revision;
      // The transaction stored every blob the document references.
      this.assets.markStored(blobHashes(snapshot));
      if (this.state.project.revision === snapshot.revision) {
        this.set({ saveStatus: 'saved', saveError: null });
        clearRecovery(snapshot.id);
      } else {
        this.set({ saveStatus: 'unsaved', saveError: null });
        this.scheduleSave();
      }
    } catch (e) {
      if (e instanceof SaveConflictError) this.set({ conflict: true, saveStatus: 'unsaved' });
      else if (e instanceof ProjectDeletedError) this.markDeleted();
      else {
        const msg = e instanceof Error ? e.message : String(e);
        void logError(`Save failed: ${msg}`);
        this.set({ saveStatus: 'failed', saveError: msg });
      }
    }
  }

  /**
   * Save everything up to now and report the real outcome (Ctrl+S, leaving the editor).
   * Changes made while a save was running are written by a second pass.
   */
  async saveNow(): Promise<SaveResult> {
    if (this.superseded) return { ok: false, message: 'This project was opened again elsewhere in this tab.' };
    for (let i = 0; i < 3 && this.hasUnsavedChanges && !this.halted && this.state.saveStatus !== 'failed'; i++) await this.flush();
    if (this.state.deleted) return { ok: false, message: 'This comic was deleted, so it can no longer be saved. Use “Save as a new comic” to keep this version.' };
    if (this.state.saveStatus === 'failed' && this.hasUnsavedChanges) {
      await this.flush(); // One retry: the earlier failure may have been transient.
    }
    if (this.state.conflict) return { ok: false, message: 'Another tab saved a newer version of this project, so this copy was not saved.' };
    if (this.state.saveStatus === 'failed') return { ok: false, message: this.state.saveError ?? 'The browser refused to store the project.' };
    if (this.hasUnsavedChanges) return { ok: false, message: 'Changes are still being saved. Try again in a moment.' };
    return { ok: true };
  }

  /**
   * Synchronous safety net for page unload: keep the unsaved document in localStorage, with the bytes
   * of any artwork IndexedDB has not confirmed yet. Returns false when unsaved changes could not be kept.
   */
  snapshotForUnload(): boolean {
    if (this.superseded) return true;
    if (this.state.conflict || this.state.deleted) return !this.hasUnsavedChanges;
    if (!this.hasUnsavedChanges) return true;
    const project = this.state.project;
    const blobs: Record<string, { mime: string; data: string }> = {};
    for (const h of blobHashes(project)) {
      if (this.assets.isStored(h)) continue;
      const bytes = this.assets.unstoredBytes(h);
      const blob = this.assets.get(h);
      if (!bytes || !blob) return false; // Not readable synchronously yet: ask before leaving.
      blobs[h] = { mime: blob.type, data: toBase64(bytes) };
    }
    const ok = writeRecovery({ token: this.token, session: this.session, revision: project.revision, doc: project, blobs });
    void this.flush();
    return ok && this.state.saveStatus !== 'failed';
  }

  /** The comic was deleted: stop saving, and stop receiving async results. */
  markDeleted() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (live.get(this.state.project.id) === this) live.delete(this.state.project.id);
    if (!this.state.deleted) this.set({ deleted: true, saveStatus: 'unsaved', saveError: null });
  }

  supersede() {
    this.superseded = true;
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** The author left the editor. Pending work is still written, and late async results still save. */
  dispose() {
    this.disposed = true;
  }
}

export function useEditor<T>(store: EditorStore, pick: (s: EditorState) => T): T {
  return useSyncExternalStore(store.subscribe, () => pick(store.getState()));
}
