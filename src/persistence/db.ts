import Dexie, { type Table } from 'dexie';
import { validateProject } from '../domain/schema';
import type { Project } from '../domain/types';

export interface StoredProject {
  id: string;
  title: string;
  revision: number;
  /** Changes on every write; used to detect writes from other tabs. */
  saveToken: string;
  updatedAt: number;
  panelCount: number;
  doc: Project;
}

export interface StoredBlob {
  hash: string;
  mime: string;
  blob: Blob;
}

class PanelCraftDB extends Dexie {
  projects!: Table<StoredProject, string>;
  blobs!: Table<StoredBlob, string>;
  errors!: Table<{ id?: number; at: number; message: string }, number>;
  constructor() {
    super('panelcraft');
    this.version(1).stores({ projects: 'id, updatedAt', blobs: 'hash', errors: '++id, at' });
  }
}

export const db = new PanelCraftDB();

export class SaveConflictError extends Error {
  constructor() {
    super('Another tab saved a newer version of this project.');
  }
}

const token = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * Write the project and any missing asset blobs in one transaction.
 * Fails with SaveConflictError when the stored token differs from the one this tab last saw.
 */
export async function saveProject(
  project: Project,
  getBlob: (hash: string) => Blob | undefined,
  expectedToken: string | null,
): Promise<string> {
  const next = token();
  await db.transaction('rw', db.projects, db.blobs, async () => {
    const existing = await db.projects.get(project.id);
    if (existing && existing.saveToken !== expectedToken) throw new SaveConflictError();
    const hashes = Object.keys(project.assets);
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
      panelCount: project.scene.beatIds.length,
      doc: project,
    });
  });
  return next;
}

export async function listProjects() {
  const all = await db.projects.orderBy('updatedAt').reverse().toArray();
  return all.map(({ id, title, updatedAt, panelCount }) => ({ id, title, updatedAt, panelCount }));
}

export async function loadProject(id: string): Promise<{ project: Project; token: string; blobs: Map<string, Blob> }> {
  const stored = await db.projects.get(id);
  if (!stored) throw new Error('This project is no longer stored in this browser.');
  const v = validateProject(stored.doc);
  if (!v.ok) throw new Error(`“${stored.title}” could not be opened: ${v.errors[0]}`);
  const hashes = Object.keys(v.project.assets);
  const rows = await db.blobs.bulkGet(hashes);
  const blobs = new Map<string, Blob>();
  rows.forEach((r, i) => r && blobs.set(hashes[i], r.blob));
  return { project: v.project, token: stored.saveToken, blobs };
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
