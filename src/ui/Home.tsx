import { ArrowUpRight, BookOpen, FileUp, Library, Moon, Plus, Sun, SunMoon, Trash2 } from 'lucide-react';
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
import { CURATED, FEATURED_KEYS } from '../assets/curated';
import { FEATURE_LINES, FEATURE_TITLE } from '../assets/studioStarters';
type Row = Awaited<ReturnType<typeof listProjects>>[number];

export function Home(props: {
  onOpen: (id: string) => void;
  onNew: React.ComponentProps<typeof NewComicDialog>['onCreate'];
  onFeatured: (index: number) => Promise<void>;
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
  const [chooser, setChooser] = useState(false);
  const [explore, setExplore] = useState(false);
  const [loading, setLoading] = useState(false);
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
          <div className="home-heading">
            <h1>{rows?.length && !explore ? 'Your comics' : 'Make a comic'}</h1>
            <div className="row">
              <button className="btn primary" onClick={() => setChooser(true)}>
                <Plus size={16} /> New comic
              </button>
              <button className="btn" onClick={() => fileRef.current?.click()}>
                <FileUp size={15} /> Import .panelcraft
              </button>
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
            </div>
          </div>
          {rows && (!rows.length || explore) && (
            <section className="feature-spread" aria-label="Editable starter comic">
              <div className="spread-title">
                <h2>{FEATURE_TITLE}</h2>
                <span>Choose a panel to make your copy.</span>
              </div>
              <div className="spread-panels">
                {FEATURED_KEYS.map((key, index) => {
                  const art = CURATED.find((a) => a.key === key)!;
                  return (
                    <button
                      key={key}
                      className="spread-panel"
                      disabled={loading}
                      aria-label={'Edit this panel · ' + (index + 1) + ' · ' + art.name}
                      onClick={async () => {
                        setLoading(true);
                        try {
                          await props.onFeatured(index);
                        } catch (e) {
                          setLoadError(String(e));
                        } finally {
                          setLoading(false);
                        }
                      }}
                    >
                      <img src={art.image} alt={art.name} />
                      <span className={'spread-letter line-' + index}>{FEATURE_LINES[index]}</span>
                      <span className="spread-edit">
                        Edit this panel <ArrowUpRight size={15} />
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="spread-credit">
                <span>Artwork by Katsushika Hokusai · The Metropolitan Museum of Art</span>
                <a href="/art/CREDITS.txt">Art credits</a>
              </div>
            </section>
          )}
          {rows && rows.length > 0 && (
            <button className="btn" aria-expanded={explore} onClick={() => setExplore(!explore)}>
              {explore ? 'Hide starters' : 'Explore starters'}
            </button>
          )}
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
          <div className="shelf-heading">
            <h2>{rows?.length ? 'Projects on this device' : 'Your comics'}</h2>
            <button className="btn ghost" onClick={() => setGallery(true)}>
              <Library size={16} /> Browse demos
            </button>
          </div>
          {rows === null ? (
            <p className="muted">Loading…</p>
          ) : rows.length === 0 ? (
            <div className="empty-state">
              No comics yet. Start a new comic, import a .panelcraft file, or browse the demos to see finished examples.
            </div>
          ) : (
            <ul className="project-list" aria-label="Your comics">
              {rows.map((r, i) => (
                <li key={r.id} className="project-card">
                  <ComicCover id={r.id} title={r.title} renderer={props.renderer} assets={props.assets} />
                  <h3 className="truncate" title={r.title}>
                    {r.title}
                  </h3>
                  <span className="muted small">
                    {r.chapterCount} chapter{r.chapterCount === 1 ? '' : 's'} · {r.panelCount} panel{r.panelCount === 1 ? '' : 's'} ·{' '}
                    {new Date(r.updatedAt).toLocaleString()}
                  </span>
                  <div className="row">
                    <button
                      className="btn primary sm"
                      onClick={() => props.onOpen(r.id)}
                      aria-label={i === 0 ? `Continue drawing · Open ${r.title}` : `Open ${r.title}`}
                    >
                      {i === 0 ? 'Continue drawing' : 'Open'}
                    </button>
                    <button className="btn sm ghost danger" onClick={() => setConfirm(r)} aria-label={`Delete ${r.title}`}>
                      <Trash2 size={13} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="faint small" style={{ marginTop: 24 }}>
            Comics and character libraries are stored in this browser. Browsers can clear site data, so download a .panelcraft backup from File in the
            editor.
          </p>
        </main>
      </div>
      {chooser && <NewComicDialog onClose={() => setChooser(false)} onCreate={props.onNew} />}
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
