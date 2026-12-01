import { BookOpen, FileUp, Library, Moon, Plus, Sun, SunMoon, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AssetStore } from '../app/store';
import type { ThemeSetting } from '../app/theme';
import { listProjects } from '../persistence/db';
import type { RenderService } from '../render/service';
import { AboutContent } from './About';
import { Modal } from './common';
import { DemoGallery } from './DemoGallery';

import { NewComicDialog } from './NewComicDialog';
import { ComicCover } from './ComicCover';
import { ArtWall, HomeTools, LetteringStudio } from './HomeStudio';
import { CatalogBrowser } from './CatalogDialog';
import type { CatalogCategory } from '../catalog/types';
type Row = Awaited<ReturnType<typeof listProjects>>[number];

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
  const [allProjects, setAllProjects] = useState(false);
  const [gallery, setGallery] = useState(false);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Row | null>(null);
  const [about, setAbout] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const refresh = () =>
    listProjects()
      .then(setRows)
      .catch((e) => {
        setRows([]);
        setLoadError(`This browser's storage could not be read: ${e instanceof Error ? e.message : e}`);
      });
  useEffect(() => {
    void refresh();
  }, []);
  const t = props.theme;
  return (
    <div className="home">
      <div className="home-inner">
        <header className="row">
          <span className="brand">
            <span className="brand-mark">P</span> PanelCraft Studio
          </span>
          <span className="spacer" />
          <nav className="home-actions" aria-label="Comic actions">
            <button className="btn primary" onClick={() => setChooser({})}>
              <Plus size={16} /> New comic
            </button>
            <button className="btn ghost" aria-label="Import .panelcraft" onClick={() => fileRef.current?.click()}>
              <FileUp size={15} /> Import<span className="action-detail"> .panelcraft</span>
            </button>
            <button className="btn ghost" aria-label="Browse demos" onClick={() => setGallery(true)}>
              <Library size={15} /> Demos
            </button>
          </nav>
          <button className="btn ghost sm" onClick={() => setAbout(true)}>
            <BookOpen size={14} /> About
          </button>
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
          <input
            ref={fileRef}
            hidden
            type="file"
            accept=".panelcraft,application/zip"
            aria-label="Import a PanelCraft project file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) props.onImport(f);
            }}
          />
          <ArtWall onBrowse={(category, entryId) => setCatalog({ category, entryId })} />
          <HomeTools onFormat={(preset, layout) => setChooser({ preset, layout })} onLetter={() => setLettering(true)} />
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
          <section className="previous-projects" aria-labelledby="previous-projects-title">
            <div className="shelf-heading">
              <h2 id="previous-projects-title">Previous Projects</h2>
              {rows && rows.length > 3 && (
                <button className="btn sm ghost" aria-expanded={allProjects} onClick={() => setAllProjects(!allProjects)}>
                  {allProjects ? 'Show fewer' : 'View all ' + rows.length}
                </button>
              )}
            </div>
            {rows === null ? (
              <p className="muted">Loading…</p>
            ) : rows.length === 0 ? (
              <p className="small muted">No comics yet. Comics you save on this device will appear here.</p>
            ) : (
              <ul className="project-list" aria-label="Your comics">
                {(allProjects ? rows : rows.slice(0, 3)).map((r, i) => (
                  <li key={r.id} className="project-card">
                    <ComicCover id={r.id} title={r.title} renderer={props.renderer} assets={props.assets} />
                    <div className="project-summary">
                      <h3 className="truncate" title={r.title}>
                        {r.title}
                      </h3>
                      <span className="muted small">
                        {r.chapterCount} chapter{r.chapterCount === 1 ? '' : 's'} · {r.panelCount} panel{r.panelCount === 1 ? '' : 's'} ·{' '}
                        {new Date(r.updatedAt).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="row">
                      <button
                        className="btn primary sm"
                        onClick={() => props.onOpen(r.id)}
                        aria-label={i === 0 ? `Continue drawing · Open ${r.title}` : `Open ${r.title}`}
                      >
                        {i === 0 ? (
                          <>
                            Continue<span className="action-detail">drawing</span>
                          </>
                        ) : (
                          'Open'
                        )}
                      </button>
                      <button className="btn sm ghost danger" onClick={() => setConfirm(r)} aria-label={`Delete ${r.title}`}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <p className="faint small home-storage">Saved in this browser. Download a backup from File in the editor.</p>
        </main>
      </div>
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
      {confirm && (
        <Modal
          title={`Delete “${confirm.title}”?`}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <button className="btn" onClick={() => setConfirm(null)}>
                Cancel
              </button>
              <button
                className="btn primary"
                onClick={async () => {
                  await props.onDelete(confirm.id);
                  setConfirm(null);
                  void refresh();
                }}
              >
                Delete permanently
              </button>
            </>
          }
        >
          <p>This removes the comic and its character library from this browser. It cannot be undone. Download it first if you want a backup.</p>
        </Modal>
      )}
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
