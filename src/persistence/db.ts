import Dexie, { type Table } from 'dexie';
import { validateProject } from '../domain/schema';
import type { Project } from '../domain/types';
import { clearRecovery, fromBase64, readRecovery, recoveryIds, tokenSession } from './recovery';
import { referencedBlobs } from './refs';

export interface StoredProject {
  id: string;
  title: string;
  revision: number;
  /** Changes on every write; used to detect writes from other tabs. */
  saveToken: string;
  updatedAt: number;
  panelCount: number;
  chapterCount: number;
  doc: Project;
}

export interface StoredBlob {
  hash: string;
  mime: string;
  blob: Blob;
}

export interface StoredBackup {
  id?: number;
  projectId: string;
  schemaVersion: number;
  at: number;
  doc: unknown;
}

class PanelCraftDB extends Dexie {
  projects!: Table<StoredProject, string>;
  blobs!: Table<StoredBlob, string>;
  errors!: Table<{ id?: number; at: number; message: string }, number>;
  backups!: Table<StoredBackup, number>;
  /** Permanently deleted project IDs. No save, recovery snapshot or late AI result may recreate them. */
  tombstones!: Table<{ id: string; at: number }, string>;
  constructor() {
    super('panelcraft');
    this.version(1).stores({ projects: 'id, updatedAt', blobs: 'hash', errors: '++id, at' });
    this.version(2).stores({ projects: 'id, updatedAt', blobs: 'hash', errors: '++id, at', backups: '++id, projectId' });
    this.version(3).stores({ projects: 'id, updatedAt', blobs: 'hash', errors: '++id, at', backups: '++id, projectId', tombstones: 'id' });
  }
}

export const db = new PanelCraftDB();

export class SaveConflictError extends Error {
  constructor() {
    super('Another tab saved a newer version of this project.');
  }
}

export class ProjectDeletedError extends Error {
  constructor() {
    super('This comic was deleted, so changes to it are no longer saved.');
  }
}

const token = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** A new editing-session ID. Saves from one session use tokens `${session}.${n}` (see tokenSession). */
export const newSession = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function blobHashes(project: Project): string[] {
  return [...new Set([...Object.keys(project.assets), ...referencedBlobs(project).tiles])];
}

/**
 * Write the project and any missing blobs in one transaction.
 * Fails with SaveConflictError when the stored token differs from the one this tab last saw, and with
 * ProjectDeletedError when the project was deleted (it is never recreated by a save).
 */
export async function saveProject(project: Project, getBlob: (hash: string) => Blob | undefined, expectedToken: string | null, nextToken: string = token()): Promise<string> {
  const next = nextToken;
  await db.transaction('rw', db.projects, db.blobs, db.tombstones, async () => {
    if (await db.tombstones.get(project.id)) throw new ProjectDeletedError();
    const existing = await db.projects.get(project.id);
    // A row that was saved before and is now gone was deleted (possibly by an older version without tombstones).
    if (!existing && expectedToken !== null) throw new ProjectDeletedError();
    if (existing && existing.saveToken !== expectedToken) throw new SaveConflictError();
    const hashes = blobHashes(project);
    const have = await db.blobs.bulkGet(hashes);
    const missing: StoredBlob[] = [];
    hashes.forEach((h, i) => {
      if (have[i]) return;
      const blob = getBlob(h);
      if (!blob) throw new Error(`Artwork ${h.slice(0, 10)}… is not available to save.`);
      missing.push({ hash: h, mime: blob.type, blob });
    });
    if (missing.length) await db.blobs.bulkPut(missing);
    await db.projects.put({
      id: project.id,
      title: project.title,
      revision: project.revision,
      saveToken: next,
      updatedAt: Date.now(),
      panelCount: Object.keys(project.panels).length,
      chapterCount: project.chapterOrder.length,
      doc: project,
    });
  });
  return next;
}

export async function listProjects() {
  const all = await db.projects.orderBy('updatedAt').reverse().toArray();
  return all.map(({ id, title, updatedAt, panelCount, chapterCount }) => ({ id, title, updatedAt, panelCount, chapterCount: chapterCount ?? 1 }));
}

export interface LoadedProject {
  project: Project;
  token: string;
  blobs: Map<string, Blob>;
  migratedFrom: number | null;
  /** True when unsaved edits from the last session were restored from the reload snapshot. */
  recovered: boolean;
}

/**
 * Apply a reload snapshot when it builds on the stored version and is newer. It builds on it when it
 * was taken on top of the stored token, or when the stored version was written later by the same
 * editing session (a save that finished while the page was reloading). Artwork the snapshot carries
 * is written first; any other missing artwork means the snapshot cannot be applied.
 */
async function applyRecovery(id: string, stored: StoredProject | undefined): Promise<boolean> {
  const rec = readRecovery(id);
  if (!rec) return false;
  const discard = (why: string) => {
    clearRecovery(id);
    void logError(`Reload snapshot for ${id} discarded: ${why}`);
    return false;
  };
  if (await db.tombstones.get(id)) return discard('the comic was deleted');
  if (stored) {
    const sameBase = rec.token === stored.saveToken;
    const sameSession = tokenSession(stored.saveToken) === rec.session;
    if (!sameBase && !sameSession) return discard('another tab saved a different version');
    if (rec.revision <= stored.revision) {
      clearRecovery(id); // Already saved: nothing to restore.
      return false;
    }
  }
  const v = validateProject(rec.doc);
  if (!v.ok) return discard(v.errors[0]);
  if (v.project.id !== id) return discard('the snapshot belongs to another comic');
  const carried = new Map(Object.entries(rec.blobs).map(([h, b]) => [h, new Blob([fromBase64(b.data) as BlobPart], { type: b.mime })]));
  const hashes = blobHashes(v.project);
  const have = await db.blobs.bulkGet(hashes);
  const lost = hashes.filter((h, i) => !have[i] && !carried.has(h));
  if (lost.length) return discard(`${lost.length} artwork file(s) were not stored`);
  await saveProject(v.project, (h) => carried.get(h), stored?.saveToken ?? null);
  clearRecovery(id);
  return true;
}

/** Store projects that were created but never saved before the page unloaded (reload right after “New comic”). */
export async function recoverUnsavedProjects(): Promise<void> {
  for (const id of recoveryIds()) {
    try {
      if (!(await db.projects.get(id))) await applyRecovery(id, undefined);
    } catch (e) {
      clearRecovery(id);
      void logError(`Reload snapshot for ${id} discarded: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

/**
 * Load and validate a stored project. Older schemas are migrated; the original document is kept in
 * the backups table and the migrated document is written back in the same transaction.
 */
export async function loadProject(id: string): Promise<LoadedProject> {
  let recovered = false;
  try {
    recovered = await applyRecovery(id, await db.projects.get(id));
  } catch (e) {
    clearRecovery(id);
    void logError(`Reload snapshot for ${id} discarded: ${e instanceof Error ? e.message : String(e)}`);
  }
  const stored = await db.projects.get(id);
  if (!stored) throw new Error('This project is no longer stored in this browser.');
  const v = validateProject(stored.doc);
  if (!v.ok) throw new Error(`“${stored.title}” could not be opened: ${v.errors[0]}`);
  const fromVersion = (stored.doc as { schemaVersion?: number }).schemaVersion ?? 0;
  let saveToken = stored.saveToken;
  let migratedFrom: number | null = null;
  if (fromVersion !== v.project.schemaVersion) {
    migratedFrom = fromVersion;
    saveToken = token();
    await db.transaction('rw', db.projects, db.backups, async () => {
      const again = await db.projects.get(id);
      if (!again || again.saveToken !== stored.saveToken) throw new SaveConflictError();
      await db.backups.add({ projectId: id, schemaVersion: fromVersion, at: Date.now(), doc: stored.doc });
      await db.projects.put({ ...stored, doc: v.project, saveToken, panelCount: Object.keys(v.project.panels).length, chapterCount: v.project.chapterOrder.length });
    });
  }
  const hashes = blobHashes(v.project);
  const rows = await db.blobs.bulkGet(hashes);
  const blobs = new Map<string, Blob>();
  rows.forEach((r, i) => r && blobs.set(hashes[i], r.blob));
  return { project: v.project, token: saveToken, blobs, migratedFrom, recovered };
}

/** Write blobs ahead of the next project save so a reload snapshot can reference them. */
export async function storeBlobs(entries: [string, Blob][]): Promise<void> {
  if (!entries.length) return;
  await db.blobs.bulkPut(entries.map(([hash, blob]) => ({ hash, mime: blob.type, blob })));
}

export async function storedToken(id: string): Promise<string | null> {
  return (await db.projects.get(id))?.saveToken ?? null;
}

/** Permanently delete a project. The tombstone stops late saves and reload snapshots from recreating it. */
export async function deleteProject(id: string) {
  await db.transaction('rw', db.projects, db.tombstones, async () => {
    await db.tombstones.put({ id, at: Date.now() });
    await db.projects.delete(id);
  });
  clearRecovery(id);
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('panelcraft.novel.' + id + '.')) localStorage.removeItem(key);
    }
  } catch {
    // Browser storage can be disabled independently of IndexedDB.
  }
}

export async function isDeleted(id: string): Promise<boolean> {
  return !!(await db.tombstones.get(id));
}

export async function logError(message: string) {
  try {
    await db.errors.add({ at: Date.now(), message: message.slice(0, 2000) });
    const n = await db.errors.count();
    if (n > 200) {
      const old = await db.errors.orderBy('at').limit(n - 200).primaryKeys();
      await db.errors.bulkDelete(old);
    }
  } catch {
    // Logging must never break the editor.
  }
}
