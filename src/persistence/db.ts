import Dexie, { type Table } from 'dexie';
import { validateProject } from '../domain/schema';
import type { Project } from '../domain/types';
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
  constructor() {
    super('panelcraft');
    this.version(1).stores({ projects: 'id, updatedAt', blobs: 'hash', errors: '++id, at' });
    this.version(2).stores({ projects: 'id, updatedAt', blobs: 'hash', errors: '++id, at', backups: '++id, projectId' });
  }
}

export const db = new PanelCraftDB();

export class SaveConflictError extends Error {
  constructor() {
    super('Another tab saved a newer version of this project.');
  }
}

const token = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function blobHashes(project: Project): string[] {
  return [...new Set([...Object.keys(project.assets), ...referencedBlobs(project).tiles])];
}

/**
 * Write the project and any missing blobs in one transaction.
 * Fails with SaveConflictError when the stored token differs from the one this tab last saw.
 */
export async function saveProject(project: Project, getBlob: (hash: string) => Blob | undefined, expectedToken: string | null): Promise<string> {
  const next = token();
  await db.transaction('rw', db.projects, db.blobs, async () => {
    const existing = await db.projects.get(project.id);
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
}

/**
 * Load and validate a stored project. Older schemas are migrated; the original document is kept in
 * the backups table and the migrated document is written back in the same transaction.
 */
export async function loadProject(id: string): Promise<LoadedProject> {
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
  return { project: v.project, token: saveToken, blobs, migratedFrom };
}

export async function storedToken(id: string): Promise<string | null> {
  return (await db.projects.get(id))?.saveToken ?? null;
}

export async function deleteProject(id: string) {
  await db.projects.delete(id);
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
