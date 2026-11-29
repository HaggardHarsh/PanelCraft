import { pressureResponse, type BrushSettings } from './tools';

export interface StrokePoint {
  /** Raster pixels. */
  x: number;
  y: number;
  pressure: number;
}

/** Small deterministic noise for textured brushes. */
function hash2(x: number, y: number) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

const dabCache = new Map<string, HTMLCanvasElement | OffscreenCanvas>();

/** A white-alpha brush tip of the given pixel diameter and hardness. */
function dab(diameter: number, hardness: number, kind: BrushSettings['kind']): HTMLCanvasElement | OffscreenCanvas {
  const d = Math.max(1, Math.round(diameter));
  const key = `${d}|${hardness.toFixed(2)}|${kind}`;
  let c = dabCache.get(key);
  if (c) return c;
  c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(d + 2, d + 2) : Object.assign(document.createElement('canvas'), { width: d + 2, height: d + 2 });
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  const r = d / 2;
  const cx = r + 1;
  if (kind === 'textured') {
    const img = ctx.createImageData(d + 2, d + 2);
    for (let y = 0; y < d + 2; y++)
      for (let x = 0; x < d + 2; x++) {
        const dist = Math.hypot(x - cx, y - cx) / r;
        if (dist > 1) continue;
        const edge = dist < hardness ? 1 : (1 - dist) / Math.max(0.01, 1 - hardness);
        const grain = hash2(x * 3, y * 7) > 0.45 ? 1 : 0.25;
        const i = (y * (d + 2) + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
        img.data[i + 3] = 255 * edge * grain;
      }
    ctx.putImageData(img, 0, 0);
  } else if (hardness >= 0.98 || d <= 2) {
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(cx, cx, r, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const g = ctx.createRadialGradient(cx, cx, 0, cx, cx, r);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(Math.max(0, Math.min(0.99, hardness)), 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, d + 2, d + 2);
  }
  if (dabCache.size > 256) dabCache.clear();
  dabCache.set(key, c);
  return c;
}

/**
 * Accumulates one stroke into a stroke buffer. The buffer holds coverage (white alpha) so that the
 * stroke's overall opacity is capped at `opacity` regardless of overlapping dabs.
 */
export class BrushStroke {
  readonly buffer: HTMLCanvasElement | OffscreenCanvas;
  private ctx: CanvasRenderingContext2D;
  private last: StrokePoint | null = null;
  private smoothed: StrokePoint | null = null;
  private carry = 0;
  bounds = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  private dirty = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };

  constructor(
    width: number,
    height: number,
    readonly settings: BrushSettings,
    /** Raster pixels per panel unit. */
    readonly pxPerUnit: number,
    readonly sizeOverride?: number,
  ) {
    this.buffer = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height });
    this.ctx = this.buffer.getContext('2d') as CanvasRenderingContext2D;
  }

  private diameter(p: number) {
    const base = (this.sizeOverride ?? this.settings.size) * this.pxPerUnit;
    return this.settings.pressureSize ? Math.max(1, base * pressureResponse(p, this.settings.pressureCurve)) : base;
  }

  private stamp(x: number, y: number, p: number) {
    const d = this.diameter(p);
    const tip = dab(d, this.settings.hardness, this.settings.kind);
    const a = this.settings.flow * (this.settings.pressureOpacity ? pressureResponse(p, this.settings.pressureCurve) : 1);
    this.ctx.globalAlpha = Math.max(0.01, Math.min(1, a));
    const w = tip.width;
    let ox = x - w / 2;
    let oy = y - w / 2;
    if (this.settings.kind === 'pencil') {
      // Slight jitter gives graphite a grainy edge.
      ox += (hash2(x, y) - 0.5) * 0.6;
      oy += (hash2(y, x) - 0.5) * 0.6;
    }
    this.ctx.drawImage(tip, ox, oy);
    const r = w / 2 + 1;
    const dd = this.dirty;
    dd.x0 = Math.min(dd.x0, x - r);
    dd.y0 = Math.min(dd.y0, y - r);
    dd.x1 = Math.max(dd.x1, x + r);
    dd.y1 = Math.max(dd.y1, y + r);
    const b = this.bounds;
    b.x0 = Math.min(b.x0, x - r);
    b.y0 = Math.min(b.y0, y - r);
    b.x1 = Math.max(b.x1, x + r);
    b.y1 = Math.max(b.y1, y + r);
  }

  /** Add a raw input point. Smoothing lags the pen position toward the input. */
  add(pt: StrokePoint) {
    const k = this.settings.smoothing;
    const sp = this.smoothed ? { x: this.smoothed.x + (pt.x - this.smoothed.x) * (1 - k * 0.85), y: this.smoothed.y + (pt.y - this.smoothed.y) * (1 - k * 0.85), pressure: pt.pressure } : pt;
    this.smoothed = sp;
    this.segmentTo(sp);
  }

  /** Catch the smoothed pen up to the final input point. */
  finish(pt?: StrokePoint) {
    if (pt && this.smoothed) for (let i = 0; i < 4; i++) this.add(pt);
    if (!this.last && this.smoothed) this.stamp(this.smoothed.x, this.smoothed.y, this.smoothed.pressure);
  }

  private segmentTo(p: StrokePoint) {
    if (!this.last) {
      this.stamp(p.x, p.y, p.pressure);
      this.last = p;
      return;
    }
    const a = this.last;
    const dist = Math.hypot(p.x - a.x, p.y - a.y);
    const step = Math.max(0.5, this.diameter((a.pressure + p.pressure) / 2) * this.settings.spacing);
    let t = (step - this.carry) / Math.max(dist, 1e-6);
    while (t <= 1) {
      this.stamp(a.x + (p.x - a.x) * t, a.y + (p.y - a.y) * t, a.pressure + (p.pressure - a.pressure) * t);
      t += step / Math.max(dist, 1e-6);
    }
    this.carry = (this.carry + dist) % step;
    this.last = p;
  }

  get rect() {
    const b = this.bounds;
    if (!Number.isFinite(b.x0)) return null;
    return { x: Math.floor(b.x0), y: Math.floor(b.y0), w: Math.ceil(b.x1 - b.x0), h: Math.ceil(b.y1 - b.y0) };
  }

  /**
   * Composite the stroke onto a layer surface.
   * erase: removes coverage; alphaLock: paints only where pixels exist; mask: optional selection alpha.
   */
  applyTo(target: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, color: string, opts: { erase?: boolean; alphaLock?: boolean; selection?: CanvasImageSource | null }) {
    const r = this.rect;
    if (!r) return;
    // Work only inside the stroke's bounding rectangle.
    const x = Math.max(0, r.x);
    const y = Math.max(0, r.y);
    const w = Math.min(this.buffer.width, r.x + r.w) - x;
    const h = Math.min(this.buffer.height, r.y + r.h) - y;
    if (w <= 0 || h <= 0) return;
    const tint = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
    const tc = tint.getContext('2d') as CanvasRenderingContext2D;
    tc.globalAlpha = this.settings.opacity;
    tc.drawImage(this.buffer, x, y, w, h, 0, 0, w, h);
    tc.globalAlpha = 1;
    if (opts.selection) {
      tc.globalCompositeOperation = 'destination-in';
      tc.drawImage(opts.selection, x, y, w, h, 0, 0, w, h);
    }
    if (!opts.erase) {
      tc.globalCompositeOperation = 'source-in';
      tc.fillStyle = color;
      tc.fillRect(0, 0, w, h);
    }
    target.save();
    target.globalCompositeOperation = opts.erase ? 'destination-out' : opts.alphaLock ? 'source-atop' : 'source-over';
    target.drawImage(tint, x, y);
    target.restore();
  }

  /** Dirty region since the last call (for incremental live previews). */
  takeDirty(): { x: number; y: number; w: number; h: number } | null {
    const b = this.dirty;
    this.dirty = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    if (!Number.isFinite(b.x0)) return null;
    return { x: Math.floor(b.x0), y: Math.floor(b.y0), w: Math.ceil(b.x1 - b.x0) + 1, h: Math.ceil(b.y1 - b.y0) + 1 };
  }
}

}
