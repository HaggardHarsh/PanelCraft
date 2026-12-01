import { FileUp, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AssetStore } from '../app/store';
import { listProjects } from '../persistence/db';
import type { RenderService } from '../render/service';
import { ComicCover } from './ComicCover';
import { Modal } from './common';

type ProjectRow = Awaited<ReturnType<typeof listProjects>>[number];

export function ProjectDrawer(props: {
  renderer: RenderService;
  assets: AssetStore;
  onOpen: (id: string) => void;
  onDelete: (id: string) => Promise<void>;
  onImport: () => void;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<ProjectRow[] | null>(null);
  const [confirm, setConfirm] = useState<ProjectRow | null>(null);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const drawer = useRef<HTMLDivElement>(null);
  const afterDelete = useRef<HTMLElement | null>(null);
  useEffect(() => {
    let active = true;
    listProjects()
      .then((projects) => {
        if (active) setRows(projects);
      })
      .catch(() => {
        if (active) setError('This browser could not read your saved comics.');
      });
    return () => {
      active = false;
    };
  }, []);
  async function remove(project: ProjectRow) {
    const cards = Array.from(drawer.current?.querySelectorAll<HTMLButtonElement>('.stack-open') ?? []);
    const index = rows?.findIndex((row) => row.id === project.id) ?? -1;
    afterDelete.current = cards[index + 1] ?? cards[index - 1] ?? drawer.current?.querySelector<HTMLButtonElement>('header button') ?? null;
    setError('');
    setDeleting(true);
    try {
      await props.onDelete(project.id);
      setRows((current) => current?.filter((row) => row.id !== project.id) ?? []);
    } catch {
      setError('The comic could not be deleted. Please try again.');
    } finally {
      setDeleting(false);
      setConfirm(null);
    }
  }
  return (
    <>
      <div ref={drawer} inert={!!confirm}>
        <Modal
          id="projects"
          size="drawer"
          title={
            <>
              <span className="drawer-sheets" aria-hidden="true">
                <i />
              </span>
              Your projects
            </>
          }
          onClose={props.onClose}
          fallbackFocus={() => document.querySelector<HTMLAnchorElement>('.projects-link')}
          footer={
            <>
              <p className="muted small">Saved in this browser. Back up a comic from File in the editor.</p>
              <button className="btn" onClick={props.onImport}>
                <FileUp size={15} /> Import .panelcraft
              </button>
            </>
          }
        >
          {error && (
            <p className="notice error" role="alert">
              {error}
            </p>
          )}
          {rows === null ? (
            !error && <p role="status">Loading comics…</p>
          ) : rows.length === 0 ? (
            <p className="muted">No comics yet. Start creating or import a .panelcraft file.</p>
          ) : (
            <ul className="project-stack" aria-label="Saved comics">
              {rows.map((project) => (
                <li key={project.id}>
                  <button className="stack-open" aria-label={`Open ${project.title}`} onClick={() => props.onOpen(project.id)}>
                    <ComicCover id={project.id} title={project.title} renderer={props.renderer} assets={props.assets} />
                    <span>
                      <strong>{project.title}</strong>
                      <small>
                        {project.panelCount} {project.panelCount === 1 ? 'panel' : 'panels'} · {new Date(project.updatedAt).toLocaleDateString()}
                      </small>
                    </span>
                  </button>
                  <button className="btn ghost danger" onClick={() => setConfirm(project)} aria-label={`Delete ${project.title}`}>
                    <Trash2 size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Modal>
      </div>
      {confirm && (
        <Modal
          title={`Delete “${confirm.title}”?`}
          fallbackFocus={() => afterDelete.current}
          onClose={() => {
            if (!deleting) setConfirm(null);
          }}
          footer={
            <>
              <button className="btn" disabled={deleting} onClick={() => setConfirm(null)}>
                Cancel
              </button>
              <button className="btn primary" disabled={deleting} onClick={() => void remove(confirm)}>
                Delete permanently
              </button>
            </>
          }
        >
          <p>This removes the comic and its character library from this browser. Download a backup first if you want to keep a copy.</p>
        </Modal>
      )}
    </>
  );
}
