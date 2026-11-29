import type { ID, Point, Rect } from '../domain/types';
import type { SelectionMode } from './tools';

/** A pixel selection for one panel: an 8-bit alpha mask at raster resolution. Editor state only. */
export interface PixelSelection {
  panelId: ID;
  width: number;
  height: number;
  /** 0..255 coverage per pixel. */
  alpha: Uint8ClampedArray;
  bounds: Rect | null;
  /** Revision counter so views can redraw marching ants. */
  version: number;
}

export function emptySelection(panelId: ID, width: number, height: number): PixelSelection {
  return { panelId, width, height, alpha: new Uint8ClampedArray(width * height), bounds: null, version: 0 };
}

function computeBounds(sel: PixelSelection): Rect | null {
  const { width: w, height: h, alpha } = sel;
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++)
      if (alpha[row + x]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

function combine(base: PixelSelection | null, shape: Uint8ClampedArray, mode: SelectionMode, panelId: ID, w: number, h: number): PixelSelection {
  const out = base && base.panelId === panelId && base.width === w && base.height === h ? new Uint8ClampedArray(base.alpha) : new Uint8ClampedArray(w * h);
  for (let i = 0; i < out.length; i++) {
    const a = out[i];
    const b = shape[i];
    out[i] = mode === 'replace' ? b : mode === 'add' ? Math.max(a, b) : mode === 'subtract' ? Math.min(a, 255 - b) : Math.min(a, b);
  }
  const sel: PixelSelection = { panelId, width: w, height: h, alpha: out, bounds: null, version: (base?.version ?? 0) + 1 };
  sel.bounds = computeBounds(sel);
  return sel;
}

function rasterizePath(w: number, h: number, draw: (ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D) => void): Uint8ClampedArray {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  ctx.fillStyle = '#fff';
  draw(ctx);
  const d = ctx.getImageData(0, 0, w, h).data;
  const out = new Uint8ClampedArray(w * h);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3];
  return out;
}

export function selectRect(base: PixelSelection | null, panelId: ID, w: number, h: number, r: Rect, mode: SelectionMode, ellipse = false) {
  const shape = rasterizePath(w, h, (ctx) => {
    ctx.beginPath();
    if (ellipse) ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, Math.abs(r.w / 2), Math.abs(r.h / 2), 0, 0, Math.PI * 2);
    else ctx.rect(r.x, r.y, r.w, r.h);
    ctx.fill();
  });
  return combine(base, shape, mode, panelId, w, h);
}

export function selectPolygon(base: PixelSelection | null, panelId: ID, w: number, h: number, pts: Point[], mode: SelectionMode) {
  const shape = rasterizePath(w, h, (ctx) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill();
  });
  return combine(base, shape, mode, panelId, w, h);
}

/** Pixels whose RGBA distance from the seed colour is within `tolerance` (0..255). */
export function colorRegion(px: Uint8ClampedArray, w: number, h: number, sx: number, sy: number, tolerance: number, contiguous: boolean): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h);
  sx = Math.floor(sx);
  sy = Math.floor(sy);
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return out;
  const i0 = (sy * w + sx) * 4;
  const r0 = px[i0];
  const g0 = px[i0 + 1];
  const b0 = px[i0 + 2];
  const a0 = px[i0 + 3];
  const tol = tolerance * tolerance * 4;
  const match = (i: number) => {
    const j = i * 4;
    const dr = px[j] - r0;
    const dg = px[j + 1] - g0;
    const db = px[j + 2] - b0;
    const da = px[j + 3] - a0;
    return dr * dr + dg * dg + db * db + da * da <= tol;
  };
  if (!contiguous) {
    for (let i = 0; i < out.length; i++) if (match(i)) out[i] = 255;
    return out;
  }
  // Scanline flood fill.
  const stack = [sy * w + sx];
  while (stack.length) {
    let i = stack.pop()!;
    const y = Math.floor(i / w);
    let x = i - y * w;
    while (x > 0 && !out[i - 1] && match(i - 1)) {
      x--;
      i--;
    }
    let up = false;
    let down = false;
    while (x < w && !out[i] && match(i)) {
      out[i] = 255;
      if (y > 0) {
        const u = i - w;
        if (!out[u] && match(u)) {
          if (!up) {
            stack.push(u);
            up = true;
          }
        } else up = false;
      }
      if (y < h - 1) {
        const dn = i + w;
        if (!out[dn] && match(dn)) {
          if (!down) {
            stack.push(dn);
            down = true;
          }
        } else down = false;
      }
      x++;
      i++;
    }
  }
  return out;
}

export function selectWand(base: PixelSelection | null, panelId: ID, px: Uint8ClampedArray, w: number, h: number, p: Point, tolerance: number, contiguous: boolean, mode: SelectionMode) {
  return combine(base, colorRegion(px, w, h, p.x, p.y, tolerance, contiguous), mode, panelId, w, h);
}

export function selectAll(panelId: ID, w: number, h: number): PixelSelection {
  const s = { panelId, width: w, height: h, alpha: new Uint8ClampedArray(w * h).fill(255), bounds: { x: 0, y: 0, w, h }, version: 1 };
  return s;
}

export function invertSelection(sel: PixelSelection): PixelSelection {
  const alpha = new Uint8ClampedArray(sel.alpha.length);
  for (let i = 0; i < alpha.length; i++) alpha[i] = 255 - sel.alpha[i];
  const out = { ...sel, alpha, version: sel.version + 1, bounds: null as Rect | null };
  out.bounds = computeBounds(out);
  return out;
}

/** Separable box blur of the selection alpha, three passes ≈ Gaussian feather. */
export function featherSelection(sel: PixelSelection, radius: number): PixelSelection {
  const r = Math.max(1, Math.round(radius));
  const { width: w, height: h } = sel;
  let src = new Float32Array(sel.alpha);
  let dst = new Float32Array(src.length);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) {
      let acc = 0;
      const row = y * w;
      for (let x = -r; x <= r; x++) acc += src[row + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        dst[row + x] = acc / (2 * r + 1);
        acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
      }
    }
    [src, dst] = [dst, src];
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += src[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        dst[y * w + x] = acc / (2 * r + 1);
        acc += src[Math.min(h - 1, y + r + 1) * w + x] - src[Math.max(0, y - r) * w + x];
      }
    }
    [src, dst] = [dst, src];
  }
  const alpha = new Uint8ClampedArray(src);
  const out = { ...sel, alpha, version: sel.version + 1, bounds: null as Rect | null };
  out.bounds = computeBounds(out);
  return out;
}

/** Selection as a canvas whose alpha channel is the selection coverage. */
export function selectionCanvas(sel: PixelSelection): HTMLCanvasElement | OffscreenCanvas {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(sel.width, sel.height) : Object.assign(document.createElement('canvas'), { width: sel.width, height: sel.height });
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  const img = ctx.createImageData(sel.width, sel.height);
  for (let i = 0; i < sel.alpha.length; i++) {
    const j = i * 4;
    img.data[j] = img.data[j + 1] = img.data[j + 2] = 255;
    img.data[j + 3] = sel.alpha[i];
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Outline segments (pixel edges between selected and unselected) for marching ants, downsampled. */
export function selectionOutline(sel: PixelSelection, step = 2): string {
  const { width: w, height: h, alpha } = sel;
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && alpha[y * w + x] > 127;
  let d = '';
  for (let y = 0; y <= h; y += step)
    for (let x = 0; x <= w; x += step) {
      const a = inside(x, y);
      if (a !== inside(x - step, y)) d += `M${x} ${y}v${step}`;
      if (a !== inside(x, y - step)) d += `M${x} ${y}h${step}`;
    }
  return d;
}
