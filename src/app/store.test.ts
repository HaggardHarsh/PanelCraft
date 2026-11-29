import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { createBlankProject } from '../assets/blank';
import { validateProject } from '../domain/schema';
import { db, loadProject } from '../persistence/db';
import { readRecovery } from '../persistence/recovery';

// Minimal synchronous localStorage for the reload snapshot.
const mem = new Map<string, string>();
(globalThis as { localStorage?: Storage }).localStorage = {
  get length() {
    return mem.size;
  },
  key: (i: number) => [...mem.keys()][i] ?? null,
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
} as Storage;

const { AssetStore, EditorStore, liveStore } = await import('./store');

const stored = async (id: string) => (await db.projects.get(id))?.doc;

beforeEach(async () => {
  mem.clear();
  await db.projects.clear();
  await db.blobs.clear();
});

describe('saving', () => {
  it('blank projects validate and have no cast or artwork', () => {
    const p = createBlankProject();
    expect(validateProject(p).ok).toBe(true);
    expect(Object.keys(p.characters)).toHaveLength(0);
    expect(Object.keys(p.assets)).toHaveLength(0);
    expect(Object.keys(p.locations)).toHaveLength(0);
  });

  it('saveNow writes the latest revision, including edits made while a save was running', async () => {
    const s = new EditorStore(createBlankProject(), null, new AssetStore());
    const first = s.flush();
    s.dispatch({ type: 'setTitle', title: 'During save' });
    await first;
    const r = await s.saveNow();
    expect(r).toEqual({ ok: true });
    expect((await stored(s.project.id))?.title).toBe('During save');
    expect((await stored(s.project.id))?.revision).toBe(s.project.revision);
    expect(s.hasUnsavedChanges).toBe(false);
  });

  it('saveNow reports a failure instead of confirming', async () => {
    const s = new EditorStore(createBlankProject(), null, new AssetStore());
    await s.saveNow();
    // Reference artwork the session does not have: the save must fail and say so.
    s.dispatch({ type: 'registerAsset', meta: { hash: 'f'.repeat(64), role: 'figure', mime: 'image/png', width: 10, height: 10, name: 'x', provenance: 'test', anchors: {} } });
    const r = await s.saveNow();
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/not available/);
  });

  it('saveNow reports a conflict with another tab', async () => {
    const s = new EditorStore(createBlankProject(), null, new AssetStore());
    await s.saveNow();
    const row = (await db.projects.get(s.project.id))!;
    await db.projects.put({ ...row, saveToken: 'other-tab' });
    s.dispatch({ type: 'setTitle', title: 'Mine' });
    const r = await s.saveNow();
    expect(r.ok).toBe(false);
  });

  it('an edit made just before reload is restored from the unload snapshot', async () => {
    const s = new EditorStore(createBlankProject(), null, new AssetStore());
    await s.saveNow();
    s.dispatch({ type: 'setTitle', title: 'Last edit' });
    expect(s.snapshotForUnload()).toBe(true);
    s.supersede(); // The page is gone: the async save never completes.
    expect(readRecovery(s.project.id)?.doc.title).toBe('Last edit');
    // Simulate the async save having been aborted by the unload.
    const row = (await db.projects.get(s.project.id))!;
    expect(row.doc.title).toBe('Untitled comic');
    const loaded = await loadProject(s.project.id);
    expect(loaded.recovered).toBe(true);
    expect(loaded.project.title).toBe('Last edit');
    expect(readRecovery(s.project.id)).toBeNull();
  });

  it('ignores a snapshot taken on top of an older stored version', async () => {
    const s = new EditorStore(createBlankProject(), null, new AssetStore());
    await s.saveNow();
    s.dispatch({ type: 'setTitle', title: 'Stale tab' });
    s.snapshotForUnload();
    s.supersede();
    const row = (await db.projects.get(s.project.id))!;
    await db.projects.put({ ...row, saveToken: 'newer', revision: row.revision + 5, doc: { ...row.doc, title: 'Other tab', revision: row.revision + 5 } });
    const loaded = await loadProject(s.project.id);
    expect(loaded.recovered).toBe(false);
    expect(loaded.project.title).toBe('Other tab');
  });

  it('late results go to the newest store for the project and a left store still saves', async () => {
    const assets = new AssetStore();
    const a = new EditorStore(createBlankProject(), null, assets);
    await a.saveNow();
    a.dispose(); // Author went back to Home.
    expect(liveStore(a.project.id)).toBe(a);
    a.applySystem({ type: 'setTitle', title: 'Arrived later' });
    await a.flush();
    expect((await stored(a.project.id))?.title).toBe('Arrived later');
    const loaded = await loadProject(a.project.id);
    const b = new EditorStore(loaded.project, loaded.token, assets);
    expect(liveStore(a.project.id)).toBe(b);
    // A superseded store never writes again.
    a.applySystem({ type: 'setTitle', title: 'Ghost' });
    await a.flush();
    expect((await stored(a.project.id))?.title).toBe('Arrived later');
  });
});
