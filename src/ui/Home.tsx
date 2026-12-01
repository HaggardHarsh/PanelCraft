import { ArrowUpRight, FileUp, Library, Moon, Sun, SunMoon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AssetStore } from '../app/store';
import type { ThemeSetting } from '../app/theme';
import type { RenderService } from '../render/service';
import { AboutContent } from './About';
import { Modal } from './common';
import { DemoGallery } from './DemoGallery';

import { NewComicDialog } from './NewComicDialog';
import { ProjectDrawer } from './ProjectDrawer';
import { StudioIntro, AiHighlight, StudioFeatures, HomeFooter } from './HomeHighlights';
import { ArtWall, HomeTools, LetteringStudio } from './HomeStudio';
import { CatalogBrowser } from './CatalogDialog';
import type { CatalogCategory } from '../catalog/types';

type HomeDialog =
  | { kind: 'create'; preset?: string; layout?: string }
  | { kind: 'catalog'; category: CatalogCategory | 'all'; entryId?: string }
  | { kind: 'projects' | 'lettering' | 'gallery' | 'about' };

export function Home(props: {
  onOpen: (id: string) => void;
  onNew: React.ComponentProps<typeof NewComicDialog>['onCreate'];
  onFeatured: (index: number, lines: string[]) => Promise<void>;
  onDemo: (key: string) => Promise<void>;
  onImport: (file: File) => void;
  onDelete: (id: string) => Promise<void>;
  error: string | null;
  notice: string | null;
  theme: ThemeSetting;
  setTheme: (t: ThemeSetting) => void;
  renderer: RenderService;
  assets: AssetStore;
}) {
  const [dialog, setDialog] = useState<HomeDialog | null>(() => (window.location.hash === '#projects' ? { kind: 'projects' } : null));
  const [loadError, setLoadError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function followProjectsLink() {
      if (window.location.hash === '#projects') setDialog({ kind: 'projects' });
      else setDialog((current) => (current?.kind === 'projects' ? null : current));
    }
    window.addEventListener('hashchange', followProjectsLink);
    return () => window.removeEventListener('hashchange', followProjectsLink);
  }, []);
  function closeDialog() {
    setDialog(null);
    if (window.location.hash === '#projects') window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  const t = props.theme;
  return (
    <div className="home">
      <input
        ref={fileRef}
        hidden
        type="file"
        accept=".panelcraft,application/zip"
        aria-label="Import a PanelCraft project file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) {
            closeDialog();
            props.onImport(f);
          }
        }}
      />
      <div className="home-inner" inert={!!dialog}>
        <header className="row">
          <span className="brand-mark" aria-hidden="true">
            P
          </span>
          <nav className="landing-nav" aria-label="Main navigation">
            <a href="#features">Features</a>
            <a href="#about">About</a>
          </nav>
          <span className="spacer" />
          <a
            className="projects-link"
            href="#projects"
            aria-haspopup="dialog"
            aria-expanded={dialog?.kind === 'projects'}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              setDialog({ kind: 'projects' });
            }}
          >
            Continue with your projects <ArrowUpRight size={15} />
          </a>
          <button
            className="btn ghost icon"
            aria-label={`Theme: ${t}`}
            title={`Theme: ${t}`}
            onClick={() => props.setTheme(t === 'system' ? 'dark' : t === 'dark' ? 'light' : 'system')}
          >
            {t === 'dark' ? <Moon size={15} /> : t === 'light' ? <Sun size={15} /> : <SunMoon size={15} />}
          </button>
        </header>
        <main>
          {(props.error || loadError) && (
            <div className="notice error" role="alert" style={{ marginBottom: 16 }}>
              {props.error ?? loadError}
            </div>
          )}
          {props.notice && (
            <div className="notice info" role="status" style={{ marginBottom: 16 }}>
              {props.notice}
            </div>
          )}
          <StudioIntro onStart={() => setDialog({ kind: 'create' })} />
          <div className="studio-highlights">
            <ArtWall onBrowse={(category, entryId) => setDialog({ kind: 'catalog', category, entryId })} />
            <AiHighlight />
          </div>
          <StudioFeatures />
          <HomeTools onFormat={(preset, layout) => setDialog({ kind: 'create', preset, layout })} onLetter={() => setDialog({ kind: 'lettering' })} />
          <nav className="studio-extras" aria-label="More ways to start">
            <button className="btn ghost" aria-label="Browse demos" onClick={() => setDialog({ kind: 'gallery' })}>
              <Library size={15} /> Browse demos
            </button>
            <button className="btn ghost" onClick={() => fileRef.current?.click()}>
              <FileUp size={15} /> Import .panelcraft
            </button>
          </nav>
        </main>
        <HomeFooter onAbout={() => setDialog({ kind: 'about' })} />
      </div>
      {dialog?.kind === 'projects' && (
        <ProjectDrawer
          onOpen={(id) => {
            closeDialog();
            props.onOpen(id);
          }}
          onClose={closeDialog}
          onImport={() => fileRef.current?.click()}
          onDelete={props.onDelete}
          assets={props.assets}
          renderer={props.renderer}
        />
      )}
      {dialog?.kind === 'create' && <NewComicDialog initialPreset={dialog.preset} initialLayout={dialog.layout} onClose={closeDialog} onCreate={props.onNew} />}
      {dialog?.kind === 'lettering' && (
        <Modal title="Letter a comic" size="wide" onClose={closeDialog}>
          <LetteringStudio
            onOpen={props.onFeatured}
            onError={(message) => {
              closeDialog();
              setLoadError(message);
            }}
          />
        </Modal>
      )}
      {dialog?.kind === 'catalog' && <CatalogBrowser initial={dialog.category} initialEntry={dialog.entryId} onClose={closeDialog} />}
      {dialog?.kind === 'about' && (
        <Modal
          title="About PanelCraft Studio"
          onClose={closeDialog}
          footer={
            <button className="btn" onClick={closeDialog}>
              Close
            </button>
          }
        >
          <AboutContent />
        </Modal>
      )}
      {dialog?.kind === 'gallery' && <DemoGallery renderer={props.renderer} assets={props.assets} onOpen={props.onDemo} onClose={closeDialog} />}
    </div>
  );
}
