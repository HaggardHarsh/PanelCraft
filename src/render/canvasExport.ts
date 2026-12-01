import { zipSync } from 'fflate';
import { compositePlan } from './compositor';
import type { RenderPlan } from './plan';
import type { MainThreadResources } from './service';

export class ExportError extends Error {}

export interface StripOptions {
  /** Largest encoded file the destination accepts; larger files are reported. */
  maxFileBytes?: number;
  width: number;
  maxHeight: number;
  format: 'png' | 'jpeg';
  quality: number;
  background: string;
  /** Allow cuts inside a panel when a single panel is taller than maxHeight. */
  allowInPanelCuts: boolean;
}

export const DEFAULT_STRIP: StripOptions = { width: 800, maxHeight: 8000, format: 'png', quality: 0.92, background: '#ffffff', allowInPanelCuts: true };

export interface StripCut {
  /** Output-pixel y where a file ends. */
  y: number;
  /** True when the cut falls inside a panel. */
  inPanel: boolean;
  panelIndex: number;
}

export interface StripPlan {
  scale: number;
  totalHeight: number;
  /** Top of each panel in output pixels. */
  tops: number[];
  heights: number[];
  gaps: number[];
  files: { y0: number; y1: number }[];
  inPanelCuts: StripCut[];
}

/** Lay out a vertical strip and choose file boundaries, preferring gaps between panels. */
export function planStrip(panels: { height: number; gap: number }[], opts: Pick<StripOptions, 'width' | 'maxHeight' | 'allowInPanelCuts'>): StripPlan {
  const scale = opts.width / 800;
  const heights = panels.map((p) => Math.round(p.height * scale));
  const gaps = panels.map((p) => Math.round(p.gap * scale));
  const tops: number[] = [];
  let y = 0;
  for (let i = 0; i < panels.length; i++) {
    tops.push(y);
    y += heights[i] + gaps[i];
  }
  const total = y;
  const files: { y0: number; y1: number }[] = [];
  const inPanelCuts: StripCut[] = [];
  let start = 0;
  while (start < total) {
    if (total - start <= opts.maxHeight) {
      files.push({ y0: start, y1: total });
      break;
    }
    const limit = start + opts.maxHeight;
    // Last panel boundary (end of a gap) that fits.
    let cut = -1;
    for (let i = 0; i < panels.length; i++) {
      const end = tops[i] + heights[i] + gaps[i];
      if (end > start && end <= limit) cut = end;
    }
    if (cut <= start) {
      if (!opts.allowInPanelCuts) throw new ExportError(`A panel is taller than the ${opts.maxHeight}px strip limit. Allow in-panel cuts or raise the maximum height.`);
      cut = limit;
      const pi = tops.findIndex((t, i) => cut > t && cut < t + heights[i]);
      inPanelCuts.push({ y: cut, inPanel: pi >= 0, panelIndex: pi });
    }
    files.push({ y0: start, y1: cut });
    start = cut;
  }
  return { scale, totalHeight: total, tops, heights, gaps, files, inPanelCuts };
}

export function preflightPlans(plans: RenderPlan[]): string[] {
  const problems: string[] = [];
  plans.forEach((p, i) => {
    for (const b of p.bubbles) if (b.overflow) problems.push(`Panel ${i + 1}: lettering would be clipped (${b.overflowReason})`);
    for (const m of p.missing) problems.push(`Panel ${i + 1}: ${m.reason}`);
  });
  return problems;
}

const toBlob = (c: HTMLCanvasElement | OffscreenCanvas, type: string, quality: number): Promise<Blob> =>
  'convertToBlob' in c
    ? c.convertToBlob({ type, quality })
    : new Promise((res, rej) => (c as HTMLCanvasElement).toBlob((b) => (b ? res(b) : rej(new ExportError('The browser could not encode the image.'))), type, quality));

export interface ExportProgress {
  (done: number, total: number, label: string): void;
}

/** Render panels into strip files in bounded batches. Resources must already have the plans' blobs loaded. */
export async function exportStrips(
  plans: RenderPlan[],
  gaps: number[],
  res: MainThreadResources,
  opts: StripOptions,
  baseName: string,
  progress: ExportProgress = () => {},
  signal?: AbortSignal,
): Promise<{ blob: Blob; filename: string; files: number; sizes: number[]; oversized: number[] }> {
  if (!plans.length) throw new ExportError('Add at least one panel before exporting.');
  const problems = preflightPlans(plans);
  if (problems.length) throw new ExportError(`Fix these before exporting: ${problems.join('; ')}`);
  for (const p of plans) await res.load(p);
  const sp = planStrip(plans.map((p, i) => ({ height: p.height, gap: gaps[i] })), opts);
  const mime = opts.format === 'png' ? 'image/png' : 'image/jpeg';
  const out: Blob[] = [];
  const panelCache = new Map<number, OffscreenCanvas | HTMLCanvasElement>();
  for (let f = 0; f < sp.files.length; f++) {
    if (signal?.aborted) throw new ExportError('Export cancelled.');
    const { y0, y1 } = sp.files[f];
    const canvas = res.createCanvas(opts.width, y1 - y0);
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    ctx.fillStyle = opts.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < plans.length; i++) {
      const top = sp.tops[i];
      const bottom = top + sp.heights[i];
      if (bottom <= y0 || top >= y1) continue;
      if (signal?.aborted) throw new ExportError('Export cancelled.');
      let pc = panelCache.get(i);
      if (!pc) {
        pc = res.createCanvas(opts.width, sp.heights[i]);
        compositePlan(pc.getContext('2d') as CanvasRenderingContext2D, plans[i], res, { scale: sp.scale, paper: '#ffffff', border: true });
        panelCache.set(i, pc);
      }
      ctx.drawImage(pc, 0, top - y0);
      progress(i + 1, plans.length, `Rendering panel ${i + 1}`);
      if (bottom <= y1) panelCache.delete(i);
      await new Promise((r) => setTimeout(r, 0));
    }
    out.push(await toBlob(canvas, mime, opts.quality));
  }
  const ext = opts.format === 'png' ? 'png' : 'jpg';
  const sizes = out.map((b) => b.size);
  const oversized = opts.maxFileBytes ? sizes.flatMap((n, i) => (n > opts.maxFileBytes! ? [i + 1] : [])) : [];
  if (out.length === 1) return { blob: out[0], filename: `${baseName}.${ext}`, files: 1, sizes, oversized };
  const files: Record<string, Uint8Array> = {};
  for (let i = 0; i < out.length; i++) files[`${baseName}-${String(i + 1).padStart(3, '0')}.${ext}`] = new Uint8Array(await out[i].arrayBuffer());
  return { blob: new Blob([zipSync(files, { level: 0 }) as BlobPart], { type: 'application/zip' }), filename: `${baseName}-strips.zip`, files: out.length, sizes, oversized };
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const safeFileName = (s: string) =>
  s
    .replace(/[^\w\- ]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .toLowerCase() || 'comic';
