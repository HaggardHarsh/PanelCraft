import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildFeatured } from '../assets/studioStarters';
import { createFromPreset } from '../publish/presets';
import { newId } from '../domain/commands';
import type { Project } from '../domain/types';
import { validateProjectArchive } from '../persistence/archive';
import { deleteProject, loadProject, logError, recoverUnsavedProjects, saveProject } from '../persistence/db';
import { RenderService } from '../render/service';
import { Home } from '../ui/Home';
import { Studio } from '../ui/Studio';
import { AssetStore, EditorStore, liveStore } from './store';
import { useTheme } from './theme';

const OPEN_KEY = 'panelcraft.open';
const FONTS = ['700 24px "Comic Neue"', '400 24px "Comic Neue"', 'italic 700 24px "Comic Neue"', '400 24px "Bangers"', '400 24px "Patrick Hand"'];

export function App() {
  const assets = useMemo(() => new AssetStore(), []);
  const renderer = useMemo(() => new RenderService(assets), [assets]);
  const [theme, setTheme] = useTheme();
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [store, setStore] = useState<EditorStore | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [entry, setEntry] = useState<{ project: string; kind: 'novel' | 'import' } | null>(null);
  const current = useRef<EditorStore | null>(null);

  useEffect(() => {
    (async () => {
      await Promise.all(FONTS.map((f) => document.fonts.load(f)));
      if (!document.fonts.check(FONTS[0])) throw new Error('The lettering font could not be loaded, so lettering cannot be laid out.');
      setReady(true);
    })().catch((e) => {
      void logError(String(e));
      setBootError(e instanceof Error ? e.message : String(e));
    });
  }, []);

  useEffect(() => {
    const onErr = (e: ErrorEvent) => void logError(`${e.message} @ ${e.filename}:${e.lineno}`);
    const onRej = (e: PromiseRejectionEvent) => void logError(`Unhandled: ${String(e.reason)}`);
    window.addEventListener('error', onErr);
    window.addEventListener('unhandledrejection', onRej);
    return () => {
      window.removeEventListener('error', onErr);
      window.removeEventListener('unhandledrejection', onRej);
    };
  }, []);

  const openStore = useCallback(
    (project: Project, token: string | null) => {
      setError(null);
      current.current?.dispose();
      const next = new EditorStore(project, token, assets);
      current.current = next;
      if (token) {
        try {
          const last = JSON.parse(localStorage.getItem('panelcraft.position.' + project.id) || 'null');
          if (last && project.scenes[last.scene]) next.selectScene(last.scene);
          if (last && project.panels[last.panel]) next.selectPanel(last.panel);
          if (last && ['page', 'panel'].includes(last.drawView)) next.set({ drawView: last.drawView });
          if (last && ['draw', 'write', 'publish'].includes(last.workspace)) next.set({ workspace: last.workspace });
        } catch {
          /* Storage preferences are optional. */
        }
      }
      if (window.matchMedia('(max-width: 680px)').matches) next.set({ workspace: 'publish' });
      setStore(next);
      return next;
    },
    [assets],
  );

  const open = useCallback(
    async (id: string) => {
      try {
        const r = await loadProject(id);
        assets.addAll(r.blobs, 'stored');
        openStore(r.project, r.token);
        if (r.recovered) setTimeout(() => current.current?.toast('Restored your latest edits from before the page reloaded.'), 300);
        else if (r.migratedFrom !== null)
          setTimeout(() => current.current?.toast(`Upgraded from format v${r.migratedFrom}. A copy of the original was kept in this browser.`), 300);
      } catch (e) {
        current.current?.dispose();
        current.current = null;
        sessionStorage.removeItem(OPEN_KEY);
        setStore(null);
        setError(e instanceof Error ? e.message : String(e));
      }
    },
    [assets, openStore],
  );

  // After a reload: store never-saved projects from their snapshot, then reopen this tab's project.
  const [resumed, setResumed] = useState(false);
  const resumeStarted = useRef(false);
  useEffect(() => {
    if (!ready || resumeStarted.current) return;
    resumeStarted.current = true;
    void (async () => {
      try {
        await recoverUnsavedProjects();
        const id = sessionStorage.getItem(OPEN_KEY);
        if (id) await open(id);
      } catch (e) {
        void logError(`Resume failed: ${String(e)}`);
      } finally {
        setResumed(true);
      }
    })();
  }, [ready, open]);

  // Remember the open project for this tab so a reload returns to it.
  useEffect(() => {
    if (store) sessionStorage.setItem(OPEN_KEY, store.getState().project.id);
  }, [store]);

  const exit = async () => {
    setEntry(null);
    if (store) {
      const r = await store.saveNow();
      if (!r.ok && !window.confirm(`The latest changes could not be saved: ${r.message}\n\nLeave the editor anyway?`)) return;
      store.dispose();
    }
    sessionStorage.removeItem(OPEN_KEY);
    current.current = null;
    setStore(null);
  };

  if (bootError)
    return (
      <div className="home-inner">
        <div className="notice error" role="alert">
          PanelCraft could not start: {bootError}
        </div>
      </div>
    );
  if (!ready || (!resumed && !store))
    return (
      <p className="muted" style={{ padding: 24 }}>
        Loading PanelCraft Studio…
      </p>
    );

  if (store)
    return (
      <Studio
        key={store.getState().project.id}
        store={store}
        initialEntry={entry?.project === store.project.id ? entry.kind : undefined}
        renderer={renderer}
        theme={theme}
        setTheme={setTheme}
        onExit={exit}
        onReopen={() => void open(store.getState().project.id)}
        onSaveCopy={() => {
          const p = store.getState().project;
          openStore({ ...p, id: newId('proj'), title: `${p.title} (copy)` }, null);
        }}
      />
    );

  return (
    <Home
      error={error}
      notice={notice}
      theme={theme}
      setTheme={setTheme}
      renderer={renderer}
      assets={assets}
      onOpen={open}
      onNew={(preset, layout, custom, entryKind) => {
        const project = createFromPreset(preset, layout, { custom });
        setEntry(entryKind ? { project: project.id, kind: entryKind } : null);
        openStore(project, null).set({ workspace: 'draw' });
      }}
      onFeatured={async (index, lines) => {
        const { project, blobs } = await buildFeatured(lines);
        assets.addAll(blobs);
        const editor = openStore(project, null);
        editor.set({ workspace: 'draw', drawView: 'panel' });
        const panel = project.panels[project.beats[project.scenes.sc_1.beatIds[index]].panelId];
        editor.selectPanel(panel.id);
        const lettering = panel.layers.find((l) => l.kind === 'lettering');
        if (lettering) editor.selectLayer(lettering.id);
      }}
      onDemo={async (key) => {
        // Demos are built only when asked for, as a new comic the author can keep or delete.
        const { buildDemo } = await import('../assets/demos');
        const { project, blobs } = await buildDemo(key);
        assets.addAll(blobs);
        openStore(project, null);
      }}
      onDelete={async (id) => {
        // Stop the comic's open store and AI jobs first, so nothing can write it back.
        liveStore(id)?.markDeleted();
        const { cancelProjectJobs } = await import('../ai/runner');
        cancelProjectJobs(id);
        await deleteProject(id);
      }}
      onImport={async (file) => {
        try {
          const r = await validateProjectArchive(file);
          assets.addAll(r.blobs, 'stored');
          const token = await saveProject(r.project, (h) => assets.get(h), null);
          setNotice(r.migratedFrom !== null ? `Imported and upgraded from format v${r.migratedFrom}.` : null);
          openStore(r.project, token);
        } catch (e) {
          setError(`The import did not complete: ${e instanceof Error ? e.message : String(e)} Your existing comics were not changed.`);
        }
      }}
    />
  );
}
