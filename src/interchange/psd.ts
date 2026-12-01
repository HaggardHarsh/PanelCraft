// Isolated PSD adapter (ag-psd). 8-bit RGB only.
// Export: one panel or one print page → layered PSD. Linked characters, props, shapes and lettering
// become named raster layers. Import: pixel layers, groups, masks → a new panel's layer tree.
import { readPsd, writePsd, type BlendMode as PsdBlend, type Layer as PsdLayer, type Psd } from 'ag-psd';
import { newId } from '../domain/commands';
import { groupLayer, paintLayer } from '../domain/layers';
import { locatePanel } from '../domain/resolve';
import { layerBase, PANEL_HEIGHT_MAX, PANEL_HEIGHT_MIN, PANEL_WIDTH, type BlendMode, type ID, type Layer, type PageStroke, type PrintSlot, type PrintTemplate, type Project, type Tiles } from '../domain/types';
import { drawPageInk, drawCropMarks, pageSizePx, slotGeometry } from '../publish/print';
import { compositePlan } from '../render/compositor';
import { buildRenderPlan, type PlanLayer, type RenderPlan } from '../render/plan';
import { RasterSurface, type TileStoreLike } from '../render/raster';
import { metrics, type MainThreadResources } from '../render/service';

export const PSD_MAX_FILE = 200 * 1024 * 1024;
export const PSD_MAX_DECODED = 256 * 1024 * 1024;

const TO_PSD: Record<BlendMode, PsdBlend> = {
  normal: 'normal',
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  darken: 'darken',
  lighten: 'lighten',
  'color-dodge': 'color dodge',
  'color-burn': 'color burn',
  'hard-light': 'hard light',
  'soft-light': 'soft light',
  difference: 'difference',
  exclusion: 'exclusion',
  hue: 'hue',
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity',
};
const FROM_PSD = Object.fromEntries(Object.entries(TO_PSD).map(([k, v]) => [v, k])) as Record<string, BlendMode>;

export interface PsdPreflight {
  /** Layers that export as flattened raster (they lose native editability in PSD only). */
  rasterized: string[];
  /** Layers whose effects are baked into pixels. */
  bakedEffects: string[];
  /** Adjustment layers: not portable; their effect is kept only in the embedded composite. */
  compositeOnly: string[];
}

function walk(ls: PlanLayer[], f: (l: PlanLayer) => void) {
  for (const l of ls) {
    f(l);
    if (l.content.t === 'group') walk(l.content.children, f);
  }
}

export function preflightPsdExport(plan: RenderPlan): PsdPreflight {
  const out: PsdPreflight = { rasterized: [], bakedEffects: [], compositeOnly: [] };
  walk(plan.layers, (l) => {
    if (['character', 'prop', 'lettering', 'shape', 'image', 'background'].includes(l.kind)) out.rasterized.push(l.name);
    if (l.effects.blur?.enabled || l.effects.stroke?.enabled || l.effects.shadow?.enabled) out.bakedEffects.push(l.name);
    if (l.kind === 'adjustment') out.compositeOnly.push(l.name);
  });
  return out;
}

type Canvas = HTMLCanvasElement | OffscreenCanvas;

function isolated(plan: RenderPlan, l: PlanLayer, res: MainThreadResources, scale: number, withMask: boolean): Canvas {
  const c = res.createCanvas(Math.round(plan.width * scale), Math.round(plan.height * scale));
  const single: PlanLayer = { ...l, visible: true, opacity: 1, blend: 'normal', clip: false, mask: withMask ? l.mask : null };
  compositePlan(c.getContext('2d') as CanvasRenderingContext2D, { ...plan, layers: [single] }, res, { scale });
  return c;
}

function maskCanvas(plan: RenderPlan, l: PlanLayer, res: MainThreadResources, scale: number): Canvas | null {
  if (!l.mask) return null;
  // Render a white rectangle through the layer's mask to obtain the mask's coverage.
  const c = res.createCanvas(Math.round(plan.width * scale), Math.round(plan.height * scale));
  const probe: PlanLayer = { ...l, visible: true, opacity: 1, blend: 'normal', clip: false, effects: { stroke: null, shadow: null, blur: null }, mask: { ...l.mask, enabled: true }, content: { t: 'shape', path: `M0 0H${plan.width}V${plan.height}H0Z`, fill: '#ffffff', stroke: null, strokeWidth: 0 } };
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  compositePlan(ctx, { ...plan, layers: [probe] }, res, { scale });
  // PSD masks are greyscale; convert alpha → grey on black.
  const img = ctx.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < img.data.length; i += 4) {
    const a = img.data[i + 3];
    img.data[i] = img.data[i + 1] = img.data[i + 2] = a;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function toPsdLayers(plan: RenderPlan, layers: PlanLayer[], res: MainThreadResources, scale: number): PsdLayer[] {
  return layers
    .filter((l) => l.content.t !== 'adjust' && l.content.t !== 'none')
    .map((l): PsdLayer => {
      const common: PsdLayer = { name: l.name.slice(0, 250), hidden: !l.visible, opacity: l.opacity, blendMode: TO_PSD[l.blend] ?? 'normal', clipping: l.clip };
      // Masks (on groups too) export as PSD layer masks; a disabled mask is kept but marked disabled.
      const m = l.mask ? (maskCanvas(plan, l, res, scale) as HTMLCanvasElement | null) : null;
      const mask = m ? { mask: { canvas: m, left: 0, top: 0, defaultColor: 0, disabled: !l.mask!.enabled } } : {};
      if (l.content.t === 'group') return { ...common, ...mask, children: toPsdLayers(plan, l.content.children, res, scale), opened: true };
      // Pixels with effects baked in, without the mask (the mask is exported separately).
      const canvas = isolated(plan, { ...l, mask: null }, res, scale, false) as HTMLCanvasElement;
      return { ...common, canvas, left: 0, top: 0, ...mask };
    });
}

/** Layered PSD of one panel at its native raster resolution. */
export async function exportPanelPsd(project: Project, panelId: ID, res: MainThreadResources): Promise<Blob> {
  const plan = buildRenderPlan(project, panelId, metrics());
  await res.load(plan);
  const scale = project.canvas.density;
  const w = Math.round(plan.width * scale);
  const h = Math.round(plan.height * scale);
  const composite = res.createCanvas(w, h);
  compositePlan(composite.getContext('2d') as CanvasRenderingContext2D, plan, res, { scale, paper: '#ffffff' });
  const paper = res.createCanvas(w, h);
  const pctx = paper.getContext('2d') as CanvasRenderingContext2D;
  pctx.fillStyle = '#ffffff';
  pctx.fillRect(0, 0, w, h);
  const psd: Psd = {
    width: w,
    height: h,
    colorMode: 3,
    bitsPerChannel: 8,
    canvas: composite as HTMLCanvasElement,
    children: [{ name: 'Paper', canvas: paper as HTMLCanvasElement, left: 0, top: 0 }, ...toPsdLayers(plan, plan.layers, res, scale)],
  };
  const buf = writePsd(psd, { generateThumbnail: false, noBackground: false });
  return new Blob([buf], { type: 'image/vnd.adobe.photoshop' });
}

/**
 * Layered PSD of one print page, sized exactly like the PNG/PDF page export (bleed, and the slug
 * when crop marks are on). Each slot becomes a group of that panel's layers, positioned on the page.
 */
export async function exportPagePsd(project: Project, page: { slots: PrintSlot[]; ink?: PageStroke[] }, template: PrintTemplate, res: MainThreadResources): Promise<Blob> {
  const { w: W, h: H } = pageSizePx(template);
  const composite = res.createCanvas(W, H);
  const cctx = composite.getContext('2d') as CanvasRenderingContext2D;
  cctx.fillStyle = '#fff';
  cctx.fillRect(0, 0, W, H);
  const groups: PsdLayer[] = [];
  for (const s of page.slots) {
    if (!project.panels[s.panelId]) continue;
    const plan = buildRenderPlan(project, s.panelId, metrics());
    await res.load(plan);
    const g = slotGeometry(project, template, s);
    // Crop a full-panel canvas to the slot and position it on the page.
    const crop = (src: CanvasImageSource) => {
      const c = res.createCanvas(Math.max(1, g.w), Math.max(1, g.h));
      (c.getContext('2d') as CanvasRenderingContext2D).drawImage(src, g.ox, g.oy);
      return c as HTMLCanvasElement;
    };
    const placeMask = (l: PsdLayer) => (l.mask?.canvas ? { mask: { ...l.mask, canvas: crop(l.mask.canvas as CanvasImageSource), left: g.x, top: g.y } } : {});
    const place = (ls: PsdLayer[]): PsdLayer[] =>
      ls.map((l) => {
        if (l.children) return { ...l, ...placeMask(l), children: place(l.children) };
        return { ...l, canvas: crop(l.canvas as CanvasImageSource), left: g.x, top: g.y, ...placeMask(l) };
      });
    const pc = res.createCanvas(Math.max(1, Math.round(plan.width * g.scale)), Math.max(1, Math.round(plan.height * g.scale)));
    compositePlan(pc.getContext('2d') as CanvasRenderingContext2D, plan, res, { scale: g.scale, paper: '#ffffff', border: true });
    cctx.save();
    cctx.beginPath();
    cctx.rect(g.x, g.y, g.w, g.h);
    cctx.clip();
    cctx.drawImage(pc, g.x + g.ox, g.y + g.oy);
    cctx.restore();
    const n = (locatePanel(project, s.panelId)?.index ?? 0) + 1;
    groups.push({ name: `Panel ${n}`, opened: true, children: place(toPsdLayers(plan, plan.layers, res, g.scale)) });
  }
  const paper = res.createCanvas(W, H);
  const pctx = paper.getContext('2d') as CanvasRenderingContext2D;
  pctx.fillStyle = '#fff';
  pctx.fillRect(0, 0, W, H);
  const children: PsdLayer[] = [{ name: 'Paper', canvas: paper as HTMLCanvasElement, left: 0, top: 0 }, ...groups];
  if (page.ink?.length) {
    const ink = res.createCanvas(W, H);
    drawPageInk(ink.getContext('2d') as CanvasRenderingContext2D, template, page.ink);
    drawPageInk(cctx, template, page.ink);
    children.push({ name: 'Page ink', canvas: ink as HTMLCanvasElement, left: 0, top: 0 });
  }
  if (template.cropMarks) {
    const marks = res.createCanvas(W, H);
    drawCropMarks(marks.getContext('2d') as CanvasRenderingContext2D, template);
    drawCropMarks(cctx, template);
    children.push({ name: 'Crop marks', canvas: marks as HTMLCanvasElement, left: 0, top: 0 });
  }
  const buf = writePsd({ width: W, height: H, colorMode: 3, bitsPerChannel: 8, canvas: composite as HTMLCanvasElement, children }, { generateThumbnail: false });
  return new Blob([buf], { type: 'image/vnd.adobe.photoshop' });
}

// ---------- Import ----------

export interface PsdImportPlan {
  width: number;
  height: number;
  layers: number;
  /** Problems that block the import (would silently drop visible art). */
  blocking: string[];
  /** Layers flattened to pixels (text, smart objects, effects). */
  flattened: string[];
  skipped: string[];
  psd: Psd;
}

export async function inspectPsd(file: Blob): Promise<PsdImportPlan> {
  if (file.size > PSD_MAX_FILE) throw new Error('The PSD is larger than the 200 MiB limit.');
  const buf = await file.arrayBuffer();
  // Read the header first to check colour mode, depth and decoded size before decoding pixels.
  const head = readPsd(buf, { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true });
  const blocking: string[] = [];
  if (head.colorMode !== 3) blocking.push(`Colour mode ${['bitmap', 'grayscale', 'indexed', 'RGB', 'CMYK', '', '', 'multichannel', 'duotone', 'Lab'][head.colorMode ?? 0] ?? head.colorMode} is not supported; convert to 8-bit RGB.`);
  if ((head.bitsPerChannel ?? 8) !== 8) blocking.push(`${head.bitsPerChannel}-bit channels are not supported; convert to 8 bits per channel.`);
  let decoded = head.width * head.height * 4;
  const count = (ls: PsdLayer[] | undefined) =>
    ls?.forEach((l) => {
      if (l.children) count(l.children);
      else decoded += Math.max(0, (l.right ?? 0) - (l.left ?? 0)) * Math.max(0, (l.bottom ?? 0) - (l.top ?? 0)) * 4;
    });
  count(head.children);
  if (decoded > PSD_MAX_DECODED) blocking.push(`Decoding would need ${Math.round(decoded / 2 ** 20)} MiB of bitmap memory (limit 256 MiB).`);
  if (blocking.length) return { width: head.width, height: head.height, layers: 0, blocking, flattened: [], skipped: [], psd: head };
  const psd = readPsd(buf, { skipThumbnail: true });
  const flattened: string[] = [];
  const skipped: string[] = [];
  let n = 0;
  const visit = (ls: PsdLayer[] | undefined, path: string) =>
    ls?.forEach((l) => {
      const name = `${path}${l.name ?? 'Layer'}`;
      n++;
      if (l.children) return visit(l.children, `${name} / `);
      const hasPixels = !!l.canvas || !!l.imageData;
      if (l.text) flattened.push(`${name} (text)`);
      if (l.placedLayer) flattened.push(`${name} (smart object)`);
      if (l.effects && Object.keys(l.effects).some((k) => k !== 'scale' && k !== 'disabled')) flattened.push(`${name} (layer effects are not imported; their look is lost)`);
      if ((l as { adjustment?: unknown }).adjustment) {
        if (!l.hidden) blocking.push(`${name}: adjustment layers would be dropped. Merge or rasterize it in Photoshop first.`);
        else skipped.push(`${name} (hidden adjustment)`);
        return;
      }
      if (!hasPixels && !l.hidden && (l.right ?? 0) > (l.left ?? 0)) blocking.push(`${name}: visible content without pixel data would be dropped. Rasterize it or save the PSD with “Maximize compatibility”.`);
    });
  visit(psd.children, '');
  return { width: psd.width, height: psd.height, layers: n, blocking, flattened, skipped, psd };
}

/** Convert an inspected PSD into a PanelCraft layer tree sized for a panel. */
export async function psdToLayers(plan: PsdImportPlan, store: TileStoreLike, density: number): Promise<{ layers: Layer[]; height: number }> {
  if (plan.blocking.length) throw new Error(plan.blocking.join(' '));
  const scale = (PANEL_WIDTH * density) / plan.width;
  const panelHeight = Math.max(PANEL_HEIGHT_MIN, Math.min(PANEL_HEIGHT_MAX, Math.round((plan.height * scale) / density)));
  const W = Math.round(PANEL_WIDTH * density);
  const H = Math.round(panelHeight * density);
  const importMask = async (l: PsdLayer): Promise<Layer['mask']> => {
    if (!l.mask?.canvas) return null;
    const fill: 0 | 255 = (l.mask.defaultColor ?? 255) > 127 ? 255 : 0;
    const ms = new RasterSurface(W, H);
    ms.ctx.fillStyle = fill ? '#fff' : '#000';
    ms.ctx.fillRect(0, 0, W, H);
    const mx = (l.mask.left ?? 0) * scale;
    const my = (l.mask.top ?? 0) * scale;
    const mw = ((l.mask.right ?? 0) - (l.mask.left ?? 0)) * scale;
    const mh = ((l.mask.bottom ?? 0) - (l.mask.top ?? 0)) * scale;
    ms.ctx.clearRect(mx, my, mw, mh);
    ms.ctx.drawImage(l.mask.canvas as CanvasImageSource, mx, my, mw, mh);
    // Grey value → alpha for commit().
    const img = ms.ctx.getImageData(0, 0, W, H);
    for (let i = 0; i < img.data.length; i += 4) img.data[i + 3] = img.data[i];
    ms.ctx.putImageData(img, 0, 0);
    ms.markAll();
    const mp = await ms.commit(store, {}, true, fill);
    return { tiles: Object.fromEntries(Object.entries(mp).filter((e): e is [string, string] => !!e[1])), fill, enabled: !l.mask.disabled };
  };
  const convert = async (ls: PsdLayer[] | undefined): Promise<Layer[]> => {
    const out: Layer[] = [];
    for (const l of ls ?? []) {
      if ((l as { adjustment?: unknown }).adjustment) continue;
      const base = { name: (l.name ?? 'Layer').slice(0, 200), visible: !l.hidden, opacity: l.opacity ?? 1, blend: FROM_PSD[l.blendMode ?? 'normal'] ?? 'normal', clip: !!l.clipping };
      if (l.children) {
        const g = groupLayer(newId('ly'), base.name, await convert(l.children));
        out.push({ ...g, ...base, blend: base.blend, mask: await importMask(l) } as Layer);
        continue;
      }
      const src = l.canvas as CanvasImageSource | undefined;
      if (!src) continue;
      const s = new RasterSurface(W, H);
      s.ctx.imageSmoothingQuality = 'high';
      s.ctx.drawImage(src, (l.left ?? 0) * scale, (l.top ?? 0) * scale, ((l.right ?? 0) - (l.left ?? 0)) * scale, ((l.bottom ?? 0) - (l.top ?? 0)) * scale);
      s.markAll();
      const patch = await s.commit(store, {});
      const tiles: Tiles = Object.fromEntries(Object.entries(patch).filter((e): e is [string, string] => !!e[1]));
      const mask = await importMask(l);
      out.push({ ...paintLayer(newId('ly'), base.name), ...base, tiles, mask } as Layer);
    }
    return out;
  };
  return { layers: await convert(plan.psd.children), height: panelHeight };
}

export { layerBase };
