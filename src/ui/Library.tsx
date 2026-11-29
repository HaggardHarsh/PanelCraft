import { useEffect, useRef, useState } from 'react';
import { listProjects } from '../persistence/db';
import { Modal } from './Modal';

type Row = Awaited<ReturnType<typeof listProjects>>[number];

export function Library(props: {
  onOpen: (id: string) => void;
  onNew: () => void;
  onDemo: () => void;
  onImport: (file: File) => void;
  onDelete: (id: string) => Promise<void>;
  onAbout: () => void;
  error: string | null;
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Row | null>(null);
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

  return (
    <div className="library">
      <header>
        <h1 className="logo" tabIndex={-1}>
          Panel<span>Craft</span>
        </h1>
        <span className="muted">Dialogue in, editable comic out.</span>
        <span className="spacer" />
        <button onClick={props.onAbout}>About</button>
      </header>
      {(props.error || loadError) && (
        <div className="notice error" role="alert" style={{ marginBottom: 16 }}>
          {props.error ?? loadError}
        </div>
      )}
      <div className="row" style={{ marginBottom: 16 }}>
        <button className="primary" onClick={props.onNew}>
          New project
        </button>
        <button onClick={props.onDemo}>Open the railway-station demo</button>
        <button onClick={() => fileRef.current?.click()}>Import .panelcraft file…</button>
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
      {rows === null ? (
        <p className="muted">Loading projects…</p>
      ) : rows.length === 0 ? (
        <div className="empty">
          <h2 style={{ fontSize: 18, marginBottom: 8 }}>No projects yet</h2>
          <p>Start from a blank scene, or open the demo to see how revisions work.</p>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button className="primary" onClick={props.onNew}>
              New project
            </button>
            <button onClick={props.onDemo}>Open the demo</button>
          </div>
        </div>
      ) : (
        <ul className="project-list" aria-label="Your projects">
          {rows.map((r) => (
            <li key={r.id} className="project-card">
              <h3 className="truncate" title={r.title}>
                {r.title}
              </h3>
              <span className="muted">
                {r.panelCount} panel{r.panelCount === 1 ? '' : 's'} · edited {new Date(r.updatedAt).toLocaleString()}
              </span>
              <div className="row">
                <button className="primary" onClick={() => props.onOpen(r.id)} aria-label={`Open ${r.title}`}>
                  Open
                </button>
                <button className="danger" onClick={() => setConfirm(r)} aria-label={`Delete ${r.title}`}>
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="muted" style={{ marginTop: 24 }}>
        Projects are stored in this browser only. Browsers can clear site data, so use “Download project” in the editor for a portable backup.
      </p>
      {confirm && (
        <Modal
          title={`Delete “${confirm.title}”?`}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <button onClick={() => setConfirm(null)}>Cancel</button>
              <button
                className="primary"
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
          <p>This removes the project from this browser. It cannot be undone. Download it first if you want a backup.</p>
        </Modal>
      )}
    </div>
  );
}
