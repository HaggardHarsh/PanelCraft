import { useEffect, useRef } from 'react';
import type { AssetStore } from '../app/store';
import type { Project } from '../domain/types';
import type { PanelRenderLayout } from '../render/layout';
import { PanelSvg } from './PanelSvg';

/** Vertical reading view: same layouts as editor and export, scaled to fit any width up to 800 px. */
export function Reader({
  project,
  layouts,
  assets,
  onClose,
}: {
  project: Project;
  layouts: PanelRenderLayout[];
  assets: AssetStore;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      opener?.focus();
    };
  }, [onClose]);
  return (
    <div className="reader" role="dialog" aria-modal="true" aria-label={`Reading ${project.title}`}>
      <div className="reader-bar">
        <strong className="truncate" title={project.title}>
          {project.title}
        </strong>
        <span className="spacer" />
        <button ref={closeRef} onClick={onClose}>
          Close reader
        </button>
      </div>
      <div className="reader-column">
        {layouts.map((l, i) => (
          <div key={l.panelId} style={{ marginBottom: `${(project.panels[l.panelId].gap / 800) * 100}%` }}>
            <PanelSvg layout={l} assets={assets} label={`Panel ${i + 1}`} />
          </div>
        ))}
      </div>
    </div>
  );
}
