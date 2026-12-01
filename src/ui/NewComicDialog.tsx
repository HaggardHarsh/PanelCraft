import { useState } from 'react';
import { PRESETS } from '../publish/presets';
import { Modal } from './common';

/** New Comic: pick a publishing format, then start blank or from its editable sample. */
export function NewComicDialog({ onCreate, onClose }: { onCreate: (presetId: string, sample: boolean) => void; onClose: () => void }) {
  const [picked, setPicked] = useState(PRESETS[0].id);
  const preset = PRESETS.find((p) => p.id === picked)!;
  return (
    <Modal
      title="New comic"
      size="wide"
      onClose={onClose}
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={() => onCreate(picked, false)}>
            Start blank
          </button>
          <button className="btn primary" onClick={() => onCreate(picked, true)}>
            Start from sample
          </button>
        </>
      }
    >
      <ul className="demo-grid" aria-label="Formats">
        {PRESETS.map((p) => (
          <li key={p.id}>
            <button className="art-item" aria-pressed={picked === p.id} onClick={() => setPicked(p.id)} style={{ padding: 12, gap: 6 }}>
              <span className="demo-genre" style={{ padding: 0 }}>
                {p.family}
              </span>
              <b style={{ padding: 0 }}>{p.name}</b>
              <span className="small muted" style={{ padding: 0 }}>
                {p.output.reading === 'rtl' ? 'Right-to-left' : p.output.format === 'vertical' ? 'Top-to-bottom scroll' : 'Left-to-right'}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <dl className="preset-facts" aria-label={`${preset.name} details`}>
        <dt>Trim</dt>
        <dd>{preset.trim}</dd>
        <dt>Drawing resolution</dt>
        <dd>{preset.drawing}</dd>
        <dt>Export</dt>
        <dd>{preset.export}</dd>
        <dt>Sample</dt>
        <dd>{preset.sample}</dd>
      </dl>
    </Modal>
  );
}
