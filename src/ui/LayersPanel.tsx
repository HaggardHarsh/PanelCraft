import {
  ArrowDown,
  ArrowUp,
  Box,
  Brush,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  FolderPlus,
  Image as ImageIcon,
  ImagePlus,
  Layers as LayersIcon,
  Lock,
  MessageSquare,
  Package,
  Shapes,
  SlidersHorizontal,
  SquareDashed,
  Trash2,
  User,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useEditor, type EditorStore } from '../app/store';
import { newId } from '../domain/commands';
import { artInsertIndex, findLayer, groupLayer, paintLayer } from '../domain/layers';
import { layerBase, type ID, type Layer } from '../domain/types';
import { LayerBlendControls } from './LayerBlendControls';
import { rasterizeLayer } from '../draw/ops';

const ICON: Record<Layer['kind'], ReactNode> = {
  background: <ImageIcon size={13} />,
  character: <User size={13} />,
  prop: <Package size={13} />,
  lettering: <MessageSquare size={13} />,
  paint: <Brush size={13} />,
  image: <ImageIcon size={13} />,
  shape: <Shapes size={13} />,
  adjustment: <SlidersHorizontal size={13} />,
  group: <LayersIcon size={13} />,
};

export function LayersPanel({ store, onAddImages }: { store: EditorStore; onAddImages: () => void }) {
  const project = useEditor(store, (s) => s.project);
  const panelId = useEditor(store, (s) => s.panelId);
  const selection = useEditor(store, (s) => s.selection);
  const maskEdit = useEditor(store, (s) => s.maskEdit);
  const [rasterizing, setRasterizing] = useState(false);
  const [drag, setDrag] = useState<{ id: ID; over: ID | null; mode: 'before' | 'into' } | null>(null);
  if (!panelId) return <p className="muted">Select a panel to see its layers.</p>;
  const panel = project.panels[panelId];
  const selected = selection?.kind === 'layer' ? [selection.layerId, ...selection.also] : [];
  const active = selection?.kind === 'layer' ? findLayer(panel.layers, selection.layerId) : null;

  const addAbove = (layer: Layer) => {
    const loc = active;
    const r = store.dispatch({ type: 'addLayer', panelId, layer, parentId: loc?.parentId ?? null, index: loc ? loc.index + 1 : artInsertIndex(panel.layers) });
    if (r.ok) store.selectLayer(layer.id);
  };

  const moveBy = (id: ID, delta: number) => {
    const loc = findLayer(panel.layers, id);
    if (!loc) return;
    const to = loc.index + delta;
    if (to < 0 || to >= loc.siblings.length) return;
    store.dispatch({ type: 'moveLayer', panelId, layerId: id, parentId: loc.parentId, index: to });
  };

  const onDrop = () => {
    if (!drag?.over || drag.over === drag.id) return setDrag(null);
    const target = findLayer(panel.layers, drag.over);
    if (!target) return setDrag(null);
    if (drag.mode === 'into' && target.layer.kind === 'group') store.dispatch({ type: 'moveLayer', panelId, layerId: drag.id, parentId: target.layer.id, index: target.layer.children.length });
    else {
      const src = findLayer(panel.layers, drag.id)!;
      let index = target.index + 1;
      if (src.parentId === target.parentId && src.index < target.index) index -= 1;
      store.dispatch({ type: 'moveLayer', panelId, layerId: drag.id, parentId: target.parentId, index });
    }
    setDrag(null);
  };

  const row = (l: Layer, depth: number): ReactNode => {
    const isSel = selected.includes(l.id);
    return (
      <li key={l.id}>
        <div
          className={`layer-row${drag?.over === l.id ? (drag.mode === 'into' ? ' drop-into' : ' drop-before') : ''}`}
          role="treeitem"
          aria-selected={isSel}
          aria-level={depth + 1}
          aria-expanded={l.kind === 'group' ? !l.collapsed : undefined}
          tabIndex={0}
          style={{ paddingLeft: 4 + depth * 14 }}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move';
            setDrag({ id: l.id, over: null, mode: 'before' });
          }}
          onDragOver={(e) => {
            if (!drag) return;
            e.preventDefault();
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            const into = l.kind === 'group' && e.clientY > r.top + r.height * 0.3 && e.clientY < r.bottom - r.height * 0.3;
            setDrag({ ...drag, over: l.id, mode: into ? 'into' : 'before' });
          }}
          onDrop={(e) => {
            e.preventDefault();
            onDrop();
          }}
          onDragEnd={() => setDrag(null)}
          onClick={(e) => store.selectLayer(l.id, e.shiftKey || e.metaKey || e.ctrlKey)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              store.selectLayer(l.id);
            }
            if (e.altKey && e.key === 'ArrowUp') {
              e.preventDefault();
              moveBy(l.id, 1);
            }
            if (e.altKey && e.key === 'ArrowDown') {
              e.preventDefault();
              moveBy(l.id, -1);
            }
          }}
          aria-label={`${l.name}, ${l.kind} layer${l.visible ? '' : ', hidden'}${l.locked ? ', locked' : ''}`}
        >
          {l.kind === 'group' ? (
            <button
              className="vis"
              aria-label={l.collapsed ? 'Expand group' : 'Collapse group'}
              onClick={(e) => {
                e.stopPropagation();
                store.dispatch({ type: 'updateLayer', panelId, layerId: l.id, patch: { collapsed: !l.collapsed } });
              }}
            >
              {l.collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
            </button>
          ) : (
            <span className="clip-arrow">{l.clip ? '↳' : ''}</span>
          )}
          <button
            className="vis"
            aria-label={l.visible ? `Hide ${l.name}` : `Show ${l.name}`}
            onClick={(e) => {
              e.stopPropagation();
              store.dispatch({ type: 'updateLayer', panelId, layerId: l.id, patch: { visible: !l.visible } });
            }}
          >
            {l.visible ? <Eye size={13} /> : <EyeOff size={13} />}
          </button>
          <span className="lthumb checker">{ICON[l.kind]}</span>
          <span className="lname truncate" title={l.name}>
            {l.name}
            {l.opacity < 1 && <span className="faint"> · {Math.round(l.opacity * 100)}%</span>}
            {l.blend !== 'normal' && <span className="faint"> · {l.blend}</span>}
          </span>
          <span className="lflags">
            {l.mask && (
              <button
                className={`mask-chip${isSel && maskEdit ? ' active' : ''}`}
                title={l.mask.enabled ? 'Layer mask (click to paint on mask)' : 'Mask disabled'}
                aria-label={`Edit mask of ${l.name}`}
                style={{ opacity: l.mask.enabled ? 1 : 0.4 }}
                onClick={(e) => {
                  e.stopPropagation();
                  store.selectLayer(l.id);
                  store.set({ maskEdit: !(isSel && maskEdit) });
                }}
              >
                M
              </button>
            )}
            {l.alphaLock && <span title="Alpha locked">α</span>}
            {l.locked && <Lock size={11} aria-label="Locked" />}
          </span>
        </div>
        {l.kind === 'group' && !l.collapsed && (
          <ul className="layers" role="group">
            {[...l.children].reverse().map((c) => row(c, depth + 1))}
          </ul>
        )}
      </li>
    );
  };

  const a = active?.layer;
  async function makePaintCopy(stamp: boolean) {
    if (!panelId || (!stamp && !active) || rasterizing) return;
    setRasterizing(true);
    try {
      const tiles = await rasterizeLayer(project, store.assets, panelId, stamp ? null : active!.layer.id);
      const state = store.getState();
      if (state.panelId !== panelId || state.project !== project) {
        store.toast('The artwork changed while preparing the copy. Try again.', 'error');
        return;
      }
      const layer = { ...paintLayer(newId('ly'), stamp ? 'Visible artwork' : `${active!.layer.name} (raster)`), tiles };
      if (stamp) {
        const result = store.dispatch({ type: 'addLayer', panelId, layer, index: panel.layers.length });
        if (result.ok) store.selectLayer(layer.id);
      } else addAbove(layer);
    } catch (error) {
      store.toast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setRasterizing(false);
    }
  }
  const canDelete = a && !['character', 'lettering', 'prop', 'background'].includes(a.kind);
  return (
    <div className="layers-panel">
      <div className="layer-add">
        <button className="btn sm" onClick={onAddImages}><ImagePlus size={14} /> Add image layer…</button>
        <button className="btn sm" aria-label="New paint layer" onClick={() => addAbove(paintLayer(newId('ly'), `Paint ${Date.now() % 1000}`))}><Brush size={14} /> New paint layer</button>
      </div>
      {a && <LayerBlendControls key={a.id} store={store} panelId={panelId} layer={a} />}
      <ul className="layers" role="tree" aria-label="Layers (top first)" aria-multiselectable="true">
        {[...panel.layers].reverse().map((l) => row(l, 0))}
      </ul>
      <div className="layer-tools" role="toolbar" aria-label="Layer actions">
        <button className="btn icon sm ghost" title="New group" aria-label="New group" onClick={() => addAbove(groupLayer(newId('ly'), 'Group'))}>
          <FolderPlus size={14} />
        </button>
        <button
          className="btn icon sm ghost"
          title="Group selected layers"
          aria-label="Group selected layers"
          disabled={!selected.length}
          onClick={() => {
            const gid = newId('ly');
            if (store.dispatch({ type: 'groupLayers', panelId, layerIds: selected, groupId: gid }).ok) store.selectLayer(gid);
          }}
        >
          <Box size={14} />
        </button>
        <AdjustmentMenu onAdd={(l) => addAbove(l)} />
        <button
          className="btn icon sm ghost"
          title="Add / remove layer mask"
          aria-label="Add or remove layer mask"
          disabled={!a}
          onClick={() => a && store.dispatch({ type: 'updateLayer', panelId, layerId: a.id, patch: { mask: a.mask ? null : { tiles: {}, fill: 255, enabled: true } } })}
        >
          <SquareDashed size={14} />
        </button>
        <button className="btn icon sm ghost" title="Duplicate layer" aria-label="Duplicate layer" disabled={!a} onClick={() => a && store.dispatch({ type: 'duplicateLayer', panelId, layerId: a.id })}>
          <Copy size={14} />
        </button>
        <span className="tool-sep" aria-hidden="true" />
        <button className="btn icon sm ghost" title="Move layer up (Alt+↑)" aria-label="Move layer up" disabled={!a} onClick={() => a && moveBy(a.id, 1)}>
          <ArrowUp size={14} />
        </button>
        <button className="btn icon sm ghost" title="Move layer down (Alt+↓)" aria-label="Move layer down" disabled={!a} onClick={() => a && moveBy(a.id, -1)}>
          <ArrowDown size={14} />
        </button>
        <span className="spacer" />
        <button className="btn icon sm ghost danger" title="Delete layer" aria-label="Delete layer" disabled={!canDelete} onClick={() => a && store.dispatch({ type: 'removeLayer', panelId, layerId: a.id })}>
          <Trash2 size={14} />
        </button>
      </div>
      <div className="layer-convert">
        <button
          className="btn sm"
          title="Rasterize a copy of this layer into a new paint layer"
          disabled={!a || rasterizing}
          onClick={() => void makePaintCopy(false)}
        >
          Rasterize
        </button>
        <button className="btn sm" disabled={rasterizing} title="Copy all visible layers to a new top paint layer"
          onClick={() => void makePaintCopy(true)}>Stamp visible</button>
        {a?.kind === 'group' && (
          <button className="btn sm" onClick={() => store.dispatch({ type: 'ungroupLayer', panelId, layerId: a.id })}>
            Ungroup
          </button>
        )}
      </div>
    </div>
  );
}

function AdjustmentMenu({ onAdd }: { onAdd: (l: Layer) => void }) {
  const [open, setOpen] = useState(false);
  const make = (name: string, adjust: Extract<Layer, { kind: 'adjustment' }>['adjust']): Layer => ({ ...layerBase(newId('ly'), name), kind: 'adjustment', adjust });
  const items: [string, () => Layer][] = [
    ['Brightness / contrast', () => make('Brightness / contrast', { type: 'brightnessContrast', brightness: 0, contrast: 0 })],
    ['Levels', () => make('Levels', { type: 'levels', inBlack: 0, inWhite: 255, gamma: 1, outBlack: 0, outWhite: 255 })],
    ['Curves', () => make('Curves', { type: 'curves', points: [[0, 0], [64, 56], [192, 200], [255, 255]] })],
    ['Hue / saturation', () => make('Hue / saturation', { type: 'hueSaturation', hue: 0, saturation: 0, lightness: 0 })],
  ];
  return (
    <span className="menu">
      <button className="btn icon sm ghost" title="New adjustment layer" aria-label="New adjustment layer" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <SlidersHorizontal size={14} />
      </button>
      {open && (
        <div className="menu-pop left" role="menu" onMouseLeave={() => setOpen(false)}>
          {items.map(([label, f]) => (
            <button
              key={label}
              role="menuitem"
              onClick={() => {
                onAdd(f());
                setOpen(false);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
