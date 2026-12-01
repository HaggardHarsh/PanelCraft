import { useState } from 'react';
import { customTemplate, layoutName, PAGE_LAYOUTS, PRESETS, VERTICAL_LAYOUT, type CustomSize } from '../publish/presets';
import { Modal } from './common';

const FAMILIES = ['Manga', 'Manhwa / webtoon', 'Manhua', 'Western / custom'] as const;
const describe = (id: string) => (id === VERTICAL_LAYOUT.id ? VERTICAL_LAYOUT.description : PAGE_LAYOUTS.find((l) => l.id === id)?.description);

/** New Comic: browse by manga / manhwa / manhua / western, pick the real format, then blank or a sample layout. */
export function NewComicDialog({ onCreate, onClose }: { onCreate: (presetId: string, layoutId: string | null, custom?: CustomSize) => void; onClose: () => void }) {
  const [family, setFamily] = useState<(typeof FAMILIES)[number]>('Manga');
  const [picked, setPicked] = useState(PRESETS[0].id);
  const preset = PRESETS.find((p) => p.id === picked)!;
  const [layout, setLayout] = useState(preset.layouts[0]);
  const [custom, setCustom] = useState<CustomSize>({ width: 180, height: 260, unit: 'mm', ppi: 300, bleed: 3, reading: 'ltr' });
  const pick = (id: string) => {
    const p = PRESETS.find((x) => x.id === id)!;
    setPicked(id);
    setLayout(p.layouts[0]);
  };
  const ct = preset.custom ? customTemplate(custom) : null;
  const num = (k: keyof CustomSize) => (e: React.ChangeEvent<HTMLInputElement>) => setCustom({ ...custom, [k]: Number(e.target.value) || 0 });
  return (
    <Modal
      title="New comic"
      size="wide"
      onClose={onClose}
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={() => onCreate(picked, null, preset.custom ? custom : undefined)}>
            Start blank
          </button>
          <button className="btn primary" onClick={() => onCreate(picked, layout, preset.custom ? custom : undefined)}>
            Start from sample
          </button>
        </>
      }
    >
      <div className="art-tabs" role="tablist" aria-label="Comic family">
        {FAMILIES.map((f) => (
          <button key={f} role="tab" aria-selected={family === f} className={`btn sm ${family === f ? 'primary' : ''}`} onClick={() => (setFamily(f), pick(PRESETS.find((p) => p.family === f)!.id))}>
            {f}
          </button>
        ))}
      </div>
      <ul className="demo-grid" aria-label="Formats">
        {PRESETS.filter((p) => p.family === family).map((p) => (
          <li key={p.id}>
            <button className="art-item" aria-pressed={picked === p.id} onClick={() => pick(p.id)} style={{ padding: 12, gap: 6 }}>
              <b style={{ padding: 0 }}>{p.name}</b>
              <span className="small muted" style={{ padding: 0 }}>
                {p.output.format === 'vertical' ? 'Top-to-bottom scroll' : p.output.reading === 'rtl' ? 'Right-to-left pages' : 'Left-to-right pages'}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {preset.custom && (
        <div className="row" style={{ gap: 10, flexWrap: 'wrap', marginTop: 12 }} aria-label="Custom size">
          <label className="small">
            Width <input type="number" aria-label="Width" value={custom.width} onChange={num('width')} style={{ width: 80 }} />
          </label>
          <label className="small">
            Height <input type="number" aria-label="Height" value={custom.height} onChange={num('height')} style={{ width: 80 }} />
          </label>
          <select aria-label="Unit" value={custom.unit} onChange={(e) => setCustom({ ...custom, unit: e.target.value as CustomSize['unit'] })}>
            <option value="mm">mm</option>
            <option value="in">inches</option>
            <option value="px">pixels</option>
          </select>
          <label className="small">
            PPI <input type="number" aria-label="PPI" value={custom.ppi} onChange={num('ppi')} style={{ width: 70 }} />
          </label>
          {custom.unit !== 'px' && (
            <label className="small">
              Bleed (mm) <input type="number" aria-label="Bleed" value={custom.bleed} onChange={num('bleed')} style={{ width: 60 }} />
            </label>
          )}
          <select aria-label="Reading direction" value={custom.reading} onChange={(e) => setCustom({ ...custom, reading: e.target.value as CustomSize['reading'] })}>
            <option value="ltr">Left to right</option>
            <option value="rtl">Right to left</option>
          </select>
        </div>
      )}
      <dl className="preset-facts" aria-label={`${preset.name} details`}>
        <dt>Trim</dt>
        <dd>{ct ? `${ct.pageW.toFixed(1)} × ${ct.pageH.toFixed(1)} mm trim, ${ct.bleed} mm bleed` : preset.trim}</dd>
        <dt>Drawing resolution</dt>
        <dd>{preset.drawing}</dd>
        <dt>Export</dt>
        <dd>{ct ? `${Math.round((ct.pageW / 25.4) * ct.ppi)} × ${Math.round((ct.pageH / 25.4) * ct.ppi)} px trim at ${ct.ppi} PPI` : preset.export}</dd>
        <dt>Sample</dt>
        <dd>
          <select aria-label="Sample layout" value={layout} onChange={(e) => setLayout(e.target.value)}>
            {preset.layouts.map((l) => (
              <option key={l} value={l}>
                {layoutName(l)}
              </option>
            ))}
          </select>{' '}
          <span className="muted small">{describe(layout)}</span>
        </dd>
      </dl>
    </Modal>
  );
}
