import { useSyncExternalStore } from 'react';
import { executeCommand, type Command, type CommandResult } from '../domain/commands';
import { closeGroup, emptyHistory, record, redo, undo, type History } from '../domain/history';
import type { ID, Project } from '../domain/types';
import { logError, saveProject, SaveConflictError } from '../persistence/db';

export const AUTOSAVE_DELAY_MS = 500;

export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'failed';

export type Selection =
  | { kind: 'panel' }
  | { kind: 'character'; id: ID }
  | { kind: 'bubble'; id: ID }
  | { kind: 'prop' }
  | null;

export interface EditorState {
  project: Project;
  history: History;
  panelId: ID | null;
  selection: Selection;
  saveStatus: SaveStatus;
  saveError: string | null;
  conflict: boolean;
  toast: { text: string; kind: 'info' | 'error'; at: number } | null;
}

/** Session-scoped image storage. Blobs are never dropped during a session so undo can always restore artwork. */
export class AssetStore {
  private blobs = new Map<string, Blob>();
  private urls = new Map<string, string>();
  private images = new Map<string, Promise<HTMLImageElement>>();
  add(hash: string, blob: Blob) {
    if (!this.blobs.has(hash)) this.blobs.set(hash, blob);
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
  image(hash: string): Promise<HTMLImageElement> {
    let p = this.images.get(hash);
    if (!p) {
      const url = this.url(hash);
      if (!url) return Promise.reject(new Error('missing'));
      p = (async () => {
        const img = new Image();
        img.src = url;
        await img.decode();
        return img;
      })();
      this.images.set(hash, p);
    }
    return p;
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

  constructor(project: Project, token: string | null, readonly assets: AssetStore) {
    this.token = token;
    const first = project.scene.beatIds[0];
    this.state = {
      project,
      history: emptyHistory(),
      panelId: first ? project.beats[first].panelId : null,
      selection: null,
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

  private set(patch: Partial<EditorState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  toast(text: string, kind: 'info' | 'error' = 'info') {
    this.set({ toast: { text, kind, at: Date.now() } });
  }

  /** Apply one command. groupKey merges consecutive typing in one field into one undo step. */
  dispatch(cmd: Command, opts: { groupKey?: string; quiet?: boolean } = {}): CommandResult {
    const before = this.state.project;
    const res = executeCommand(before, cmd);
    if (!res.ok) {
      if (!opts.quiet) this.toast(res.error, 'error');
      return res;
    }
    const history = record(this.state.history, before, res.project, res.label, opts.groupKey, Date.now());
    this.commit(res.project, history);
    return res;
  }

  private commit(project: Project, history: History) {
    let { panelId, selection } = this.state;
    if (panelId && !project.panels[panelId]) {
      const first = project.scene.beatIds[0];
      panelId = first ? project.beats[first].panelId : null;
      selection = null;
    }
    if (panelId && selection) {
      const p = project.panels[panelId];
      const sel = selection;
      if (sel.kind === 'character' && !p.characters.some((c) => c.id === sel.id)) selection = null;
      if (sel.kind === 'bubble' && !p.bubbles.some((b) => b.id === sel.id)) selection = null;
    }
    this.set({ project, history, panelId, selection, saveStatus: this.state.saveStatus === 'failed' ? 'failed' : 'unsaved' });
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

  selectPanel(panelId: ID, selection: Selection = { kind: 'panel' }) {
    this.endTypingGroup();
    this.set({ panelId, selection });
  }
  select(selection: Selection) {
    this.set({ selection });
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
      if (e instanceof SaveConflictError) {
        this.set({ conflict: true, saveStatus: 'unsaved' });
      } else {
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
