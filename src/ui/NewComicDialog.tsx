import { useId, useState } from 'react';
import { layoutFrames, VERTICAL_PANELS, customTemplate, layoutName, PAGE_LAYOUTS, PRESETS, VERTICAL_LAYOUT, type CustomSize } from '../publish/presets';
import { ChoiceTabs } from './ChoiceTabs';
import { Modal } from './common';

const FAMILIES = ['Manga', 'Manhwa / webtoon', 'Manhua', 'Western / custom'] as const;
const familyChoices = FAMILIES.map((value) => ({ value, label: value }));
const describe = (id: string) => (id === VERTICAL_LAYOUT.id ? VERTICAL_LAYOUT.description : PAGE_LAYOUTS.find((l) => l.id === id)?.description);

/** New Comic: browse by manga / manhwa / manhua / western, pick the real format, then blank or a sample layout. */
export function NewComicDialog({
  onCreate,
  onClose,
  initialPreset,
  initialLayout,
}: {
  initialPreset?: string;
  initialLayout?: string;
  onCreate: (presetId: string, layoutId: string | null, custom?: CustomSize, entry?: 'novel' | 'import') => void;
  onClose: () => void;
}) {
  const panelId = useId();
  const first = PRESETS.find((p) => p.id === initialPreset) ?? PRESETS.find(p => p.id === 'vertical-webtoon')!;
  const [family, setFamily] = useState<(typeof FAMILIES)[number]>(first.family);
  const [picked, setPicked] = useState(first.id);
  const preset = PRESETS.find((p) => p.id === picked)!;
  const [layout, setLayout] = useState(initialLayout && first.layouts.includes(initialLayout) ? initialLayout : first.layouts[0]);
  const [custom, setCustom] = useState<CustomSize>({ width: 180, height: 260, unit: 'mm', ppi: 300, bleed: 3, reading: 'ltr' });
  const pick = (id: string) => {
    const p = PRESETS.find((x) => x.id === id)!;
    setPicked(id);
    setLayout(p.layouts[0]);
  };
  const scale = custom.unit === 'mm' ? 1 : custom.unit === 'in' ? 25.4 : 25.4 / custom.ppi;
  const valid =
    !preset.custom ||
    (custom.ppi >= 72 &&
      custom.ppi <= 1200 &&
      Number.isInteger(custom.ppi) &&
      [custom.width, custom.height].every((value) => value * scale >= 50 && value * scale <= 1000) &&
      (custom.unit === 'px' || (custom.bleed >= 0 && custom.bleed <= 20)));
  const ct = preset.custom && valid ? customTemplate(custom) : null;
  const template = ct ?? preset.output.page;
  const layoutDef = PAGE_LAYOUTS.find((item) => item.id === layout);
  const direction = preset.custom ? custom.reading : preset.output.reading;
  let y = 0;
  const frames =
    template && layoutDef
      ? layoutFrames(layoutDef, template, direction)
      : VERTICAL_PANELS.map((panel) => {
          const frame = { x: 0, y, w: 800, h: panel.height };
          y += panel.height + panel.gap;
          return frame;
        });
  const width = template?.pageW ?? 800;
  const height = template?.pageH ?? y - VERTICAL_PANELS[VERTICAL_PANELS.length - 1].gap;
  const num = (k: keyof CustomSize) => (e: React.ChangeEvent<HTMLInputElement>) => setCustom({ ...custom, [k]: Number(e.target.value) || 0 });
  return (
    <Modal
      title="New comic"
      size="wide"
      onClose={onClose}
      footer={
        <>

          <button className="btn" disabled={!valid} onClick={() => onCreate(picked, null, preset.custom ? custom : undefined, 'import')}>Paste a formatted script</button>
          <span className="spacer" />
          <button className="btn" disabled={!valid} onClick={() => onCreate(picked, null, preset.custom ? custom : undefined)}>
            Start blank
          </button>
          <button className="btn" disabled={!valid} onClick={() => onCreate(picked, layout, preset.custom ? custom : undefined)}>
            Start from sample
          </button>
        </>
      }
    >
      <section className="novel-entry">
        <div><strong>Start with your story</strong><p>Paste a passage to draft panels, dialogue and visual directions.</p></div>
          <button className="btn primary" disabled={!valid} onClick={() => onCreate(picked, null, preset.custom ? custom : undefined, 'novel')}>Adapt a novel excerpt</button>
      </section>
      <ChoiceTabs
        label="Comic family"
        panelId={panelId}
        choices={familyChoices}
        selected={family}
        onSelect={(value) => {
          setFamily(value);
          pick(PRESETS.find((preset) => preset.family === value)!.id);
        }}
      />
      <div className="preset-workbench" id={panelId} role="tabpanel" aria-label={family}>
        <div className="preset-options">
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
              <select
                aria-label="Reading direction"
                value={custom.reading}
                onChange={(e) => setCustom({ ...custom, reading: e.target.value as CustomSize['reading'] })}
              >
                <option value="ltr">Left to right</option>
                <option value="rtl">Right to left</option>
              </select>
            </div>
          )}
          {!valid && (
            <p className="notice error" role="alert">
              Choose a trim between 50 and 1000 mm in each direction, 72–1200 PPI, and up to 20 mm bleed.
            </p>
          )}
          <dl className="preset-facts" aria-label={`${preset.name} details`}>
            <dt>Trim</dt>
            <dd>{ct ? `${ct.pageW.toFixed(1)} × ${ct.pageH.toFixed(1)} mm trim, ${ct.bleed} mm bleed` : preset.trim}</dd>
            <dt>Drawing resolution</dt>
            <dd>{preset.drawing}</dd>
            <dt>Export</dt>
            <dd>{ct ? `${Math.round((ct.pageW / 25.4) * ct.ppi)} × ${Math.round((ct.pageH / 25.4) * ct.ppi)} px trim at ${ct.ppi} PPI` : preset.export}</dd>
          </dl>
        </div>
        <figure className="preset-proof">
          {valid && (
            <svg role="img" aria-label={layoutName(layout) + ' layout preview'} viewBox={`0 0 ${width} ${height}`} style={{ aspectRatio: width / height }}>
              <rect width={width} height={height} fill="var(--proof-paper)" />
              {frames.map((frame, index) => (
                <g key={index}>
                  <rect
                    x={frame.x}
                    y={frame.y}
                    width={frame.w}
                    height={frame.h}
                    fill="var(--proof-tint)"
                    stroke="var(--proof-rule)"
                    strokeWidth={width / 180}
                  />
                  <text
                    x={frame.x + frame.w / 2}
                    y={frame.y + frame.h / 2}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="var(--proof-rule)"
                    fontSize={width / 12}
                  >
                    {index + 1}
                  </text>
                </g>
              ))}
            </svg>
          )}
          <figcaption>
            <label>
              Sample layout
              <select value={layout} onChange={(e) => setLayout(e.target.value)}>
                {preset.layouts.map((id) => (
                  <option key={id} value={id}>
                    {layoutName(id)}
                  </option>
                ))}
              </select>
            </label>
            <span>
              {describe(layout)} · {frames.length} {frames.length === 1 ? 'panel' : 'panels'}
            </span>
          </figcaption>
        </figure>
      </div>
    </Modal>
  );
}
