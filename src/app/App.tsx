import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createDemoProject, createEmptyProject, loadBuiltins, type Builtins } from '../assets/builtin';
import { newId } from '../domain/commands';
import { validateProjectArchive } from '../persistence/archive';
import { deleteProject, loadProject, logError, saveProject } from '../persistence/db';
import { FONT_FAMILY } from '../render/layout';
import { AboutDialog, OnboardingDialog } from '../ui/dialogs';
import { Editor } from '../ui/Editor';
import { Library } from '../ui/Library';
import { AssetStore, EditorStore } from './store';
import type { Project } from '../domain/types';

const ONBOARDED_KEY = 'panelcraft.onboarding.done';

export function App() {
  const assets = useMemo(() => new AssetStore(), []);
  const [builtins, setBuiltins] = useState<Builtins | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [store, setStore] = useState<EditorStore | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [about, setAbout] = useState(false);
  const [onboarding, setOnboarding] = useState(() => localStorage.getItem(ONBOARDED_KEY) !== '1');

  useEffect(() => {
    (async () => {
      const b = await loadBuiltins();
      assets.addAll(b.blobs);
      await document.fonts.load(`700 24px ${FONT_FAMILY}`);
      if (!document.fonts.check(`700 24px ${FONT_FAMILY}`)) throw new Error('The lettering font could not be loaded, so lettering cannot be laid out.');
      setBuiltins(b);
    })().catch((e) => {
      void logError(String(e));
      setBootError(e instanceof Error ? e.message : String(e));
    });
  }, [assets]);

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

  const finishOnboarding = () => {
    localStorage.setItem(ONBOARDED_KEY, '1');
    setOnboarding(false);
  };

  const current = useRef<EditorStore | null>(null);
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
  const demoPreview = useMemo(() => (builtins && onboarding ? createDemoProject(builtins) : null), [builtins, onboarding]);

  const open = useCallback(
    async (id: string) => {
      try {
        const r = await loadProject(id);
        assets.addAll(r.blobs);
        openStore(r.project, r.token);
      } catch (e) {
        current.current?.dispose();
        current.current = null;
        setStore(null);
        setError(e instanceof Error ? e.message : String(e));
      }
    },
    [assets, openStore],
  );

  const exit = async () => {
    if (store) {
      await store.flush();
      store.dispose();
    }
    current.current = null;
    setStore(null);
  };

  if (bootError)
    return (
      <div className="library">
        <div className="notice error" role="alert">
          PanelCraft could not start: {bootError}
        </div>
      </div>
    );
  if (!builtins) return <p className="muted" style={{ padding: 24 }}>Loading PanelCraft…</p>;

  const newProject = () => openStore(createEmptyProject(builtins), null);
  const demo = () => openStore(createDemoProject(builtins), null);

  return (
    <>
      {store ? (
        <Editor
          key={store.getState().project.id}
          store={store}
          onExit={exit}
          onReopen={() => void open(store.getState().project.id)}
          onSaveCopy={() => {
            const p = store.getState().project;
            openStore({ ...p, id: newId('proj'), title: `${p.title} (copy)` }, null);
          }}
        />
      ) : (
        <Library
          error={error}
          onOpen={open}
          onNew={newProject}
          onDemo={demo}
          onAbout={() => setAbout(true)}
          onDelete={deleteProject}
          onImport={async (file) => {
            try {
              const r = await validateProjectArchive(file);
              assets.addAll(r.blobs);
              const token = await saveProject(r.project, (h) => assets.get(h), null);
              openStore(r.project, token);
            } catch (e) {
              setError(`The import did not complete: ${e instanceof Error ? e.message : String(e)} Your existing projects were not changed.`);
            }
          }}
        />
      )}
      {about && <AboutDialog onClose={() => setAbout(false)} />}
      {onboarding && !store && (
        <OnboardingDialog
          demo={demoPreview}
          assets={assets}
          onClose={finishOnboarding}
          onDemo={() => {
            finishOnboarding();
            demo();
          }}
          onNew={() => {
            finishOnboarding();
            newProject();
          }}
        />
      )}
    </>
  );
}
