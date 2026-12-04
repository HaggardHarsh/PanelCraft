/**
 * Background removal for AI art that comes back on a flat (usually white) background, and figure
 * cropping so approved character art has a tight box and a feet anchor.
 *
 * Steps: estimate the background colour from the whole border; flood the background from the border
 * through near-background pixels; optionally clear enclosed gaps that are large and exactly
 * background-coloured; soften a two-pixel edge band and remove the background tint from it (no white
 * halo); drop specks.
 */

export interface CutoutResult {
  blob: Blob;
  width: number;
  height: number;
  /** False when the border is not a flat colour; the image is returned unchanged. */
  removed: boolean;
}

export interface FigureCut {
  blob: Blob;
  width: number;
  height: number;
  /** Bottom centre of the figure, in the cropped image's pixels. */
  feet: { x: number; y: number };
}

type Rgb = [number, number, number];

async function pixels(blob: Blob) {
  const bmp = await createImageBitmap(blob);
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  return { c, ctx, img: ctx.getImageData(0, 0, c.width, c.height) };
}

function median(values: number[]) {
  const s = values.slice().sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
}

/** Background colour and how flat the border is (share of border pixels close to that colour). */
export function borderStats(d: Uint8ClampedArray, w: number, h: number): { bg: Rgb; flat: number; noise: number; transparent: number } {
  const idx: number[] = [];
  const step = Math.max(1, Math.floor((w + h) / 600));
  for (let x = 0; x < w; x += step) idx.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y += step) idx.push(y * w, y * w + w - 1);
  const r: number[] = [];
  const g: number[] = [];
  const b: number[] = [];
  let transparent = 0;
  for (const i of idx) {
    if (d[i * 4 + 3] < 16) transparent++;
    r.push(d[i * 4]);
    g.push(d[i * 4 + 1]);
    b.push(d[i * 4 + 2]);
  }
  const bg: Rgb = [median(r), median(g), median(b)];
  const dist = idx.map((_, k) => Math.hypot(r[k] - bg[0], g[k] - bg[1], b[k] - bg[2])).sort((a, b2) => a - b2);
  const flat = dist.filter((v) => v < 30).length / dist.length;
  return { bg, flat, noise: dist[Math.floor(dist.length * 0.9)] ?? 0, transparent: transparent / idx.length };
}

/** Label 4-connected components of `mask` (1 = member); returns labels and component sizes. */
function components(mask: Uint8Array, w: number, h: number) {
  const label = new Int32Array(w * h).fill(-1);
  const sizes: number[] = [];
  const touchesEdge: boolean[] = [];
  const queue = new Int32Array(w * h);
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || label[s] >= 0) continue;
    const id = sizes.length;
    let head = 0;
    let tail = 0;
    queue[tail++] = s;
    label[s] = id;
    let n = 0;
    let edge = false;
    while (head < tail) {
      const i = queue[head++];
      n++;
      const x = i % w;
      const y = (i - x) / w;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true;
      const visit = (j: number) => {
        if (mask[j] && label[j] < 0) {
          label[j] = id;
          queue[tail++] = j;
        }
      };
      if (x > 0) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (y > 0) visit(i - w);
      if (y < h - 1) visit(i + w);
    }
    sizes.push(n);
    touchesEdge.push(edge);
  }
  return { label, sizes, touchesEdge };
}

/** Remove a flat background. Already-transparent images and busy backgrounds are returned unchanged. */
export async function removeBackground(blob: Blob, opts: { holes?: boolean } = {}): Promise<CutoutResult> {
  const { c, ctx, img } = await pixels(blob);
  const w = c.width;
  const h = c.height;
  const d = img.data;
  const stats = borderStats(d, w, h);
  if (stats.transparent > 0.5 || stats.flat < 0.6) return { blob, width: w, height: h, removed: false };
  const [br, bgG, bb] = stats.bg;
  // Thresholds adapt to how noisy the background is (JPEG-like grain, soft gradients).
  const lo = Math.max(16, Math.min(48, stats.noise * 1.6 + 8));
  const hi = lo + 46;
  const n = w * h;
  const dist = new Float32Array(n);
  for (let i = 0; i < n; i++) dist[i] = Math.hypot(d[i * 4] - br, d[i * 4 + 1] - bgG, d[i * 4 + 2] - bb);

  // 1. Background connected to the border.
  const near = new Uint8Array(n);
  for (let i = 0; i < n; i++) near[i] = dist[i] < lo ? 1 : 0;
  const { label, touchesEdge } = components(near, w, h);
  const bgMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (label[i] >= 0 && touchesEdge[label[i]]) bgMask[i] = 1;

  // 2. Optional: enclosed gaps (between an arm and the body…) that are large and almost exactly the
  // background colour. Off by default: in line art, white faces and shirts look exactly like gaps.
  if (opts.holes) {
    const exact = new Uint8Array(n);
    for (let i = 0; i < n; i++) exact[i] = !bgMask[i] && dist[i] < Math.min(lo, 10) ? 1 : 0;
    const holes = components(exact, w, h);
    const minArea = n * 0.0015;
    for (let i = 0; i < n; i++) if (holes.label[i] >= 0 && holes.sizes[holes.label[i]] >= minArea) bgMask[i] = 1;
  }

  // 3. Soft edge: pixels next to the background become partly transparent, with the tint removed.
  // band = 1 for figure pixels touching the background, 2 for the ring just inside them.
  const band = new Uint8Array(n);
  const touches = (i: number, is: (j: number) => boolean) => {
    const x = i % w;
    return (x > 0 && is(i - 1)) || (x < w - 1 && is(i + 1)) || (i >= w && is(i - w)) || (i < n - w && is(i + w));
  };
  for (let i = 0; i < n; i++) if (!bgMask[i] && touches(i, (j) => bgMask[j] === 1)) band[i] = 1;
  for (let i = 0; i < n; i++) if (!bgMask[i] && !band[i] && touches(i, (j) => band[j] === 1)) band[i] = 2;
  for (let i = 0; i < n; i++) {
    const j = i * 4;
    if (bgMask[i]) {
      d[j + 3] = 0;
      continue;
    }
    if (!band[i]) continue;
    const a = Math.max(0, Math.min(1, (dist[i] - lo * 0.5) / (hi - lo * 0.5)));
    if (a >= 1) continue;
    if (a <= 0.02) {
      d[j + 3] = 0;
      continue;
    }
    d[j] = Math.max(0, Math.min(255, br + (d[j] - br) / a));
    d[j + 1] = Math.max(0, Math.min(255, bgG + (d[j + 1] - bgG) / a));
    d[j + 2] = Math.max(0, Math.min(255, bb + (d[j + 2] - bb) / a));
    d[j + 3] = Math.round(d[j + 3] * a);
  }

  // 4. Specks: small opaque islands far smaller than the figure.
  const solid = new Uint8Array(n);
  for (let i = 0; i < n; i++) solid[i] = d[i * 4 + 3] > 24 ? 1 : 0;
  const islands = components(solid, w, h);
  const largest = Math.max(0, ...islands.sizes);
  const minIsland = Math.max(48, largest * 0.002);
  for (let i = 0; i < n; i++) if (islands.label[i] >= 0 && islands.sizes[islands.label[i]] < minIsland) d[i * 4 + 3] = 0;

  ctx.putImageData(img, 0, 0);
  return { blob: await c.convertToBlob({ type: 'image/png' }), width: w, height: h, removed: true };
}

/** True when the image's corners are opaque (no transparency to work with). */
export async function isOpaque(blob: Blob): Promise<boolean> {
  // Opaque means every border pixel is opaque. A cut-out figure may touch the edge, but not the whole border.
  const bmp = await createImageBitmap(blob);
  const w = bmp.width;
  const h = bmp.height;
  const cv = new OffscreenCanvas(w, h);
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const rows = [ctx.getImageData(0, 0, w, 1).data, ctx.getImageData(0, h - 1, w, 1).data, ctx.getImageData(0, 0, 1, h).data, ctx.getImageData(w - 1, 0, 1, h).data];
  return rows.every((px) => {
    for (let i = 3; i < px.length; i += 4) if (px[i] < 250) return false;
    return true;
  });
}

/**
 * Crop character art to the figure (alpha > 24, with a small margin) and find its feet: the centre of
 * the opaque pixels in the lowest 3% of the figure. Opaque art should go through removeBackground first.
 */
export async function cropFigure(blob: Blob): Promise<FigureCut> {
  const { c, img } = await pixels(blob);
  const w = c.width;
  const h = c.height;
  const d = img.data;
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (d[(y * w + x) * 4 + 3] > 24) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
  if (x1 < 0) return { blob, width: w, height: h, feet: { x: w / 2, y: h } };
  const m = Math.round(Math.max(2, (y1 - y0) * 0.01));
  const cx0 = Math.max(0, x0 - m);
  const cy0 = Math.max(0, y0 - m);
  const cw = Math.min(w, x1 + m + 1) - cx0;
  const ch = Math.min(h, y1 + m + 1) - cy0;
  const band = Math.max(1, Math.round((y1 - y0) * 0.03));
  let sx = 0;
  let count = 0;
  for (let y = y1 - band; y <= y1; y++)
    for (let x = x0; x <= x1; x++)
      if (d[(y * w + x) * 4 + 3] > 24) {
        sx += x;
        count++;
      }
  const out = new OffscreenCanvas(cw, ch);
  out.getContext('2d')!.drawImage(c, cx0, cy0, cw, ch, 0, 0, cw, ch);
  return {
    blob: await out.convertToBlob({ type: 'image/png' }),
    width: cw,
    height: ch,
    feet: { x: Math.round((count ? sx / count : (x0 + x1) / 2) - cx0), y: y1 + 1 - cy0 },
  };
}
