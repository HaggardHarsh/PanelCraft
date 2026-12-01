import { BookOpen, Brush, FileUp, Library, MessageSquareText, Moon, Plus, Send, Sun, SunMoon, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AssetStore } from '../app/store';
import type { ThemeSetting } from '../app/theme';
import { listProjects } from '../persistence/db';
import type { RenderService } from '../render/service';
import { AboutContent } from './About';
import { Modal } from './common';
import { DemoGallery } from './DemoGallery';
import { NewComicDialog } from './NewComicDialog';
import type { CustomSize } from '../publish/presets';

type Row = Awaited<ReturnType<typeof listProjects>>[number];

export function Home(props: {
  onOpen: (id: string) => void;
  onNew: (presetId: string, layoutId: string | null, custom?: CustomSize) => void;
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
  const [gallery, setGallery] = useState(false);
  const [chooser, setChooser] = useState(false);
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
          <button className="btn ghost icon" aria-label={`Theme: ${t}`} title={`Theme: ${t}`} onClick={() => props.setTheme(t === 'system' ? 'dark' : t === 'dark' ? 'light' : 'system')}>
            {t === 'dark' ? <Moon size={15} /> : t === 'light' ? <Sun size={15} /> : <SunMoon size={15} />}
          </button>
        </header>
        <section className="home-hero">
          <div className="stack" style={{ gap: 14 }}>
            <h1 tabIndex={-1}>Draw your cast once. Tell their story in every chapter.</h1>
            <p>Type a conversation and your characters step into panels with editable balloons, the way Microsoft Comic Chat turned chat into comics. Then paint, letter, direct and publish webtoon strips, print pages, PDF and layered PSD.</p>
            <p>Save the characters you draw to the Character Library, summon them anywhere, and ask for new poses drafted from your own art. Nothing changes your comic until you approve it.</p>
            <div className="row">
              <button className="btn primary" onClick={() => setChooser(true)}>
                <Plus size={14} /> New comic
              </button>
              <button className="btn" onClick={() => setGallery(true)}>
                <Library size={14} /> Browse demos
              </button>
              <button className="btn" onClick={() => fileRef.current?.click()}>
                <FileUp size={14} /> Import .panelcraft
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".panelcraft,application/zip"
                hidden
                aria-label="Import a PanelCraft project file"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) props.onImport(f);
                }}
              />
            </div>
          </div>
          <ol className="hero-steps" aria-label="How PanelCraft works">
            <li>
              <MessageSquareText size={18} />
              <span>
                <b>Write</b> Paste a conversation. Each line becomes a panel with an editable balloon.
              </span>
            </li>
            <li>
              <Brush size={18} />
              <span>
                <b>Draw</b> Paint on layers, save characters to the library and drop in backdrops and effects.
              </span>
            </li>
            <li>
              <Send size={18} />
              <span>
                <b>Publish</b> Export webtoon strips, print pages, PDF and layered PSD.
              </span>
            </li>
          </ol>
        </section>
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
        <h2 style={{ marginBottom: 12 }}>Your comics</h2>
        {rows === null ? (
          <p className="muted">Loading…</p>
        ) : rows.length === 0 ? (
          <div className="empty-state">No comics yet. Start a new comic, import a .panelcraft file, or browse the demos to see finished examples.</div>
        ) : (
          <ul className="project-list" aria-label="Your comics">
            {rows.map((r) => (
              <li key={r.id} className="project-card">
                <h3 className="truncate" title={r.title}>
                  {r.title}
                </h3>
                <span className="muted small">
                  {r.chapterCount} chapter{r.chapterCount === 1 ? '' : 's'} · {r.panelCount} panel{r.panelCount === 1 ? '' : 's'} · {new Date(r.updatedAt).toLocaleString()}
                </span>
                <div className="row">
                  <button className="btn primary sm" onClick={() => props.onOpen(r.id)} aria-label={`Open ${r.title}`}>
                    Open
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
          Comics and character libraries are stored in this browser. Browsers can clear site data, so download a .panelcraft backup from File in the editor.
        </p>
      </div>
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
      {chooser && <NewComicDialog onClose={() => setChooser(false)} onCreate={(id, layout, custom) => (setChooser(false), props.onNew(id, layout, custom))} />}
      {gallery && <DemoGallery renderer={props.renderer} assets={props.assets} onOpen={props.onDemo} onClose={() => setGallery(false)} />}
    </div>
  );
}
