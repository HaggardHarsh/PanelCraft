import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { EditorStore } from '../app/store';
import type { AssetMeta, CharacterInstance, ID, Project, Rect } from '../domain/types';
import { buildRenderPlan, figureBounds, flattenLayers, orientCrop, type PlanImage } from '../render/plan';
import { metrics } from '../render/service';
import { Modal } from './common';

const full = { x: 0, y: 0, w: 1, h: 1 };
const presets = { bust: { ...full, h: 0.62 }, head: { ...full, h: 0.42 } };
const arrowSteps: Record<string, number> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };
const edges = ['left', 'top', 'right', 'bottom'] as const;
type Edge = (typeof edges)[number];

function sameRect(a: Rect, b: Rect) {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

export function CharacterCrop({ store, project, panelId, instance, name, onChange }: {
  store: EditorStore;
  project: Project;
  panelId: ID;
  instance: CharacterInstance;
  name: string;
  onChange: (crop: Rect | null) => void;
}) {
  const [items, setItems] = useState<PlanImage[] | null>(null);
  const crop = instance.crop ?? full;
  const preset = sameRect(crop, full) ? 'none' : sameRect(crop, presets.bust) ? 'bust' : sameRect(crop, presets.head) ? 'head' : 'custom';
  const edit = () => {
    const plan = buildRenderPlan(project, panelId, metrics());
    const content = flattenLayers(plan.layers).find((layer) => layer.instanceId === instance.id)?.content;
    if (content?.t === 'images') setItems(content.items);
    else store.toast('Restore the character artwork to edit its crop.', 'error');
  };
  return (
    <>
      <div className="field">
        <label htmlFor="crop">Crop</label>
        <select id="crop" value={preset} onChange={(e) => {
          const value = e.target.value;
          if (value === 'custom') edit();
          else onChange(value === 'head' || value === 'bust' ? presets[value] : null);
        }}>
          <option value="none">Full figure</option>
          <option value="bust">Waist up</option>
          <option value="head">Head and shoulders</option>
          <option value="custom">Custom crop…</option>
        </select>
      </div>
      {preset === 'custom' && <button className="btn sm" onClick={edit}>Edit crop…</button>}
      {items && createPortal(
        <div onKeyDown={(e) => e.stopPropagation()}>
          <CropEditor items={items} store={store} name={name} crop={crop}
            onClose={() => setItems(null)}
            onApply={(rect) => {
              onChange(sameRect(rect, full) ? null : rect);
              setItems(null);
            }}
          />
        </div>,
        document.body,
      )}
    </>
  );
}

export function ImageCrop({ asset, crop, store, onChange }: {
  asset: AssetMeta; crop?: Rect | null; store: EditorStore; onChange: (crop: Rect | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const item: PlanImage = { asset: asset.hash, w: asset.width, h: asset.height, matrix: [1, 0, 0, 1, 0, 0], role: 'image' };
  return (
    <div className="row">
      <button className="btn sm" onClick={() => setOpen(true)}>Crop artwork…</button>
      {crop && <button className="btn sm" onClick={() => onChange(null)}>Reset crop</button>}
      {open && createPortal(<div onKeyDown={(e) => e.stopPropagation()}>
        <CropEditor items={[item]} store={store} name={asset.name} crop={crop ?? full} onClose={() => setOpen(false)}
          onApply={(rect) => { onChange(sameRect(rect, full) ? null : rect); setOpen(false); }} />
      </div>, document.body)}
    </div>
  );
}

function CropEditor({ items, store, name, crop, onApply, onClose }: {
  items: PlanImage[];
  store: EditorStore;
  name: string;
  crop: Rect;
  onApply: (crop: Rect) => void;
  onClose: () => void;
}) {
  const bounds = figureBounds(items);
  const mirrored = items[0].matrix[0] < 0;
  const [rect, setRect] = useState(() => orientCrop(crop, mirrored));
  const stage = useRef<HTMLDivElement>(null);
  const sides = { left: rect.x, top: rect.y, right: rect.x + rect.w, bottom: rect.y + rect.h };
  const limits = {
    left: [0, sides.right - 0.01], top: [0, sides.bottom - 0.01],
    right: [sides.left + 0.01, 1], bottom: [sides.top + 0.01, 1],
  };
  function moveEdge(edge: Edge, value: number) {
    const [min, max] = limits[edge];
    const next = { ...sides, [edge]: Math.max(min, Math.min(max, value)) };
    setRect({ x: next.left, y: next.top, w: next.right - next.left, h: next.bottom - next.top });
  }
  return (
    <Modal fallbackFocus={() => document.getElementById('crop')} title={`Crop ${name}`} onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn primary" onClick={() => onApply(orientCrop(rect, mirrored))}>Apply crop</button>
    </>}>
      <p className="muted">Drag an edge to frame the artwork. Use the arrow keys for fine adjustments.</p>
      <div className="character-crop-workspace">
        <div ref={stage} className="character-crop-stage checker" style={{ width: `min(100%, ${44 * bounds.w / bounds.h}dvh)`, aspectRatio: `${bounds.w} / ${bounds.h}` }}>
          <svg viewBox={`${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`} role="img" aria-label={name}>
            {items.map((item) => <image key={item.role} href={store.assets.url(item.asset)} width={item.w} height={item.h} transform={`matrix(${item.matrix.join(' ')})`} />)}
          </svg>
          <div className="character-crop-mask" aria-hidden="true">
            <div style={{ left: rect.x * 100 + '%', top: rect.y * 100 + '%', width: rect.w * 100 + '%', height: rect.h * 100 + '%' }} />
          </div>
          {edges.map((edge) => {
            const horizontal = edge === 'left' || edge === 'right';
            return <button key={edge} type="button" role="slider" className="crop-handle"
              aria-label={edge + ' crop edge'} aria-orientation={horizontal ? 'horizontal' : 'vertical'}
              aria-valuemin={Math.round(limits[edge][0] * 100)}
              aria-valuemax={Math.round(limits[edge][1] * 100)}
              aria-valuenow={Math.round(sides[edge] * 100)} aria-valuetext={Math.round(sides[edge] * 100) + '%'}
              style={{ left: (horizontal ? sides[edge] : rect.x + rect.w / 2) * 100 + '%', top: (horizontal ? rect.y + rect.h / 2 : sides[edge]) * 100 + '%' }}
              onPointerDown={(e) => { if (e.isPrimary && e.button === 0) e.currentTarget.setPointerCapture(e.pointerId); }}
              onPointerMove={(e) => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId) || !stage.current) return;
                const box = stage.current.getBoundingClientRect();
                moveEdge(edge, horizontal ? (e.clientX - box.left) / box.width : (e.clientY - box.top) / box.height);
              }}
              onKeyDown={(e) => {
                const delta = arrowSteps[e.key];
                if (delta === undefined && e.key !== 'Home' && e.key !== 'End') return;
                e.preventDefault();
                moveEdge(edge, e.key === 'Home' ? 0 : e.key === 'End' ? 1 : sides[edge] + delta * 0.01);
              }} />;
          })}
        </div>
      </div>
    </Modal>
  );
}
