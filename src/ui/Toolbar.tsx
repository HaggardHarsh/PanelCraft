import {
  ArrowLeftRight,
  Brush,
  Circle,
  Eraser,
  Hand,
  Lasso,
  MessageCircle,
  MousePointer2,
  Minus,
  PaintBucket,
  Pipette,
  Square,
  SquareDashed,
  CircleDashed,
  Wand2,
  ZoomIn,
  Grid3x3,
  Blend,
  Fingerprint,
  Waves,
} from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { useEditor, type EditorStore } from '../app/store';
import { BRUSH_PRESETS, TOOL_LIST, type ToolId } from '../draw/tools';
import { invertSelection, featherSelection, selectAll } from '../draw/selection';
import { rasterSize } from '../domain/types';
import { NumberField, Slider } from './common';

const ICONS: Record<ToolId, ReactNode> = {
  move: <MousePointer2 size={16} />,
  'marquee-rect': <SquareDashed size={16} />,
  'marquee-ellipse': <CircleDashed size={16} />,
  lasso: <Lasso size={16} />,
  wand: <Wand2 size={16} />,
  brush: <Brush size={16} />,
  warp: <Waves size={16} />,
  smudge: <Fingerprint size={16} />,
  eraser: <Eraser size={16} />,
  fill: <PaintBucket size={16} />,
  gradient: <Blend size={16} />,
  tone: <Grid3x3 size={16} />,
  eyedropper: <Pipette size={16} />,
  rect: <Square size={16} />,
  ellipse: <Circle size={16} />,
  line: <Minus size={16} />,
  balloon: <MessageCircle size={16} />,
  hand: <Hand size={16} />,
  zoom: <ZoomIn size={16} />,
};

const USER_PRESETS_KEY = 'panelcraft.brushPresets';

export function Toolbar({ store }: { store: EditorStore }) {
  const tool = useEditor(store, (s) => s.tool);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input,textarea,select,[contenteditable="true"],[role="dialog"]') || e.ctrlKey || e.metaKey || e.altKey) return;
      const key = (e.shiftKey ? 'shift+' : '') + e.key.toLowerCase();
      const hit = TOOL_LIST.find((x) => x.key === key);
      if (hit) {
        e.preventDefault();
        store.setTool({ tool: hit.id });
      } else if (e.key === 'x') {
        store.setTool({ color: tool.secondary, secondary: tool.color });
      } else if (e.key === '[' || e.key === ']') {
        const k = e.key === ']' ? 1.2 : 1 / 1.2;
        if (tool.tool === 'warp' || tool.tool === 'smudge') store.setTool({ retouchSize: Math.max(2, Math.min(200, Math.round(tool.retouchSize * k))) });
        else if (tool.tool === 'eraser') store.setTool({ eraserSize: Math.max(1, Math.min(400, Math.round(tool.eraserSize * k))) });
        else store.setTool({ brush: { ...tool.brush, size: Math.max(0.5, Math.min(400, +(tool.brush.size * k).toFixed(1))) }, presetId: null });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [store, tool]);
  let group = '';
  return (
    <nav className="toolbar" aria-label="Tools">
      {TOOL_LIST.map((t) => {
        const sep = group && group !== t.group;
        group = t.group;
        return (
          <span key={t.id} style={{ display: 'contents' }}>
            {sep && <hr />}
            <button aria-pressed={tool.tool === t.id} title={`${t.label} (${t.key.toUpperCase()})`} aria-label={t.label} onClick={() => store.setTool({ tool: t.id })}>
              {ICONS[t.id]}
            </button>
          </span>
        );
      })}
      <hr />
      <div className="swatches">
        <input className="primary" type="color" aria-label="Primary colour" value={tool.color} onChange={(e) => store.setTool({ color: e.target.value })} />
        <input className="secondary" type="color" aria-label="Secondary colour" value={tool.secondary} onChange={(e) => store.setTool({ secondary: e.target.value })} />
      </div>
      <button title="Swap colours (X)" aria-label="Swap colours" onClick={() => store.setTool({ color: tool.secondary, secondary: tool.color })}>
        <ArrowLeftRight size={14} />
      </button>
    </nav>
  );
}

function loadUserPresets() {
  try {
    return JSON.parse(localStorage.getItem(USER_PRESETS_KEY) ?? '[]') as typeof BRUSH_PRESETS;
  } catch {
    return [];
  }
}

export function OptionsBar({ store, onSelectionAction }: { store: EditorStore; onSelectionAction: (a: 'copy' | 'cut' | 'paste' | 'clear' | 'fill' | 'flipH' | 'flipV' | 'transform' | 'crop-character') => void }) {
  const tool = useEditor(store, (s) => s.tool);
  const panelId = useEditor(store, (s) => s.panelId);
  const sel = useEditor(store, (s) => s.pixelSelection);
  const zoom = useEditor(store, (s) => s.zoom);
  const project = useEditor(store, (s) => s.project);
  const t = tool.tool;
  const b = tool.brush;
  const setB = (patch: Partial<typeof b>) => store.setTool({ brush: { ...b, ...patch }, presetId: null });
  const presets = [...BRUSH_PRESETS, ...loadUserPresets()];
  const raster = panelId ? rasterSize(project, project.panels[panelId]) : null;
  const meta = TOOL_LIST.find((x) => x.id === t);
  return (
    <div className="optionsbar" role="toolbar" aria-label="Tool options">
      {meta && (
        <span className="tool-name" title={`${meta.label} (${meta.key.toUpperCase()})`}>
          {ICONS[t]} {meta.label}
        </span>
      )}
      {(t === 'warp' || t === 'smudge') && <>
        <label>Size <NumberField compact label="Retouch diameter" min={2} max={200} value={tool.retouchSize}
          onCommit={retouchSize => store.setTool({ retouchSize })} /> px</label>
        <label>Strength <NumberField compact label="Retouch strength" min={1} max={100} value={Math.round(tool.retouchStrength * 100)}
          onCommit={percent => store.setTool({ retouchStrength: percent / 100 })} /> %</label>
        <span className="faint">{t === 'warp' ? 'Drag to push pixels on a paint layer.' : 'Drag across a color edge to blend it on the paint layer.'}</span>
      </>}
      {(t === 'brush' || t === 'eraser') && (
        <>
          {t === 'brush' && (
            <label>
              Preset
              <select
                value={tool.presetId ?? ''}
                onChange={(e) => {
                  const p = presets.find((x) => x.id === e.target.value);
                  if (p) store.setTool({ brush: { ...p }, presetId: p.id });
                }}
              >
                {tool.presetId === null && <option value="">Custom</option>}
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Size
            <input type="range" min={0.5} max={200} step={0.5} value={t === 'eraser' ? tool.eraserSize : b.size} onChange={(e) => (t === 'eraser' ? store.setTool({ eraserSize: Number(e.target.value) }) : setB({ size: Number(e.target.value) }))} aria-label="Brush size" />
            <span>{t === 'eraser' ? tool.eraserSize : b.size}</span>
          </label>
          {t === 'brush' && (
            <>
              <label>
                Opacity
                <input type="range" min={0.02} max={1} step={0.01} value={b.opacity} onChange={(e) => setB({ opacity: Number(e.target.value) })} aria-label="Brush opacity" />
              </label>
              <details className="brush-settings"><summary>Brush settings</summary><div>
              <label>
                Flow
                <input type="range" min={0.02} max={1} step={0.01} value={b.flow} onChange={(e) => setB({ flow: Number(e.target.value) })} aria-label="Brush flow" />
              </label>
              <label>
                Hardness
                <input type="range" min={0} max={1} step={0.01} value={b.hardness} onChange={(e) => setB({ hardness: Number(e.target.value) })} aria-label="Brush hardness" />
              </label>
              <label>
                Spacing
                <input type="range" min={0.02} max={1} step={0.01} value={b.spacing} onChange={(e) => setB({ spacing: Number(e.target.value) })} aria-label="Brush spacing" />
              </label>
              <label>
                Smoothing
                <input type="range" min={0} max={1} step={0.01} value={b.smoothing} onChange={(e) => setB({ smoothing: Number(e.target.value) })} aria-label="Stroke smoothing" />
              </label>
              <label title="Pressure curve exponent: below 1 is softer, above 1 needs more pressure">
                Pressure
                <input type="range" min={0.3} max={3} step={0.05} value={b.pressureCurve} onChange={(e) => setB({ pressureCurve: Number(e.target.value) })} aria-label="Pressure curve" />
              </label>
              <label>
                <input type="checkbox" checked={b.pressureSize} onChange={(e) => setB({ pressureSize: e.target.checked })} /> size
              </label>
              <label>
                <input type="checkbox" checked={b.pressureOpacity} onChange={(e) => setB({ pressureOpacity: e.target.checked })} /> opacity
              </label>
              <button
                className="btn sm"
                onClick={() => {
                  const name = prompt('Preset name', 'My brush');
                  if (!name) return;
                  const list = loadUserPresets();
                  const id = `user-${Date.now()}`;
                  list.push({ ...b, id, name });
                  localStorage.setItem(USER_PRESETS_KEY, JSON.stringify(list));
                  store.setTool({ presetId: id });
                }}
              >
                Save preset
              </button></div></details>
            </>
          )}
        </>
      )}
      {(t === 'fill' || t === 'wand') && (
        <>
          <label>
            Tolerance
            <input type="range" min={0} max={128} value={t === 'fill' ? tool.fillTolerance : tool.wandTolerance} onChange={(e) => store.setTool(t === 'fill' ? { fillTolerance: Number(e.target.value) } : { wandTolerance: Number(e.target.value) })} aria-label="Tolerance" />
            <span>{t === 'fill' ? tool.fillTolerance : tool.wandTolerance}</span>
          </label>
          <label>
            <input type="checkbox" checked={t === 'fill' ? tool.fillSampleAll : tool.wandSampleAll} onChange={(e) => store.setTool(t === 'fill' ? { fillSampleAll: e.target.checked } : { wandSampleAll: e.target.checked })} /> Sample all visible layers
          </label>
          {t === 'wand' && (
            <label>
              <input type="checkbox" checked={tool.wandContiguous} onChange={(e) => store.setTool({ wandContiguous: e.target.checked })} /> Contiguous
            </label>
          )}
        </>
      )}
      {t === 'gradient' && (
        <label>
          Type
          <select value={tool.gradientKind} onChange={(e) => store.setTool({ gradientKind: e.target.value as 'linear' | 'radial' })}>
            <option value="linear">Linear</option>
            <option value="radial">Radial</option>
          </select>
          <span className="faint">primary → secondary</span>
        </label>
      )}
      {t === 'tone' && (
        <>
          <label>
            Dot spacing
            <input type="range" min={3} max={30} value={tool.toneSpacing} onChange={(e) => store.setTool({ toneSpacing: Number(e.target.value) })} aria-label="Screentone spacing" />
            <span>{tool.toneSpacing}</span>
          </label>
          <label>
            Angle
            <input type="range" min={0} max={90} value={tool.toneAngle} onChange={(e) => store.setTool({ toneAngle: Number(e.target.value) })} aria-label="Screentone angle" />
            <span>{tool.toneAngle}°</span>
          </label>
          <span className="faint">Fills the selection (or the layer) with halftone dots.</span>
        </>
      )}
      {(t === 'rect' || t === 'ellipse' || t === 'line') && (
        <>
          <label>
            <input type="checkbox" checked={tool.shapeStroke} onChange={(e) => store.setTool({ shapeStroke: e.target.checked })} /> Stroke (primary)
          </label>
          {t !== 'line' && (
            <label>
              <input type="checkbox" checked={tool.shapeFill} onChange={(e) => store.setTool({ shapeFill: e.target.checked })} /> Fill (secondary)
            </label>
          )}
          <label>
            Width
            <input type="number" min={0} max={200} value={tool.strokeWidth} onChange={(e) => store.setTool({ strokeWidth: Number(e.target.value) || 0 })} aria-label="Stroke width" />
          </label>
        </>
      )}
      {(['marquee-rect', 'marquee-ellipse', 'lasso', 'wand'] as ToolId[]).includes(t) && (
        <div className="seg" role="group" aria-label="Selection mode">
          {(['replace', 'add', 'subtract', 'intersect'] as const).map((m) => (
            <button key={m} aria-pressed={tool.selectionMode === m} onClick={() => store.setTool({ selectionMode: m })}>
              {m}
            </button>
          ))}
        </div>
      )}
      {t === 'balloon' && (
        <>
          <span className="muted">Click to add</span>
          <div className="seg" role="group" aria-label="Text to add">
            {(['caption', 'speech', 'sfx'] as const).map((k) => (
              <button key={k} aria-pressed={(tool.letterKind ?? 'caption') === k} onClick={() => store.setTool({ letterKind: k })}>
                {k === 'caption' ? 'Caption' : k === 'speech' ? 'Speech' : 'SFX'}
              </button>
            ))}
          </div>
          <span className="faint" title="Double-click any balloon to type in it. Drag from a balloon to aim its tail.">Double-click to type · drag from a balloon to aim its tail</span>
        </>
      )}
      {t === 'move' && <><span className="faint desktop-tool-hint" title="Drag to move. Drag a selection corner to resize. Shift-click to multi-select. Arrow keys nudge.">Drag to move · corners resize · Shift-click multi-selects · arrows nudge</span><span className="touch-tool-hint">Tap to select. Drag to move or drag a selection corner to resize.</span></>}
      <span className="spacer" />
      {panelId && raster && (
        <div className="bar-group view-options" role="group" aria-label="Selection and view">
          {sel?.bounds && (
            <>
              <span className="chip accent">
                Selection {sel.bounds.w}×{sel.bounds.h}
              </span>
              <button className="btn sm" onClick={() => store.set({ pixelSelection: invertSelection(sel) })}>
                Invert
              </button>
              <button
                className="btn sm"
                onClick={() => {
                  const r = Number(prompt('Feather radius (pixels)', '6'));
                  if (r > 0) store.set({ pixelSelection: featherSelection(sel, r) });
                }}
              >
                Feather
              </button>
              <button className="btn sm" onClick={() => onSelectionAction('fill')}>
                Fill
              </button>
              <button className="btn sm" onClick={() => onSelectionAction('clear')}>
                Clear
              </button>
              <button className="btn sm" onClick={() => onSelectionAction('transform')}>
                Transform…
              </button>
              <button className="btn sm" onClick={() => onSelectionAction('crop-character')}>
                Make character
              </button>
              <button className="btn sm ghost" onClick={() => store.set({ pixelSelection: null })}>
                Deselect
              </button>
            </>
          )}
          {!sel?.bounds && (
            <button className="btn sm ghost" onClick={() => store.set({ pixelSelection: selectAll(panelId, raster.w, raster.h) })}>
              Select all
            </button>
          )}
          <label>
            <input type="checkbox" checked={tool.showGuides} onChange={(e) => store.setTool({ showGuides: e.target.checked })} /> Guides
          </label>
          <select aria-label="Zoom" value={zoom === 'fit' ? 'fit' : String(zoom)} onChange={(e) => store.set({ zoom: e.target.value === 'fit' ? 'fit' : Number(e.target.value) })} style={{ width: 84 }}>
            <option value="fit">Fit</option>
            {[0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 8].map((z) => (
              <option key={z} value={z}>
                {Math.round(z * 100)}%
              </option>
            ))}
            {zoom !== 'fit' && ![0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 8].includes(zoom) && <option value={zoom}>{Math.round(zoom * 100)}%</option>}
          </select>
        </div>
      )}
    </div>
  );
}

export { Slider };
