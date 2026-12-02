import {PagePen} from './PageInk';
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from 'react';
import { useEditor, type EditorStore } from '../app/store';
import { newId } from '../domain/commands';
import { artInsertIndex, findLayer, paintLayer } from '../domain/layers';
import { rasterSize, type ID, type PrintLayout, type PrintSlot, type Project } from '../domain/types';
import { BrushStroke } from '../draw/brush';
import { surfaceFor } from '../draw/ops';
import { pageSizePx, slotGeometry, type SlotGeometry } from '../publish/print';
import { addPageCommands, PAGE_LAYOUTS } from '../publish/presets';
import { buildRenderPlan } from '../render/plan';
import { metrics, type RenderService } from '../render/service';

/** The chapter's page layout (paged comics), and the page that holds a panel. */
export function pageFor(project: Project, chapterId: ID | undefined, panelId: ID | null): { layout: PrintLayout; page: number } | null {
  if (project.output.format !== 'paged' || !chapterId) return null;
  const layout = Object.values(project.printLayouts).find((l) => l.chapterId === chapterId);
  if (!layout || !layout.pages.length) return null;
  const page = Math.max(0, panelId ? layout.pages.findIndex((pg) => pg.slots.some((s) => s.panelId === panelId)) : 0);
  return { layout, page };
}

interface Stroke {
  panelId: ID;
  layerId: ID;
  g: SlotGeometry;
  stroke: BrushStroke;
  erase: boolean;
  surface: ReturnType<typeof surfaceFor>;
}

/**
 * Draw on Page: the whole page with trim, bleed, safe area and frames in reading order. Brush and
 * eraser strokes paint into the frame's panel layers (the same layers Draw Panel by Panel edits),
 * so both views share edits, selection and undo history.
 */
export function PageView({ store, renderer, layout, pageIndex, inking }: { inking:boolean; store: EditorStore; renderer: RenderService; layout: PrintLayout; pageIndex: number }) {
  const project = useEditor(store, (s) => s.project);
  const panelId = useEditor(store, (s) => s.panelId);
  const selection = useEditor(store, (s) => s.selection);
  const tool = useEditor(store, (s) => s.tool);
  const hostRef = useRef<HTMLDivElement>(null);
  const baseRef = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef<HTMLCanvasElement>(null);
  const [host, setHost] = useState({ w: 800, h: 600 });
  const [stroke, setStroke] = useState<Stroke | null>(null);
  const page = layout.pages[pageIndex];
  const t = layout.template;

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setHost({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Display resolution: fit the full sheet (bleed and slug) in the viewport.
  const full = pageSizePx({ ...t, ppi: 25.4 });
  const pxPerMm = Math.max(0.5, Math.min((host.w - 40) / full.w, (host.h - 40) / full.h));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const view = useMemo(() => ({ ...t, ppi: pxPerMm * 25.4 * dpr }), [t, pxPerMm, dpr]);
  const size = pageSizePx(view);
  const geo = useMemo(() => page.slots.map((s) => ({ slot: s, g: slotGeometry(project, view, s) })), [page, project, view]);

  // Composite every frame with the same render plans as export, then the page guides.
  const seq = useRef(0);
  useEffect(() => {
    const n = ++seq.current;
    void (async () => {
      const bmps = await Promise.all(geo.map(({ slot, g }) => (project.panels[slot.panelId] ? renderer.render(buildRenderPlan(project, slot.panelId, metrics()), { scale: g.scale, paper: '#ffffff', border: true }, `page:${slot.panelId}`) : Promise.resolve(null))));
      const c = baseRef.current;
      if (n !== seq.current || !c) return bmps.forEach((b) => b?.close());
      c.width = size.w;
      c.height = size.h;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, size.w, size.h);
      geo.forEach(({ g }, i) => {
        const b = bmps[i];
        if (!b) return;
        ctx.save();
        ctx.beginPath();
        ctx.rect(g.x, g.y, g.w, g.h);
        ctx.clip();
        ctx.drawImage(b, g.x + g.ox, g.y + g.oy);
        ctx.restore();
        b.close();
      });
      c.dataset.ready = `${size.w}x${size.h}`;
    })().catch((e) => store.toast(`Rendering the page failed: ${e instanceof Error ? e.message : e}`, 'error'));
  }, [geo, project, renderer, size.w, size.h, store]);

  const toPage = (e: { clientX: number; clientY: number }) => {
    const r = baseRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * size.w, y: ((e.clientY - r.top) / r.height) * size.h };
  };
  const frameAt = (p: { x: number; y: number }) => geo.find(({ g }) => p.x >= g.x && p.x <= g.x + g.w && p.y >= g.y && p.y <= g.y + g.h) ?? null;
  /** Page pixel → panel raster pixel for a frame. */
  const toRaster = (g: SlotGeometry, p: { x: number; y: number }) => ({ x: ((p.x - g.x - g.ox) / g.scale) * project.canvas.density, y: ((p.y - g.y - g.oy) / g.scale) * project.canvas.density });

  const paintLayerFor = (pid: ID): ID | null => {
    const panel = store.project.panels[pid];
    const sel = store.getState().selection;
    const cur = store.getState().panelId === pid && sel?.kind === 'layer' ? findLayer(panel.layers, sel.layerId)?.layer : null;
    if (cur?.kind === 'paint') return cur.locked ? (store.toast('That layer is locked.', 'error'), null) : cur.id;
    const id = newId('ly');
    const r = store.dispatch({ type: 'addLayer', panelId: pid, layer: paintLayer(id, 'Page ink'), index: artInsertIndex(panel.layers) });
    if (!r.ok) return null;
    store.selectPanel(pid, { kind: 'layer', layerId: id, also: [] });
    return id;
  };

  const onDown = (e: RPE<HTMLDivElement>) => {
    if (inking || e.button !== 0) return;
    const p = toPage(e);
    const hit = frameAt(p);
    if (!hit) return;
    if (store.getState().panelId !== hit.slot.panelId) store.selectPanel(hit.slot.panelId);
    if (tool.tool === 'warp' || tool.tool === 'smudge') {
      store.set({ drawView: 'panel' });
      return;
    }
    if (tool.tool !== 'brush' && tool.tool !== 'eraser') return;
    const layerId = paintLayerFor(hit.slot.panelId);
    if (!layerId) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const raster = rasterSize(store.project, store.project.panels[hit.slot.panelId]);
    const erase = tool.tool === 'eraser';
    const settings = erase ? { ...tool.brush, kind: 'ink' as const, hardness: 0.9, opacity: 1, flow: 1, pressureOpacity: false } : tool.brush;
    const s = new BrushStroke(raster.w, raster.h, settings, project.canvas.density, erase ? tool.eraserSize : undefined);
    s.add({ ...toRaster(hit.g, p), pressure: e.pointerType === 'pen' ? e.pressure || 0.5 : 0.65 });
    const st: Stroke = { panelId: hit.slot.panelId, layerId, g: hit.g, stroke: s, erase, surface: surfaceFor(store.project, store.assets, hit.slot.panelId, layerId, 'pixels') };
    setStroke(st);
    drawLive(st);
  };

  const drawLive = (st: Stroke) => {
    const c = liveRef.current;
    if (!c) return;
    if (c.width !== size.w || c.height !== size.h) {
      c.width = size.w;
      c.height = size.h;
    }
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.save();
    ctx.beginPath();
    ctx.rect(st.g.x, st.g.y, st.g.w, st.g.h);
    ctx.clip();
    const k = st.g.scale / project.canvas.density;
    ctx.globalAlpha = st.erase ? 0.85 : st.stroke.settings.opacity;
    ctx.drawImage(st.stroke.buffer, st.g.x + st.g.ox, st.g.y + st.g.oy, st.stroke.buffer.width * k, st.stroke.buffer.height * k);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = st.erase ? '#ffffff' : tool.color;
    ctx.fillRect(st.g.x, st.g.y, st.g.w, st.g.h);
    ctx.restore();
  };

  const onMove = (e: RPE<HTMLDivElement>) => {
    if (!stroke) return;
    const events = 'getCoalescedEvents' in e.nativeEvent ? e.nativeEvent.getCoalescedEvents() : [e.nativeEvent];
    for (const ev of events.length ? events : [e.nativeEvent]) stroke.stroke.add({ ...toRaster(stroke.g, toPage(ev)), pressure: ev.pointerType === 'pen' ? ev.pressure || 0.5 : 0.65 });
    drawLive(stroke);
  };

  const onUp = async (e: RPE<HTMLDivElement>) => {
    const st = stroke;
    setStroke(null);
    if (!st) return;
    st.stroke.finish({ ...toRaster(st.g, toPage(e)), pressure: e.pointerType === 'pen' ? e.pressure || 0.5 : 0.65 });
    try {
      const s = await st.surface;
      const layer = findLayer(store.project.panels[st.panelId].layers, st.layerId)?.layer;
      st.stroke.applyTo(s.surface.ctx, tool.color, { erase: st.erase, alphaLock: layer?.alphaLock });
      const r = st.stroke.rect;
      if (r) s.surface.markRect(r);
      const patch = await s.surface.commit(store.assets, s.previous, false, 0);
      if (Object.keys(patch).length) store.dispatch({ type: 'patchTiles', panelId: st.panelId, layerId: st.layerId, target: 'pixels', tiles: patch });
    } catch (err) {
      store.toast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      liveRef.current?.getContext('2d')?.clearRect(0, 0, size.w, size.h);
    }
  };

  // Guides in display px: bleed edge, trim and safe area.
  const { originMm } = pageSizePx(view);
  const mm = (v: number) => (v / 25.4) * view.ppi;
  const trim = { x: mm(originMm), y: mm(originMm), w: mm(t.pageW), h: mm(t.pageH) };
  const bleed = { x: mm(originMm - t.bleed), y: mm(originMm - t.bleed), w: mm(t.pageW + 2 * t.bleed), h: mm(t.pageH + 2 * t.bleed) };
  const safe = { x: mm(originMm + t.margin), y: mm(originMm + t.margin), w: mm(t.pageW - 2 * t.margin), h: mm(t.pageH - 2 * t.margin) };
  const cssW = size.w / dpr;
  const cssH = size.h / dpr;
  const r = (b: { x: number; y: number; w: number; h: number }) => ({ x: b.x, y: b.y, width: b.w, height: b.h });

  return (
    <div ref={hostRef} className="viewport page-viewport" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={(e) => void onUp(e)} role="application" aria-label={`Page ${pageIndex + 1} of ${layout.pages.length}. Tool: ${tool.tool}`} style={{ cursor: tool.tool === 'brush' || tool.tool === 'eraser' ? 'crosshair' : 'default' }}>
      <div className="canvas-frame" style={{ width: cssW, height: cssH }}>
        <canvas ref={baseRef} className="canvas-base page-base" style={{ width: cssW, height: cssH }} aria-hidden="true" />
        <canvas ref={liveRef} className="canvas-live" style={{ width: cssW, height: cssH }} aria-hidden="true" />
        <PagePen key={page.id} store={store} layout={layout} page={page} inking={inking} />
        <svg className="canvas-overlay page-guides" viewBox={`0 0 ${size.w} ${size.h}`} width={cssW} height={cssH} aria-hidden="true">
          <rect className="guide-bleed" {...r(bleed)} />
          <rect className="guide-trim" {...r(trim)} />
          <rect className="guide-safe" {...r(safe)} />
          {geo.map(({ slot, g }, i) => (
            <FrameMark key={slot.id} slot={slot} g={g} n={i + 1} active={slot.panelId === panelId} dpr={dpr} selected={!!selection && slot.panelId === panelId} />
          ))}
        </svg>
      </div>
      <div className="viewport-badge">
        <span className="roomy-label">Draw on Page · </span>{layout.reading === 'rtl' ? 'read right to left' : 'read left to right'} · page {pageIndex + 1}/{layout.pages.length}<span className="roomy-label"> · {inking ? "ink crosses frame edges" : "brush and eraser stay in the selected frame"}</span>
      </div>
    </div>
  );
}

function FrameMark({ slot, g, n, active, dpr }: { slot: PrintSlot; g: SlotGeometry; n: number; active: boolean; dpr: number; selected: boolean }) {
  const s = 12 * dpr;
  return (
    <g className={`frame-mark${active ? ' active' : ''}`} data-panel={slot.panelId}>
      <rect x={g.x} y={g.y} width={g.w} height={g.h} />
      <circle cx={g.x + g.w - s * 1.2} cy={g.y + s * 1.2} r={s} />
      <text x={g.x + g.w - s * 1.2} y={g.y + s * 1.6} fontSize={s * 1.1}>
        {n}
      </text>
    </g>
  );
}

/** Insert another page in a chosen layout (frames become new panels at the end of the scene). */
export function AddPageMenu({ store, sceneId }: { store: EditorStore; sceneId: ID }) {
  return (
    <select
      aria-label="Add page with layout"
      value=""
      onChange={(e) => {
        const id = e.target.value;
        if (!id) return;
        try {
          const r = store.dispatch({ type: 'batch', label: `Add page: ${PAGE_LAYOUTS.find((l) => l.id === id)?.name}`, commands: addPageCommands(store.project, sceneId, id) });
          if (r.ok) {
            const layout = Object.values(r.project.printLayouts).find((l) => l.chapterId === r.project.scenes[sceneId].chapterId);
            const first = layout?.pages.at(-1)?.slots[0]?.panelId;
            if (first) store.selectPanel(first);
            store.set({ drawView: 'page' });
          }
        } catch (err) {
          store.toast(err instanceof Error ? err.message : String(err), 'error');
        }
      }}
    >
      <option value="">+ Add page…</option>
      {PAGE_LAYOUTS.map((l) => (
        <option key={l.id} value={l.id}>
          {l.name}
        </option>
      ))}
    </select>
  );
}
