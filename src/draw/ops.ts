import { findLayer } from '../domain/layers';
import { rasterSize, type ID, type Layer, type Project, type Rect, type Tiles } from '../domain/types';
import type { AssetStore } from '../app/store';
import { compositePlan } from '../render/compositor';
import { buildRenderPlan } from '../render/plan';
import { RasterSurface } from '../render/raster';
import { MainThreadResources, metrics } from '../render/service';
import { colorRegion, selectionCanvas, type PixelSelection } from './selection';

/** Load an editable raster surface for a layer's pixels or mask. */
export async function surfaceFor(project: Project, assets: AssetStore, panelId: ID, layerId: ID, target: 'pixels' | 'mask') {
  const panel = project.panels[panelId];
  const loc = findLayer(panel.layers, layerId);
  if (!loc) throw new Error('That layer no longer exists.');
  const { w, h } = rasterSize(project, panel);
  const layer = loc.layer;
  if (target === 'mask') {
    const m = layer.mask ?? { tiles: {}, fill: 255 as const, enabled: true };
    return { surface: await RasterSurface.fromTiles(assets, m.tiles, w, h, true, m.fill), previous: m.tiles, fill: m.fill, layer };
  }
  if (layer.kind !== 'paint') throw new Error('Choose a paint layer, or add a new paint layer first.');
  return { surface: await RasterSurface.fromTiles(assets, layer.tiles, w, h), previous: layer.tiles, fill: 0 as const, layer };
}

/** Flattened pixels of the visible panel (for wand/fill "sample all layers" and the eyedropper). */
export async function sampleVisible(project: Project, assets: AssetStore, panelId: ID): Promise<{ data: Uint8ClampedArray; w: number; h: number }> {
  const { w, h } = rasterSize(project, project.panels[panelId]);
  const plan = buildRenderPlan(project, panelId, metrics());
  const res = new MainThreadResources(assets);
  await res.load(plan);
  const c = res.createCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  compositePlan(ctx, plan, res, { scale: project.canvas.density, paper: '#ffffff' });
  return { data: ctx.getImageData(0, 0, w, h).data, w, h };
}

export async function sampleLayer(project: Project, assets: AssetStore, panelId: ID, layerId: ID): Promise<{ data: Uint8ClampedArray; w: number; h: number }> {
  const { surface } = await surfaceFor(project, assets, panelId, layerId, 'pixels');
  return { data: surface.ctx.getImageData(0, 0, surface.width, surface.height).data, w: surface.width, h: surface.height };
}

function clipToSelection(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, sel: PixelSelection | null) {
  if (!sel) return;
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(selectionCanvas(sel), 0, 0);
  ctx.globalCompositeOperation = 'source-over';
}

function scratch(w: number, h: number) {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  return { c, ctx: c.getContext('2d') as CanvasRenderingContext2D };
}

function boundsRect(sel: PixelSelection | null, w: number, h: number): Rect {
  return sel?.bounds ?? { x: 0, y: 0, w, h };
}

/** Bucket fill from a seed using either the layer or the visible composite as the source. */
export function fillRegion(surface: RasterSurface, source: Uint8ClampedArray, seed: { x: number; y: number }, color: string, tolerance: number, sel: PixelSelection | null) {
  const { width: w, height: h } = surface;
  const region = colorRegion(source, w, h, seed.x, seed.y, tolerance, true);
  const { c, ctx } = scratch(w, h);
  const img = ctx.createImageData(w, h);
  // Grow by one pixel so fills meet antialiased line art without a gap.
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const on = region[i] || (x > 0 && region[i - 1]) || (x < w - 1 && region[i + 1]) || (y > 0 && region[i - w]) || (y < h - 1 && region[i + w]);
      if (on) img.data[i * 4 + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
  clipToSelection(ctx, sel);
  surface.ctx.drawImage(c, 0, 0);
  surface.markAll();
}

export function fillSelection(surface: RasterSurface, color: string, sel: PixelSelection | null) {
  const { c, ctx } = scratch(surface.width, surface.height);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, surface.width, surface.height);
  clipToSelection(ctx, sel);
  surface.ctx.drawImage(c, 0, 0);
  surface.markRect(boundsRect(sel, surface.width, surface.height));
}

export function clearSelection(surface: RasterSurface, sel: PixelSelection | null) {
  surface.ctx.save();
  surface.ctx.globalCompositeOperation = 'destination-out';
  if (sel) surface.ctx.drawImage(selectionCanvas(sel), 0, 0);
  else surface.ctx.fillRect(0, 0, surface.width, surface.height);
  surface.ctx.restore();
  surface.markRect(boundsRect(sel, surface.width, surface.height));
}

export function gradient(surface: RasterSurface, a: { x: number; y: number }, b: { x: number; y: number }, from: string, to: string, kind: 'linear' | 'radial', sel: PixelSelection | null) {
  const { c, ctx } = scratch(surface.width, surface.height);
  const g = kind === 'linear' ? ctx.createLinearGradient(a.x, a.y, b.x, b.y) : ctx.createRadialGradient(a.x, a.y, 0, a.x, a.y, Math.hypot(b.x - a.x, b.y - a.y));
  g.addColorStop(0, from);
  g.addColorStop(1, to);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, surface.width, surface.height);
  clipToSelection(ctx, sel);
  surface.ctx.drawImage(c, 0, 0);
  surface.markRect(boundsRect(sel, surface.width, surface.height));
}

/** Halftone dot screentone inside the selection (or the whole layer). Spacing is in raster pixels. */
export function screentone(surface: RasterSurface, color: string, spacing: number, angle: number, density: number, sel: PixelSelection | null) {
  const { c, ctx } = scratch(surface.width, surface.height);
  const tile = scratch(spacing, spacing);
  tile.ctx.fillStyle = color;
  tile.ctx.beginPath();
  tile.ctx.arc(spacing / 2, spacing / 2, (spacing / 2) * Math.sqrt(Math.max(0.02, Math.min(1, density))), 0, Math.PI * 2);
  tile.ctx.fill();
  const pattern = ctx.createPattern(tile.c, 'repeat')!;
  ctx.save();
  ctx.translate(surface.width / 2, surface.height / 2);
  ctx.rotate((angle * Math.PI) / 180);
  ctx.fillStyle = pattern;
  const R = Math.hypot(surface.width, surface.height);
  ctx.fillRect(-R, -R, 2 * R, 2 * R);
  ctx.restore();
  clipToSelection(ctx, sel);
  surface.ctx.drawImage(c, 0, 0);
  surface.markRect(boundsRect(sel, surface.width, surface.height));
}

export interface ClipboardData {
  /** Raster pixels with their offset in raster pixels; independent of the source panel. */
  pixels: { canvas: HTMLCanvasElement | OffscreenCanvas; x: number; y: number } | null;
  layers: Layer[] | null;
}

export function copyPixels(surface: RasterSurface, sel: PixelSelection | null): ClipboardData['pixels'] {
  const r = boundsRect(sel, surface.width, surface.height);
  const { c, ctx } = scratch(Math.max(1, r.w), Math.max(1, r.h));
  ctx.drawImage(surface.canvas, -r.x, -r.y);
  if (sel) {
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(selectionCanvas(sel), -r.x, -r.y);
  }
  return { canvas: c, x: r.x, y: r.y };
}

export function pastePixels(surface: RasterSurface, clip: NonNullable<ClipboardData['pixels']>, dx = 0, dy = 0) {
  surface.ctx.drawImage(clip.canvas, clip.x + dx, clip.y + dy);
  surface.markRect({ x: clip.x + dx, y: clip.y + dy, w: clip.canvas.width, h: clip.canvas.height });
}

export interface PixelTransform {
  dx: number;
  dy: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
}

/** Move/scale/rotate the selected pixels (or the whole layer) about the selection centre. */
export function transformPixels(surface: RasterSurface, sel: PixelSelection | null, t: PixelTransform) {
  const r = boundsRect(sel, surface.width, surface.height);
  const piece = copyPixels(surface, sel)!;
  surface.markRect(r);
  clearSelection(surface, sel);
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const ctx = surface.ctx;
  ctx.save();
  ctx.translate(cx + t.dx, cy + t.dy);
  ctx.rotate((t.rotation * Math.PI) / 180);
  ctx.scale(t.scaleX, t.scaleY);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(piece.canvas, -r.w / 2, -r.h / 2);
  ctx.restore();
  const R = Math.hypot(r.w * Math.abs(t.scaleX), r.h * Math.abs(t.scaleY));
  surface.markRect({ x: cx + t.dx - R / 2, y: cy + t.dy - R / 2, w: R, h: R });
}

export function flipPixels(surface: RasterSurface, sel: PixelSelection | null, horizontal: boolean) {
  transformPixels(surface, sel, { dx: 0, dy: 0, scaleX: horizontal ? -1 : 1, scaleY: horizontal ? 1 : -1, rotation: 0 });
}

/** Render a layer (or the whole panel when layerId is null) to tiles: "Rasterize a copy". */
export async function rasterizeLayer(project: Project, assets: AssetStore, panelId: ID, layerId: ID | null): Promise<Tiles> {
  const panel = project.panels[panelId];
  const { w, h } = rasterSize(project, panel);
  const plan = buildRenderPlan(project, panelId, metrics());
  const res = new MainThreadResources(assets);
  await res.load(plan);
  const surface = new RasterSurface(w, h);
  let layers = plan.layers;
  if (layerId) {
    const pick = (ls: typeof layers): typeof layers =>
      ls.flatMap((l) => (l.id === layerId ? [{ ...l, visible: true }] : l.content.t === 'group' ? pick(l.content.children) : []));
    layers = pick(plan.layers);
  }
  compositePlan(surface.ctx, { ...plan, layers }, res, { scale: project.canvas.density });
  surface.markAll();
  const patch = await surface.commit(assets, {});
  return Object.fromEntries(Object.entries(patch).filter((e): e is [string, string] => e[1] !== null));
}

/** Render a panel region to a standalone PNG (Create Character from a panel crop or selected layers). */
export async function renderRegion(project: Project, assets: AssetStore, panelId: ID, rect: Rect, layerIds: ID[] | null, scale: number): Promise<Blob> {
  const plan = buildRenderPlan(project, panelId, metrics());
  const res = new MainThreadResources(assets);
  await res.load(plan);
  const full = res.createCanvas(Math.round(plan.width * scale), Math.round(plan.height * scale));
  const fctx = full.getContext('2d') as CanvasRenderingContext2D;
  let layers = plan.layers;
  if (layerIds) {
    const want = new Set(layerIds);
    const pick = (ls: typeof layers): typeof layers => ls.flatMap((l) => (want.has(l.id) ? [{ ...l, visible: true }] : l.content.t === 'group' ? pick(l.content.children) : []));
    layers = pick(plan.layers);
  }
  compositePlan(fctx, { ...plan, layers }, res, { scale });
  const out = res.createCanvas(Math.max(1, Math.round(rect.w * scale)), Math.max(1, Math.round(rect.h * scale)));
  (out.getContext('2d') as CanvasRenderingContext2D).drawImage(full, -rect.x * scale, -rect.y * scale);
  return 'convertToBlob' in out ? out.convertToBlob({ type: 'image/png' }) : new Promise((r) => (out as HTMLCanvasElement).toBlob((b) => r(b!), 'image/png'));
}

/** Union of layer bounds in panel units, or the whole panel. */
export function layersBounds(project: Project, panelId: ID, layerIds: ID[]): Rect | null {
  const plan = buildRenderPlan(project, panelId, metrics());
  let r: Rect | null = null;
  const walk = (ls: typeof plan.layers) =>
    ls.forEach((l) => {
      if (layerIds.includes(l.id) && l.bounds) {
        const b = l.bounds;
        r = r ? { x: Math.min(r.x, b.x), y: Math.min(r.y, b.y), w: Math.max(r.x + r.w, b.x + b.w) - Math.min(r.x, b.x), h: Math.max(r.y + r.h, b.y + b.h) - Math.min(r.y, b.y) } : { ...b };
      }
      if (l.content.t === 'group') walk(l.content.children);
    });
  walk(plan.layers);
  if (!r) return null;
  const rr = r as Rect;
  const x = Math.max(0, rr.x);
  const y = Math.max(0, rr.y);
  return { x, y, w: Math.min(plan.width, rr.x + rr.w) - x, h: Math.min(plan.height, rr.y + rr.h) - y };
}
