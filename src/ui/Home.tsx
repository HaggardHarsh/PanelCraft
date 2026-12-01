import { ArrowUpRight, FileUp, Library, Moon, Sun, SunMoon } from 'lucide-react';
import { useRef, useState } from 'react';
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
  const [chooser, setChooser] = useState<{ preset?: string; layout?: string } | null>(null);
  const [catalog, setCatalog] = useState<{ category: CatalogCategory | 'all'; entryId?: string } | null>(null);
  const [lettering, setLettering] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(() => window.location.hash === '#projects');
  const [gallery, setGallery] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [about, setAbout] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  function closeProjects() {
    setProjectsOpen(false);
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
            closeProjects();
            props.onImport(f);
          }
        }}
      />
      <div className="home-inner" inert={projectsOpen}>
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
            aria-expanded={projectsOpen}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              setProjectsOpen(true);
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
          <StudioIntro onStart={() => setChooser({})} />
          <div className="studio-highlights">
            <ArtWall onBrowse={(category, entryId) => setCatalog({ category, entryId })} />
            <AiHighlight />
          </div>
          <StudioFeatures />
          <HomeTools onFormat={(preset, layout) => setChooser({ preset, layout })} onLetter={() => setLettering(true)} />
          <nav className="studio-extras" aria-label="More ways to start">
            <button className="btn ghost" aria-label="Browse demos" onClick={() => setGallery(true)}>
              <Library size={15} /> Browse demos
            </button>
            <button className="btn ghost" onClick={() => fileRef.current?.click()}>
              <FileUp size={15} /> Import .panelcraft
            </button>
          </nav>
        </main>
        <HomeFooter onAbout={() => setAbout(true)} />
      </div>
      {projectsOpen && (
        <ProjectDrawer
          onOpen={(id) => {
            closeProjects();
            props.onOpen(id);
          }}
          onClose={closeProjects}
          onImport={() => fileRef.current?.click()}
          onDelete={props.onDelete}
          assets={props.assets}
          renderer={props.renderer}
        />
      )}
      {chooser && <NewComicDialog initialPreset={chooser.preset} initialLayout={chooser.layout} onClose={() => setChooser(null)} onCreate={props.onNew} />}
      {lettering && (
        <Modal title="Letter a comic" size="wide" onClose={() => setLettering(false)}>
          <LetteringStudio
            onOpen={props.onFeatured}
            onError={(message) => {
              setLettering(false);
              setLoadError(message);
            }}
          />
        </Modal>
      )}
      {catalog && <CatalogBrowser initial={catalog.category} initialEntry={catalog.entryId} onClose={() => setCatalog(null)} />}
      {about && (
        <Modal
          title="About PanelCraft Studio"
          onClose={() => setAbout(false)}
          footer={
            <button className="btn" onClick={() => setAbout(false)}>
              Close
            </button>
          }
        >
          <AboutContent />
        </Modal>
      )}
      {gallery && <DemoGallery renderer={props.renderer} assets={props.assets} onOpen={props.onDemo} onClose={() => setGallery(false)} />}
    </div>
  );
}
