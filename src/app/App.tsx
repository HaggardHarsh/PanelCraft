import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createDemoProject, createEmptyProject, loadBuiltins, type Builtins } from '../assets/builtin';
import { newId } from '../domain/commands';
import { readingOrder } from '../domain/resolve';
import type { Project } from '../domain/types';
import { validateProjectArchive } from '../persistence/archive';
import { deleteProject, loadProject, logError, recoverUnsavedProjects, saveProject } from '../persistence/db';
import { buildRenderPlan } from '../render/plan';
import { metrics, RenderService } from '../render/service';
import { Home } from '../ui/Home';
import { Studio } from '../ui/Studio';
import { AssetStore, EditorStore } from './store';
import { useTheme } from './theme';

const ONBOARDED_KEY = 'panelcraft.onboarding.v3';
const OPEN_KEY = 'panelcraft.open';
const FONTS = ['700 24px "Comic Neue"', '400 24px "Comic Neue"', 'italic 700 24px "Comic Neue"', '400 24px "Bangers"', '400 24px "Patrick Hand"'];

export function App() {
  const assets = useMemo(() => new AssetStore(), []);
  const renderer = useMemo(() => new RenderService(assets), [assets]);
  const [theme, setTheme] = useTheme();
  const [builtins, setBuiltins] = useState<Builtins | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [store, setStore] = useState<EditorStore | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [hero, setHero] = useState<string | null>(null);
  const [firstRun, setFirstRun] = useState(() => localStorage.getItem(ONBOARDED_KEY) !== '1');
  const current = useRef<EditorStore | null>(null);

  useEffect(() => {
    (async () => {
      const b = await loadBuiltins();
      assets.addAll(b.blobs, false);
      await Promise.all(FONTS.map((f) => document.fonts.load(f)));
      if (!document.fonts.check(FONTS[0])) throw new Error('The lettering font could not be loaded, so lettering cannot be laid out.');
      setBuiltins(b);
      // Hero: the first panel of the demo, rendered with the same pipeline as export.
      const demo = createDemoProject(b);
      const first = readingOrder(demo)[0];
      const bmp = await renderer.render(buildRenderPlan(demo, first, metrics()), { scale: 1, paper: '#fff', border: true });
      const c = document.createElement('canvas');
      c.width = bmp.width;
      c.height = bmp.height;
      c.getContext('2d')!.drawImage(bmp, 0, 0);
      c.toBlob((blob) => blob && setHero(URL.createObjectURL(blob)), 'image/webp', 0.9);
    })().catch((e) => {
      void logError(String(e));
      setBootError(e instanceof Error ? e.message : String(e));
    });
  }, [assets, renderer]);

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
      setStore(next);
    },
    [assets],
  );

  const open = useCallback(
    async (id: string) => {
      try {
        const r = await loadProject(id);
        assets.addAll(r.blobs, false);
        openStore(r.project, r.token);
        if (r.recovered) setTimeout(() => current.current?.toast('Restored your latest edits from before the page reloaded.'), 300);
        else if (r.migratedFrom !== null) setTimeout(() => current.current?.toast(`Upgraded from format v${r.migratedFrom}. A copy of the original was kept in this browser.`), 300);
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
    if (!builtins || resumeStarted.current) return;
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
  }, [builtins, open]);

  // Remember the open project for this tab so a reload returns to it.
  useEffect(() => {
    if (store) sessionStorage.setItem(OPEN_KEY, store.getState().project.id);
  }, [store]);

  const exit = async () => {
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
  if (!builtins || (!resumed && !store))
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
      heroUrl={hero}
      theme={theme}
      setTheme={setTheme}
      firstRun={firstRun}
      onFirstRunDone={() => {
        localStorage.setItem(ONBOARDED_KEY, '1');
        setFirstRun(false);
      }}
      onOpen={open}
      onNew={() => openStore(createEmptyProject(builtins), null)}
      onDemo={() => openStore(createDemoProject(builtins), null)}
      onDelete={deleteProject}
      onImport={async (file) => {
        try {
          const r = await validateProjectArchive(file);
          assets.addAll(r.blobs, false);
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
