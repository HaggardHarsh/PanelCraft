import { zipSync } from 'fflate';
import { FONT_FAMILY, type PanelRenderLayout } from './layout';

export const MAX_EXPORT_HEIGHT = 8000;
export const PANEL_BORDER = 4;
export const INK = '#1d1a24';
export const PAGE_COLOR = '#ffffff';

export class ExportError extends Error {}

export interface ExportInput {
  layouts: PanelRenderLayout[];
  gaps: number[];
  getImage: (hash: string) => Promise<HTMLImageElement>;
  signal?: AbortSignal;
}

export interface ExportResult {
  blob: Blob;
  filename: string;
  pages: number;
}

/** Split panels into pages no taller than the limit, only at panel boundaries. */
export function paginate(heights: number[]): number[][] {
  const pages: number[][] = [];
  let cur: number[] = [];
  let h = 0;
  heights.forEach((ph, i) => {
    if (cur.length && h + ph > MAX_EXPORT_HEIGHT) {
      pages.push(cur);
      cur = [];
      h = 0;
    }
    cur.push(i);
    h += ph;
  });
  if (cur.length) pages.push(cur);
  return pages;
}

export function drawPanel(ctx: CanvasRenderingContext2D, layout: PanelRenderLayout, images: Map<string, HTMLImageElement>, top: number) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, top);
  ctx.beginPath();
  ctx.rect(0, 0, layout.width, layout.height);
  ctx.clip();
  ctx.fillStyle = '#2a2430';
  ctx.fillRect(0, 0, layout.width, layout.height);
  for (const im of layout.images) {
    const img = images.get(im.asset)!;
    ctx.save();
    ctx.transform(...im.matrix);
    ctx.drawImage(img, 0, 0, im.width, im.height);
    ctx.restore();
  }
  ctx.lineJoin = 'round';
  for (const b of layout.bubbles) {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    const tail = b.tailPath ? new Path2D(b.tailPath) : null;
    if (tail) {
      ctx.fill(tail);
      ctx.stroke(tail);
    }
    const body = new Path2D(b.bodyPath);
    ctx.fill(body);
    ctx.stroke(body);
    if (tail) ctx.fill(tail);
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `700 ${b.fontSize}px ${FONT_FAMILY}`;
    for (const l of b.lines) ctx.fillText(l.text, l.x, l.y);
  }
  ctx.restore();
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, top);
  ctx.strokeStyle = INK;
  ctx.lineWidth = PANEL_BORDER;
  ctx.strokeRect(PANEL_BORDER / 2, PANEL_BORDER / 2, layout.width - PANEL_BORDER, layout.height - PANEL_BORDER);
  ctx.restore();
}

const toBlob = (c: HTMLCanvasElement) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new ExportError('The browser could not encode the PNG.'))), 'image/png'));

export async function exportComicPng(input: ExportInput, baseName: string): Promise<ExportResult> {
  const { layouts, gaps, signal } = input;
  if (!layouts.length) throw new ExportError('Add at least one panel before exporting.');
  const overflowing = layouts.flatMap((l, i) => (l.bubbles.some((b) => b.overflow) ? [i + 1] : []));
  if (overflowing.length)
    throw new ExportError(`Lettering would be clipped in panel ${overflowing.join(', ')}. Widen the bubble, make the panel taller, or split the line.`);
  const missing = layouts.flatMap((l, i) => l.missing.map((m) => `panel ${i + 1}: ${m.reason}`));
  if (missing.length) throw new ExportError(`Some artwork is unavailable (${missing.join('; ')}).`);
  await document.fonts.load(`700 24px ${FONT_FAMILY}`);
  if (!document.fonts.check(`700 24px ${FONT_FAMILY}`)) throw new ExportError('The lettering font did not load.');

  const images = new Map<string, HTMLImageElement>();
  for (const l of layouts)
    for (const im of l.images)
      if (!images.has(im.asset)) {
        try {
          images.set(im.asset, await input.getImage(im.asset));
        } catch {
          throw new ExportError(`Artwork ${im.asset.slice(0, 10)}… could not be loaded.`);
        }
      }

  const heights = layouts.map((l, i) => l.height + gaps[i]);
  const pages = paginate(heights);
  const blobs: Blob[] = [];
  for (const page of pages) {
    if (signal?.aborted) throw new ExportError('Export cancelled.');
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = page.reduce((a, i) => a + heights[i], 0);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = PAGE_COLOR;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    let y = 0;
    for (const i of page) {
      if (signal?.aborted) throw new ExportError('Export cancelled.');
      drawPanel(ctx, layouts[i], images, y);
      y += heights[i];
      await new Promise((r) => setTimeout(r, 0));
    }
    blobs.push(await toBlob(canvas));
  }
  if (signal?.aborted) throw new ExportError('Export cancelled.');
  if (blobs.length === 1) return { blob: blobs[0], filename: `${baseName}.png`, pages: 1 };
  const files: Record<string, Uint8Array> = {};
  for (let i = 0; i < blobs.length; i++)
    files[`${baseName}-${String(i + 1).padStart(2, '0')}.png`] = new Uint8Array(await blobs[i].arrayBuffer());
  return { blob: new Blob([zipSync(files, { level: 0 }) as BlobPart], { type: 'application/zip' }), filename: `${baseName}-pages.zip`, pages: blobs.length };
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

export const safeFileName = (s: string) => s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'comic';
