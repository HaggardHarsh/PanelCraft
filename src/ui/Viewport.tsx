import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from 'react';
import { produce } from 'immer';
import { useEditor, type EditorStore } from '../app/store';
import { findLayerByInstance, newId } from '../domain/commands';
import { artInsertIndex, findLayer, findLayerDraft, paintLayer } from '../domain/layers';
import { resolvePanel } from '../domain/resolve';
import { layerBase, rasterSize, POSITION_MAX, POSITION_MIN, SCALE_MAX, SCALE_MIN, SCENE_HEIGHT, type Panel, type ID, type Layer, type Point, type Rect } from '../domain/types';
import { BrushStroke } from '../draw/brush';
import { fillRegion, gradient, sampleLayer, sampleVisible, screentone, surfaceFor } from '../draw/ops';
import { selectionCanvas, selectionOutline, selectPolygon, selectRect, selectWand } from '../draw/selection';
import { PAINT_TOOLS, SELECTION_TOOLS, SHAPE_TOOLS } from '../draw/tools';
import { buildRenderPlan, invert, applyMatrix, type HitBox, type RenderPlan } from '../render/plan';
import { metrics, type RenderService } from '../render/service';

import { startRetouchStroke } from './retouchStroke';
import { addLettering, editLettering } from './Lettering';
import { BUILTIN_STYLES, DEFAULT_STYLE_FOR } from '../domain/defaults';

interface Props {
  store: EditorStore;
  renderer: RenderService;
  embedded?: boolean;
  onStatus?: (s: string) => void;
}

const corners = [
  { name: 'top-left', x: 0, y: 0 }, { name: 'top-right', x: 1, y: 0 },
  { name: 'bottom-left', x: 0, y: 1 }, { name: 'bottom-right', x: 1, y: 1 },
] as const;
type Corner = (typeof corners)[number];

type PlacementGesture = {
  kind: 'placement';
  pointerId: number;
  panel: Panel;
  target: 'character' | 'background' | 'image';
  id: ID;
  layerId: ID;
  origin: Point & { scale: number };
  start: Point;
  cur: Point;
  unitScale: number;
  constrain: boolean;
  resize?: { diagonal: Point; anchor: Point };
};

function placementAt(g: PlacementGesture, pointer: Point, constrain = g.constrain) {
  const { origin } = g;
  let dx = pointer.x - g.start.x;
  let dy = pointer.y - g.start.y;
  let scale = origin.scale;
  if (g.resize) {
    const { diagonal, anchor } = g.resize;
    const factor = 1 + (dx * diagonal.x + dy * diagonal.y) / (diagonal.x ** 2 + diagonal.y ** 2);
    const min = g.target === 'character' ? SCALE_MIN : 0.01;
    const max = g.target === 'character' ? SCALE_MAX : 20;
    scale = Math.max(min, Math.min(max, origin.scale * factor));
    dx = (origin.x - anchor.x) * (scale / origin.scale - 1);
    dy = (origin.y - anchor.y) * (scale / origin.scale - 1);
  } else {
    if (constrain) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
    dx /= g.unitScale;
    dy /= g.unitScale;
  }
  const limit = (v: number) => g.target === 'background' ? v : Math.max(POSITION_MIN, Math.min(POSITION_MAX, v));
  return { scale, x: limit(origin.x + dx), y: limit(origin.y + dy) };
}

type Gesture =
  | PlacementGesture
  | { kind: 'pan'; sx: number; sy: number; ox: number; oy: number }
  | { kind: 'stroke'; stroke: BrushStroke; layerId: ID; target: 'pixels' | 'mask'; erase: boolean; surfacePromise: ReturnType<typeof surfaceFor>; last: Point; liveStarted?: boolean }
  | { kind: 'move'; hit: HitBox; start: Point; cur: Point }
  | { kind: 'tail'; bubbleId: ID; cur: Point }
  | { kind: 'marquee'; start: Point; cur: Point; ellipse: boolean }
  | { kind: 'shape'; start: Point; cur: Point }
  | { kind: 'gradient'; start: Point; cur: Point };

const PAPER = '#ffffff';

export function Viewport({ store, renderer, onStatus, embedded = false }: Props) {
  const project = useEditor(store, (s) => s.project);
  const panelId = useEditor(store, (s) => s.panelId);
  const selection = useEditor(store, (s) => s.selection);
  const tool = useEditor(store, (s) => s.tool);
  const zoomSetting = useEditor(store, (s) => s.zoom);
  const pixelSel = useEditor(store, (s) => s.pixelSelection);
  const maskEdit = useEditor(store, (s) => s.maskEdit);
  const workspace = useEditor(store, (s) => s.workspace);
  const letterEdit = useEditor(store, (s) => s.letterEdit);
  const hostRef = useRef<HTMLDivElement>(null);
  const baseRef = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef<HTMLCanvasElement>(null);
  const [hostSize, setHostSize] = useState({ w: 800, h: 600 });
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const [lasso, setLasso] = useState<Point[] | null>(null);
  const [hover, setHover] = useState<Point | null>(null);
  const [busy, setBusy] = useState(false);
  const retouch = useRef<ReturnType<typeof startRetouchStroke> | null>(null);
  useEffect(() => () => {
    retouch.current?.cancel();
    retouch.current = null;
  }, [panelId, tool.tool, workspace, selection, maskEdit]);
  const panel = panelId ? project.panels[panelId] : null;
  const placement = gesture?.kind === 'placement' && gesture.panel === panel && tool.tool === 'move' &&
    workspace === 'draw' && selection?.kind === 'layer' && selection.layerId === gesture.layerId && !selection.also.length ? gesture : null;
  const plan = useMemo<RenderPlan | null>(() => {
    if (!panel) return null;
    if (!placement) return buildRenderPlan(project, panel.id, metrics());
    const patch = placementAt(placement, placement.cur);
    const preview = produce(panel, (draft) => {
      const item = placement.target === 'character' ? draft.characters.find((c) => c.id === placement.id)
        : findLayerDraft(draft.layers, placement.layerId)?.layer;
      if (item) Object.assign(item, patch);
    });
    return buildRenderPlan({ ...project, panels: { ...project.panels, [panel.id]: preview } }, panel.id, metrics());
  }, [project, panel, placement]);
  const raster = panel ? rasterSize(project, panel) : { w: 1600, h: 1200 };
  const density = project.canvas.density;

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setHostSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fitZoom = plan ? Math.min((hostSize.w - 48) / plan.width, (hostSize.h - 48) / plan.height) : 1;
  const zoom = embedded && plan ? Math.max(0.001,hostSize.w / plan.width) : zoomSetting === 'fit' ? Math.max(0.05, fitZoom) : zoomSetting;
  useEffect(() => {
    if (zoomSetting === 'fit') setOffset({ x: 0, y: 0 });
  }, [zoomSetting, panelId]);

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const pxScale = Math.min(zoom * dpr, density * 2);
  const cssW = plan ? plan.width * zoom : 0;
  const cssH = plan ? plan.height * zoom : 0;

  // Composite the panel in the worker. Same plan as reader and export.
  const renderSeq = useRef(0);
  useEffect(() => {
    if (!plan) return;
    const seq = ++renderSeq.current;
    const t0 = performance.now();
    renderer
      .render(plan, { scale: pxScale, paper: PAPER, border: true, hide: hideDuringStroke(gesture) }, `view:${plan.panelId}`)
      .then((bmp) => {
        if (seq !== renderSeq.current) return bmp.close();
        const c = baseRef.current;
        if (!c) return bmp.close();
        c.width = bmp.width;
        c.height = bmp.height;
        c.getContext('2d')!.drawImage(bmp, 0, 0);
        bmp.close();
        onStatus?.(`${Math.round(performance.now() - t0)} ms`);
      })
      .catch((e) => store.toast(`Rendering failed: ${e instanceof Error ? e.message : e}`, 'error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, pxScale, renderer]);

  const toPanel = useCallback(
    (e: { clientX: number; clientY: number }): Point => {
      const r = baseRef.current!.getBoundingClientRect();
      return { x: ((e.clientX - r.left) / r.width) * (plan?.width ?? 800), y: ((e.clientY - r.top) / r.height) * (plan?.height ?? 600) };
    },
    [plan],
  );

  const activeLayer: Layer | null = useMemo(() => {
    if (!panel || selection?.kind !== 'layer') return null;
    return findLayer(panel.layers, selection.layerId)?.layer ?? null;
  }, [panel, selection]);

  /** Ensure there is a paint layer to paint on; creates one above the active layer if needed. */
  const paintTarget = (): { layerId: ID; target: 'pixels' | 'mask' } | null => {
    if (!panel || !panelId) return null;
    if (activeLayer && maskEdit) return { layerId: activeLayer.id, target: 'mask' };
    if (activeLayer?.kind === 'paint') {
      if (activeLayer.locked) {
        store.toast('That layer is locked.', 'error');
        return null;
      }
      return { layerId: activeLayer.id, target: 'pixels' };
    }
    const id = newId('ly');
    const loc = activeLayer ? findLayer(panel.layers, activeLayer.id) : null;
    const r = store.dispatch({
      type: 'addLayer',
      panelId,
      layer: paintLayer(id, `Paint ${countKind(panel.layers, 'paint') + 1}`),
      parentId: loc?.parentId ?? null,
      index: loc ? loc.index + 1 : artInsertIndex(panel.layers),
    });
    if (!r.ok) return null;
    store.selectLayer(id);
    return { layerId: id, target: 'pixels' };
  };

  const commitSurface = async (layerId: ID, target: 'pixels' | 'mask', work: (s: Awaited<ReturnType<typeof surfaceFor>>) => void | Promise<void>, label?: string) => {
    if (!panelId) return;
    setBusy(true);
    try {
      const s = await surfaceFor(store.project, store.assets, panelId, layerId, target);
      await work(s);
      const patch = await s.surface.commit(store.assets, s.previous, target === 'mask', s.fill);
      if (Object.keys(patch).length) store.dispatch({ type: 'patchTiles', panelId, layerId, target, tiles: patch });
      else if (label) store.toast(`${label}: nothing changed.`);
    } catch (e) {
      store.toast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const selCanvas = useMemo(() => (pixelSel ? selectionCanvas(pixelSel) : null), [pixelSel]);
  const rasterPoint = (p: Point) => ({ x: p.x * density, y: p.y * density });

  const startPlacement = (e: RPE, hit: HitBox, corner?: Corner) => {
    if (!plan || !panel || busy || gesture || !e.isPrimary || e.button !== 0 || e.altKey) return;
    const layer = findLayer(panel.layers, hit.layerId)?.layer;
    if (!layer || (layer.kind !== 'background' && layer.kind !== 'image' && layer.kind !== 'character')) return;
    const item = layer.kind === 'character' ? panel.characters.find((c) => c.id === hit.id) : layer;
    if (!item) return;
    const origin = { x: item.x ?? 0, y: item.y ?? 0, scale: item.scale ?? 1 };
    const sceneSpace = layer.kind === 'character' || (layer.kind === 'image' && layer.space === 'scene');
    const start = toPanel(e);
    let resize: PlacementGesture['resize'];
    if (corner) {
      const { x, y, w, h } = hit.rect;
      const fixed = { x: x + (1 - corner.x) * w, y: y + (1 - corner.y) * h };
      let anchor = fixed;
      if (sceneSpace) anchor = applyMatrix(invert(cameraM(plan)), fixed);
      if (layer.kind === 'background') anchor = { x: fixed.x - plan.width / 2, y: fixed.y - plan.height / 2 };
      resize = { anchor, diagonal: { x: (corner.x * 2 - 1) * w, y: (corner.y * 2 - 1) * h } };
    }
    e.stopPropagation();
    e.preventDefault();
    hostRef.current!.focus({ preventScroll: true });
    hostRef.current!.setPointerCapture(e.pointerId);
    setGesture({ kind: 'placement', pointerId: e.pointerId, panel, target: layer.kind, id: hit.id, layerId: layer.id,
      start, cur: start, origin, unitScale: sceneSpace ? plan.camera.s : 1, constrain: e.shiftKey, resize });
  };

  const onPointerDown = async (e: RPE<HTMLDivElement>) => {
    if (!plan || !panelId || !panel) return;
    if (busy || retouch.current || gesture?.kind === 'placement') return;
    const p = toPanel(e);
    const t = tool.tool;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (e.button === 1 || t === 'hand' || e.altKey && e.button === 0 && t !== 'eyedropper' && !PAINT_TOOLS.includes(t)) {
      setGesture({ kind: 'pan', sx: e.clientX, sy: e.clientY, ox: offset.x, oy: offset.y });
      return;
    }
    if (e.button !== 0) return;
    if (t === 'zoom') {
      store.set({ zoom: Math.min(16, Math.max(0.1, zoom * (e.altKey ? 0.5 : 2))) });
      return;
    }
    if (t === 'eyedropper' || (e.altKey && PAINT_TOOLS.includes(t))) {
      const { data, w } = await sampleVisible(store.project, store.assets, panelId);
      const rp = rasterPoint(p);
      const i = (Math.floor(rp.y) * w + Math.floor(rp.x)) * 4;
      const hex = '#' + [data[i], data[i + 1], data[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('');
      store.setTool({ color: hex });
      return;
    }
    if (t === 'warp' || t === 'smudge') {
      if (!e.isPrimary || !liveRef.current) return;
      if (activeLayer?.kind !== 'paint' || maskEdit) return store.toast('Select a paint layer. For imported artwork, choose Rasterize in Layers, then hide the original.', 'error');
      if (!canTransform(panel.layers, activeLayer.id)) return store.toast('Show and unlock the layer and its group before retouching.', 'error');
      retouch.current = startRetouchStroke({ store, renderer, plan, layer: activeLayer, pointerId: e.pointerId,
        preview: liveRef.current, scale: pxScale, start: rasterPoint(p),
        settings: { tool: t, radius: tool.retouchSize * density / 2, strength: tool.retouchStrength, alphaLock: activeLayer.alphaLock, selection: pixelSel } });
      return;
    }
    if (t === 'brush' || t === 'eraser') {
      const target = paintTarget();
      if (!target) return;
      const settings = t === 'eraser' ? { ...tool.brush, kind: 'ink' as const, hardness: 0.9, opacity: 1, flow: 1, pressureOpacity: false } : tool.brush;
      const stroke = new BrushStroke(raster.w, raster.h, settings, density, t === 'eraser' ? tool.eraserSize : undefined);
      const pressure = e.pointerType === 'pen' ? e.pressure || 0.5 : 0.65;
      stroke.add({ ...rasterPoint(p), pressure });
      const g: Gesture = { kind: 'stroke', stroke, layerId: target.layerId, target: target.target, erase: t === 'eraser', surfacePromise: surfaceFor(store.project, store.assets, panelId, target.layerId, target.target), last: p };
      setGesture(g);
      drawLive(g);
      return;
    }
    if (t === 'fill' || t === 'tone') {
      const target = paintTarget();
      if (!target) return;
      const rp = rasterPoint(p);
      await commitSurface(target.layerId, target.target, async (s) => {
        if (t === 'tone') screentone(s.surface, target.target === 'mask' ? '#000' : tool.color, Math.max(4, tool.toneSpacing * density), tool.toneAngle, 0.35, pixelSel);
        else {
          const src = tool.fillSampleAll ? (await sampleVisible(store.project, store.assets, panelId)).data : s.surface.ctx.getImageData(0, 0, s.surface.width, s.surface.height).data;
          fillRegion(s.surface, src, rp, target.target === 'mask' ? '#000' : tool.color, tool.fillTolerance, pixelSel);
        }
      }, t === 'tone' ? 'Screentone' : 'Fill');
      return;
    }
    if (t === 'gradient') {
      setGesture({ kind: 'gradient', start: p, cur: p });
      return;
    }
    if (t === 'marquee-rect' || t === 'marquee-ellipse') {
      setGesture({ kind: 'marquee', start: p, cur: p, ellipse: t === 'marquee-ellipse' });
      return;
    }
    if (t === 'lasso') {
      const pts = lasso ?? [];
      const first = pts[0];
      if (pts.length > 2 && first && Math.hypot(first.x - p.x, first.y - p.y) < 10 / zoom) finishLasso(pts);
      else setLasso([...pts, p]);
      return;
    }
    if (t === 'wand') {
      const mode = e.shiftKey ? 'add' : e.altKey ? 'subtract' : tool.selectionMode;
      const src = tool.wandSampleAll || activeLayer?.kind !== 'paint' ? await sampleVisible(store.project, store.assets, panelId) : await sampleLayer(store.project, store.assets, panelId, activeLayer.id);
      store.set({ pixelSelection: selectWand(store.getState().pixelSelection, panelId, src.data, src.w, src.h, rasterPoint(p), tool.wandTolerance, tool.wandContiguous, mode) });
      return;
    }
    if (SHAPE_TOOLS.includes(t)) {
      setGesture({ kind: 'shape', start: p, cur: p });
      return;
    }
    if (t === 'balloon') {
      const hit = topHit(plan, p, 'bubble');
      if (hit) {
        store.selectLayer(hit.layerId);
        setGesture({ kind: 'tail', bubbleId: hit.id, cur: p });
      } else {
        // Add after this click finishes, so the canvas taking focus on mousedown can't close the new text box.
        const kind = tool.letterKind ?? 'caption';
        setTimeout(() => void addLettering(store, panelId, kind, p), 0);
      }
      return;
    }
    // Move tool
    const hit = topHit(plan, p);
    if (!hit) {
      store.select({ kind: 'panel' });
      return;
    }
    store.selectLayer(hit.layerId, e.shiftKey);
    if (!canTransform(panel.layers, hit.layerId)) return;
    if (workspace === 'draw' && (hit.kind === 'background' || hit.kind === 'image') && !e.shiftKey) {
      startPlacement(e, hit);
      return;
    }
    setGesture({ kind: 'move', hit, start: p, cur: p });
  };

  const finishLasso = (pts: Point[]) => {
    if (!panelId) return;
    store.set({ pixelSelection: selectPolygon(store.getState().pixelSelection, panelId, raster.w, raster.h, pts.map(rasterPoint), tool.selectionMode) });
    setLasso(null);
  };

  const onPointerMove = (e: RPE<HTMLDivElement>) => {
    if (!plan) return;
    const p = toPanel(e);
    setHover(p);
    if (retouch.current) {
      if (retouch.current.pointerId === e.pointerId) retouch.current.move(rasterPoint(p));
      return;
    }
    const g = gesture;
    if (!g || (g.kind === 'placement' && e.pointerId !== g.pointerId)) return;
    if (g.kind === 'pan') setOffset({ x: g.ox + e.clientX - g.sx, y: g.oy + e.clientY - g.sy });
    else if (g.kind === 'stroke') {
      const events = 'getCoalescedEvents' in e.nativeEvent ? e.nativeEvent.getCoalescedEvents() : [e.nativeEvent];
      for (const ev of events.length ? events : [e.nativeEvent]) {
        const q = toPanel(ev);
        g.stroke.add({ ...rasterPoint(q), pressure: ev.pointerType === 'pen' ? ev.pressure || 0.5 : 0.65 });
      }
      g.last = p;
      drawLive(g);
    } else if (g.kind === 'placement') setGesture({ ...g, cur: p, constrain: e.shiftKey });
    else setGesture({ ...g, cur: p } as Gesture);
  };

  /** Incremental live preview: only the region the stroke touched since the last frame is redrawn. */
  const drawLive = (g: Gesture) => {
    const c = liveRef.current;
    if (!c || !plan || g.kind !== 'stroke') return;
    const ctx = c.getContext('2d')!;
    if (c.width !== raster.w || c.height !== raster.h) {
      c.width = raster.w;
      c.height = raster.h;
    } else if (!g.liveStarted) ctx.clearRect(0, 0, c.width, c.height);
    g.liveStarted = true;
    const d = g.stroke.takeDirty();
    if (!d) return;
    const x = Math.max(0, d.x);
    const y = Math.max(0, d.y);
    const w = Math.min(c.width, d.x + d.w) - x;
    const h = Math.min(c.height, d.y + d.h) - y;
    if (w <= 0 || h <= 0) return;
    ctx.save();
    ctx.clearRect(x, y, w, h);
    ctx.globalAlpha = g.erase ? 0.85 : g.stroke.settings.opacity;
    ctx.drawImage(g.stroke.buffer, x, y, w, h, x, y, w, h);
    ctx.globalAlpha = 1;
    if (selCanvas && !g.erase) {
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(selCanvas, x, y, w, h, x, y, w, h);
    }
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = g.erase ? '#ffffff' : g.target === 'mask' ? 'rgba(220,40,60,0.6)' : tool.color;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  };

  const onPointerUp = async (e: RPE<HTMLDivElement>) => {
    const stroke = retouch.current;
    if (stroke) {
      if (stroke.pointerId !== e.pointerId || stroke.ending) return;
      await stroke.finish(rasterPoint(toPanel(e)));
      if (retouch.current === stroke) retouch.current = null;
      return;
    }
    const g = gesture;
    if (g?.kind === 'placement' && e.pointerId !== g.pointerId) return;
    setGesture(null);
    if (!g || !panelId || !panel || !plan) return;
    const p = toPanel(e);
    if (g.kind === 'stroke') {
      g.stroke.finish({ ...rasterPoint(p), pressure: e.pointerType === 'pen' ? e.pressure || 0.5 : 0.65 });
      setBusy(true);
      try {
        const s = await g.surfacePromise;
        const layer = findLayer(store.project.panels[panelId].layers, g.layerId)?.layer;
        if (g.target === 'mask') g.stroke.applyTo(s.surface.ctx, g.erase ? '#fff' : '#000', { selection: selCanvas });
        else g.stroke.applyTo(s.surface.ctx, tool.color, { erase: g.erase, alphaLock: layer?.alphaLock, selection: selCanvas });
        const r = g.stroke.rect;
        if (r) s.surface.markRect(r);
        const patch = await s.surface.commit(store.assets, s.previous, g.target === 'mask', s.fill);
        if (Object.keys(patch).length) store.dispatch({ type: 'patchTiles', panelId, layerId: g.layerId, target: g.target, tiles: patch });
      } catch (err) {
        store.toast(err instanceof Error ? err.message : String(err), 'error');
      } finally {
        setBusy(false);
        liveRef.current?.getContext('2d')?.clearRect(0, 0, liveRef.current.width, liveRef.current.height);
      }
      return;
    }
    if (g.kind === 'placement') {
      if (!placement) return;
      const patch = placementAt(g, p, e.shiftKey);
      if (patch.scale === g.origin.scale && patch.x === g.origin.x && patch.y === g.origin.y) return;
      if (g.target === 'character') store.dispatch({ type: 'setInstance', panelId, instanceId: g.id, patch });
      else store.dispatch({ type: 'updateLayer', panelId, layerId: g.layerId, patch });
      return;
    }
    if (g.kind === 'move') {
      const dx = g.cur.x - g.start.x;
      const dy = g.cur.y - g.start.y;
      if (Math.abs(dx) + Math.abs(dy) < 0.5) return;
      commitMove(g.hit, dx, dy, e.shiftKey);
      return;
    }
    if (g.kind === 'tail') {
      store.dispatch({ type: 'setBubble', panelId, bubbleId: g.bubbleId, patch: { tail: { x: Math.round(g.cur.x), y: Math.round(g.cur.y) } } });
      return;
    }
    if (g.kind === 'marquee') {
      const r = normRect(g.start, g.cur);
      if (r.w < 1 || r.h < 1) {
        store.set({ pixelSelection: null });
        return;
      }
      const mode = e.shiftKey ? 'add' : e.altKey ? 'subtract' : tool.selectionMode;
      store.set({ pixelSelection: selectRect(store.getState().pixelSelection, panelId, raster.w, raster.h, { x: r.x * density, y: r.y * density, w: r.w * density, h: r.h * density }, mode, g.ellipse) });
      return;
    }
    if (g.kind === 'gradient') {
      const target = paintTarget();
      if (!target) return;
      await commitSurface(target.layerId, target.target, (s) =>
        gradient(s.surface, rasterPoint(g.start), rasterPoint(g.cur), target.target === 'mask' ? '#000' : tool.color, target.target === 'mask' ? '#fff' : tool.secondary, tool.gradientKind, pixelSel),
      );
      return;
    }
    if (g.kind === 'shape') {
      const t = tool.tool;
      const a = g.start;
      const b = g.cur;
      if (Math.hypot(b.x - a.x, b.y - a.y) < 2) return;
      const id = newId('ly');
      const loc = activeLayer ? findLayer(panel.layers, activeLayer.id) : null;
      store.dispatch({
        type: 'addLayer',
        panelId,
        parentId: loc?.parentId ?? null,
        index: loc ? loc.index + 1 : undefined,
        layer: {
          ...layerBase(id, t === 'line' ? 'Line' : t === 'ellipse' ? 'Ellipse' : 'Rectangle'),
          kind: 'shape',
          shape: {
            type: t === 'line' ? 'line' : t === 'ellipse' ? 'ellipse' : 'rect',
            points: [
              { x: Math.round(a.x), y: Math.round(a.y) },
              { x: Math.round(b.x), y: Math.round(b.y) },
            ],
            fill: tool.shapeFill && t !== 'line' ? tool.secondary : null,
            stroke: tool.shapeStroke || t === 'line' ? tool.color : null,
            strokeWidth: tool.strokeWidth,
            radius: 0,
          },
        },
      });
      store.selectLayer(id);
    }
  };

  const commitMove = (hit: HitBox, dx: number, dy: number, constrain: boolean) => {
    if (!panelId || !panel || !plan) return;
    if (constrain) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
    const s = plan.camera.s;
    if (hit.kind === 'character') {
      const inst = panel.characters.find((c) => c.id === hit.id)!;
      store.dispatch({ type: 'setInstance', panelId, instanceId: inst.id, patch: { x: Math.round(inst.x + dx / s), y: Math.round(inst.y + dy / s) } });
    } else if (hit.kind === 'bubble') {
      const lb = plan.bubbles.find((b) => b.bubbleId === hit.id)!;
      const b = panel.bubbles.find((x) => x.id === hit.id)!;
      store.dispatch({ type: 'setBubble', panelId, bubbleId: hit.id, patch: { x: Math.round(lb.x + dx), y: Math.round(lb.y + dy), tail: b.tail ? { x: b.tail.x + dx, y: b.tail.y + dy } : null } });
    } else if (hit.kind === 'prop') {
      const rp = resolvePanel(project, panelId).props.find((x) => x.propId === hit.id);
      if (rp?.holder) store.toast(`${rp.prop.name} follows its holder. Set “Held by: nobody” to place it freely.`);
      else {
        const pl = panel.props[hit.id];
        store.dispatch({ type: 'setProp', panelId, propId: hit.id, patch: { x: Math.round(pl.x + dx / s), y: Math.round(pl.y + dy / s) } });
      }
    } else if (hit.kind === 'background') {
      const layer = findLayer(panel.layers, hit.layerId)?.layer;
      if (layer?.kind === 'background') store.dispatch({ type: 'updateLayer', panelId, layerId: layer.id,
        patch: { x: (layer.x ?? 0) + dx, y: (layer.y ?? 0) + dy } });
    } else if (hit.kind === 'image') {
      const l = findLayer(panel.layers, hit.layerId)?.layer;
      if (l?.kind === 'image') {
        const k = l.space === 'scene' ? s : 1;
        store.dispatch({ type: 'updateLayer', panelId, layerId: l.id, patch: { x: Math.round(l.x + dx / k), y: Math.round(l.y + dy / k) } });
      }
    } else if (hit.kind === 'shape') {
      const l = findLayer(panel.layers, hit.layerId)?.layer;
      if (l?.kind === 'shape') store.dispatch({ type: 'updateLayer', panelId, layerId: l.id, patch: { shape: { ...l.shape, points: l.shape.points.map((q) => ({ x: Math.round(q.x + dx), y: Math.round(q.y + dy) })) } } });
    }
  };

  // Keyboard: nudge selected layer content, finish lasso, escape.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input,textarea,select,[contenteditable="true"],[role="dialog"]')) return;
      if (e.key === 'Enter' && lasso && lasso.length > 2) {
        e.preventDefault();
        finishLasso(lasso);
      }
      if (e.key === 'Escape') {
        retouch.current?.cancel();
        retouch.current = null;
        setLasso(null);
        if (gesture?.kind === 'stroke') liveRef.current?.getContext('2d')?.clearRect(0, 0, 9999, 9999);
        setGesture(null);
      }
      const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
      if (!d || !plan || !panel || selection?.kind !== 'layer' || e.ctrlKey || e.metaKey) return;
      if (t.closest('[role="tree"],[role="listbox"]')) return;
      const hit = plan.hits.find((h) => h.layerId === selection.layerId);
      if (!hit || !canTransform(panel.layers, hit.layerId)) return;
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      commitMove(hit, d[0] * step * (hit.kind === 'character' || hit.kind === 'prop' ? plan.camera.s : 1), d[1] * step * (hit.kind === 'character' || hit.kind === 'prop' ? plan.camera.s : 1), false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const onWheel = (e: React.WheelEvent) => {
    if (!plan) return;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const next = Math.min(16, Math.max(0.1, zoom * Math.exp(-e.deltaY * 0.0015)));
      store.set({ zoom: next });
    } else setOffset((o) => ({ x: o.x - e.deltaX, y: o.y - e.deltaY }));
  };

  if (!plan || !panel) return <div ref={hostRef} className="viewport empty-viewport" />;

  const g = gesture;
  const moveOffset = (layerId: ID) => (g?.kind === 'move' && (g.hit.layerId === layerId || (selection?.kind === 'layer' && selection.also.includes(layerId))) ? { dx: g.cur.x - g.start.x, dy: g.cur.y - g.start.y } : null);
  const selectedIds = selection?.kind === 'layer' ? [selection.layerId, ...selection.also] : [];
  const resizeHit = workspace === 'draw' && tool.tool === 'move' && (!g || !!placement) &&
    (activeLayer?.kind === 'character' || activeLayer?.kind === 'background' || activeLayer?.kind === 'image') && selectedIds.length === 1 && canTransform(panel.layers, activeLayer.id)
    ? plan.hits.find((hit) => hit.layerId === activeLayer.id && hit.rect.w > 0 && hit.rect.h > 0) : null;
  const cursor = tool.tool === 'hand' || g?.kind === 'pan' ? 'grab' : PAINT_TOOLS.includes(tool.tool) ? 'crosshair' : SELECTION_TOOLS.includes(tool.tool) || SHAPE_TOOLS.includes(tool.tool) ? 'crosshair' : tool.tool === 'zoom' ? 'zoom-in' : 'default';
  const brushPx = (tool.tool === 'warp' || tool.tool === 'smudge' ? tool.retouchSize : tool.tool === 'eraser' ? tool.eraserSize : tool.brush.size) * zoom;
  const outline = pixelSel ? selectionOutline(pixelSel, Math.max(1, Math.round(density / Math.min(2, zoom)))) : null;

  return (
    <div
      ref={hostRef}
      className="viewport"
      onWheel={onWheel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onLostPointerCapture={(e) => {
        if (retouch.current?.pointerId === e.pointerId && !retouch.current.ending) { retouch.current.cancel(); retouch.current = null; }
        if (gesture?.kind === 'placement' && e.pointerId === gesture.pointerId) setGesture(null); }}
      onPointerCancel={(e) => {
        if (retouch.current?.pointerId === e.pointerId) { retouch.current.cancel(); retouch.current = null; }
        if (gesture?.kind === 'placement' && e.pointerId !== gesture.pointerId) return;
        setGesture(null);
        liveRef.current?.getContext('2d')?.clearRect(0, 0, 9999, 9999);
      }}
      onPointerLeave={() => setHover(null)}
      onDoubleClick={(e) => {
        if (lasso && lasso.length > 2) finishLasso(lasso);
        else {
          const hit = topHit(plan, toPanel(e), 'bubble');
          if (hit && panelId) editLettering(store, panelId, hit.id);
        }
      }}
      style={{ cursor }}
      aria-label={`Canvas for panel. Tool: ${tool.tool}`}
      tabIndex={-1}
      role="application"
    >
      <div className="canvas-frame" style={{ width: cssW, height: cssH, transform: embedded ? undefined : `translate(${offset.x}px, ${offset.y}px)` }}>
        <canvas ref={baseRef} className="canvas-base" style={{ width: cssW, height: cssH }} aria-hidden="true" />
        <canvas ref={liveRef} className="canvas-live" style={{ width: cssW, height: cssH }} aria-hidden="true" />
        <svg className="canvas-overlay" viewBox={`0 0 ${plan.width} ${plan.height}`} width={cssW} height={cssH} aria-hidden="true">
          {tool.showGuides && workspace === 'draw' && (
            <g className="guides">
              <rect x={24} y={24} width={plan.width - 48} height={plan.height - 48} />
              <line x1={plan.width / 3} y1={0} x2={plan.width / 3} y2={plan.height} />
              <line x1={(2 * plan.width) / 3} y1={0} x2={(2 * plan.width) / 3} y2={plan.height} />
              <line x1={0} y1={plan.height / 3} x2={plan.width} y2={plan.height / 3} />
              <line x1={0} y1={(2 * plan.height) / 3} x2={plan.width} y2={(2 * plan.height) / 3} />
              <line className="horizon" x1={0} y1={applyMatrix(cameraM(plan), { x: 0, y: SCENE_HEIGHT - 124 }).y} x2={plan.width} y2={applyMatrix(cameraM(plan), { x: 0, y: SCENE_HEIGHT - 124 }).y} />
            </g>
          )}
          {plan.hits.map((h) => {
            const sel = selectedIds.includes(h.layerId);
            const mo = moveOffset(h.layerId);
            if (!sel && !mo) return null;
            const r = mo ? { ...h.rect, x: h.rect.x + mo.dx, y: h.rect.y + mo.dy } : h.rect;
            return <rect key={h.layerId} className="sel-box" x={r.x} y={r.y} width={r.w} height={r.h} />;
          })}
          {resizeHit && corners.map((corner) => {
            const { x, y, w, h } = resizeHit.rect;
            const cx = x + w * corner.x;
            const cy = y + h * corner.y;
            const size = 8 / zoom;
            const target = Math.min(26 / zoom, w, h);
            return (
              <g key={corner.name} data-resize-corner={corner.name} className="artwork-resize-handle"
                transform={`translate(${cx} ${cy})`} style={{ cursor: corner.x === corner.y ? 'nwse-resize' : 'nesw-resize' }}
                onPointerDown={(e) => startPlacement(e, resizeHit, corner)}>
                <title>Drag to resize {resizeHit.kind}</title>
                <rect x={-target / 2} y={-target / 2} width={target} height={target} fill="transparent" />
                <rect x={-size / 2} y={-size / 2} width={size} height={size} className="handle-mark" />
              </g>
            );
          })}
          {plan.bubbles.filter((b) => b.overflow).map((b) => (
            <g key={b.bubbleId} className="overflow-mark">
              <rect x={b.x - 4} y={b.y - 4} width={b.w + 8} height={b.h + 8} />
              <circle cx={b.x + b.w} cy={b.y} r={13} />
              <text x={b.x + b.w} y={b.y + 6}>!</text>
            </g>
          ))}
          {plan.missing.map((m) => {
            const h = plan.hits.find((x) => x.id === m.instanceId);
            return h ? <title key={m.instanceId}>{m.reason}</title> : null;
          })}
          {g?.kind === 'move' && <MoveGhost plan={plan} hit={g.hit} dx={g.cur.x - g.start.x} dy={g.cur.y - g.start.y} />}
          {g?.kind === 'marquee' && (g.ellipse ? <ellipse className="ants" cx={(g.start.x + g.cur.x) / 2} cy={(g.start.y + g.cur.y) / 2} rx={Math.abs(g.cur.x - g.start.x) / 2} ry={Math.abs(g.cur.y - g.start.y) / 2} /> : <rect className="ants" {...rectAttrs(normRect(g.start, g.cur))} />)}
          {g?.kind === 'shape' && (tool.tool === 'line' ? <line className="ants" x1={g.start.x} y1={g.start.y} x2={g.cur.x} y2={g.cur.y} /> : tool.tool === 'ellipse' ? <ellipse className="ants" cx={(g.start.x + g.cur.x) / 2} cy={(g.start.y + g.cur.y) / 2} rx={Math.abs(g.cur.x - g.start.x) / 2} ry={Math.abs(g.cur.y - g.start.y) / 2} /> : <rect className="ants" {...rectAttrs(normRect(g.start, g.cur))} />)}
          {g?.kind === 'gradient' && <line className="ants" x1={g.start.x} y1={g.start.y} x2={g.cur.x} y2={g.cur.y} />}
          {g?.kind === 'tail' && (() => {
            const b = plan.bubbles.find((x) => x.bubbleId === g.bubbleId);
            return b ? <line className="ants" x1={b.x + b.w / 2} y1={b.y + b.h / 2} x2={g.cur.x} y2={g.cur.y} /> : null;
          })()}
          {lasso && <polyline className="ants" points={[...lasso, ...(hover ? [hover] : [])].map((q) => `${q.x},${q.y}`).join(' ')} />}
          {outline && (
            <g transform={`scale(${1 / density})`}>
              <path className="ants" d={outline} />
              <path className="ants ants-b" d={outline} />
            </g>
          )}
          {hover && (PAINT_TOOLS.includes(tool.tool) && tool.tool !== 'fill' && tool.tool !== 'gradient' && tool.tool !== 'tone') && <circle className="brush-ring" cx={hover.x} cy={hover.y} r={Math.max(1, brushPx / zoom / 2)} />}
        </svg>
        {letterEdit && panelId && <InlineLetterEditor store={store} panelId={panelId} plan={plan} bubbleId={letterEdit} zoom={zoom} />}
      </div>
      {busy && <div className="viewport-busy" role="status">Working…</div>}
      {maskEdit && <div className="viewport-badge">Painting on layer mask: black hides, white reveals</div>}
      {lasso && <div className="viewport-badge">Click to add points · double-click or Enter to close · Esc to cancel</div>}
    </div>
  );
}

function canTransform(layers: Layer[], id: ID): boolean {
  let location = findLayer(layers, id);
  while (location) {
    if (!location.layer.visible || location.layer.locked) return false;
    if (!location.parentId) return true;
    location = findLayer(layers, location.parentId);
  }
  return false;
}

function cameraM(plan: RenderPlan) {
  const c = plan.camera;
  return [c.s, 0, 0, c.s, -c.ox * c.s, -c.oy * c.s] as [number, number, number, number, number, number];
}

function MoveGhost({ hit, dx, dy }: { plan: RenderPlan; hit: HitBox; dx: number; dy: number }) {
  const r = hit.rect;
  return <rect className="move-ghost" x={r.x + dx} y={r.y + dy} width={r.w} height={r.h} />;
}

function hideDuringStroke(g: Gesture | null) {
  void g;
  return undefined;
}

function countKind(ls: Layer[], kind: Layer['kind']): number {
  return ls.reduce((n, l) => n + (l.kind === kind ? 1 : 0) + (l.kind === 'group' ? countKind(l.children, kind) : 0), 0);
}

function normRect(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}
const rectAttrs = (r: Rect) => ({ x: r.x, y: r.y, width: r.w, height: r.h });

/** Topmost hit box at a point (hits are in paint order, so search from the end). */
export function topHit(plan: RenderPlan, p: Point, only?: HitBox['kind']): HitBox | null {
  for (let i = plan.hits.length - 1; i >= 0; i--) {
    const h = plan.hits[i];
    if (only && h.kind !== only) continue;
    const r = h.rect;
    if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return h;
  }
  return null;
}

export { invert, findLayerByInstance };

/**
 * Type a balloon's words where they appear. Sits over the laid-out balloon (same box, font and
 * colours as the render plan) and edits the script line, grouped into one undo step per field.
 */
function InlineLetterEditor({ store, panelId, plan, bubbleId, zoom }: { store: EditorStore; panelId: ID; plan: RenderPlan; bubbleId: ID; zoom: number }) {
  const project = useEditor(store, (s) => s.project);
  const ref = useRef<HTMLTextAreaElement>(null);
  const b = plan.bubbles.find((x) => x.bubbleId === bubbleId);
  const line = b ? project.lines[b.lineId] : undefined;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.select();
  }, [bubbleId]);
  if (!b || !line || !project.panels[panelId]?.bubbles.some((x) => x.id === bubbleId)) return null;
  const done = () => {
    store.endTypingGroup();
    store.set({ letterEdit: null });
  };
  const transparent = /^#[0-9a-f]{6}00$/i.test(b.fill) || b.fill === 'transparent';
  const rec = project.panels[panelId].bubbles.find((x) => x.id === bubbleId)!;
  const upper = (project.styles[rec.styleId ?? DEFAULT_STYLE_FOR[rec.kind]] ?? BUILTIN_STYLES[DEFAULT_STYLE_FOR[rec.kind]])?.uppercase;
  return (
    <textarea
      ref={ref}
      className="inline-letter"
      aria-label="Balloon text"
      value={line.text}
      spellCheck
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onChange={(e) => store.dispatch({ type: 'editLineText', lineId: line.id, text: e.target.value }, { groupKey: `line:${line.id}` })}
      onBlur={done}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
          e.preventDefault();
          ref.current?.blur();
        }
      }}
      style={{
        left: b.x * zoom,
        top: b.y * zoom,
        width: b.w * zoom,
        minHeight: b.h * zoom,
        font: b.font.replace(/(\d+(?:\.\d+)?)px/, (_, n) => `${Number(n) * zoom}px`),
        lineHeight: `${b.lineHeight * zoom}px`,
        color: b.color,
        background: transparent ? 'rgba(255,255,255,0.85)' : b.fill,
        textTransform: upper ? 'uppercase' : undefined,
      }}
    />
  );
}
