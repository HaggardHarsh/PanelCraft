import type { Adjustment } from '../domain/types';

/** Build a 256-entry lookup table for per-channel adjustments; null for hue/saturation. */
export function adjustmentLut(a: Adjustment): Uint8ClampedArray | null {
  const lut = new Uint8ClampedArray(256);
  switch (a.type) {
    case 'brightnessContrast': {
      const b = a.brightness * 1.5;
      const c = a.contrast;
      const k = c >= 0 ? 1 / Math.max(0.01, 1 - c / 100) : 1 + c / 100;
      for (let i = 0; i < 256; i++) lut[i] = (i + b - 127.5) * k + 127.5;
      return lut;
    }
    case 'levels': {
      const span = Math.max(1, a.inWhite - a.inBlack);
      for (let i = 0; i < 256; i++) {
        const t = Math.min(1, Math.max(0, (i - a.inBlack) / span)) ** (1 / a.gamma);
        lut[i] = a.outBlack + t * (a.outWhite - a.outBlack);
      }
      return lut;
    }
    case 'curves': {
      const pts = [...a.points].sort((p, q) => p[0] - q[0]);
      // Monotone cubic (Fritsch–Carlson) interpolation through the control points.
      const n = pts.length;
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const d: number[] = [];
      const m: number[] = [];
      for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / Math.max(1e-6, xs[i + 1] - xs[i]));
      m.push(d[0] ?? 0);
      for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
      m.push(d[n - 2] ?? 0);
      for (let i = 0; i < n - 1; i++) {
        if (d[i] === 0) {
          m[i] = m[i + 1] = 0;
          continue;
        }
        const a2 = m[i] / d[i];
        const b2 = m[i + 1] / d[i];
        const h = Math.hypot(a2, b2);
        if (h > 3) {
          m[i] = (3 / h) * a2 * d[i];
          m[i + 1] = (3 / h) * b2 * d[i];
        }
      }
      for (let x = 0; x < 256; x++) {
        if (x <= xs[0]) lut[x] = ys[0];
        else if (x >= xs[n - 1]) lut[x] = ys[n - 1];
        else {
          let i = 0;
          while (x > xs[i + 1]) i++;
          const h = xs[i + 1] - xs[i];
          const t = (x - xs[i]) / h;
          const t2 = t * t;
          const t3 = t2 * t;
          lut[x] = (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
        }
      }
      return lut;
    }
    case 'hueSaturation':
      return null;
  }
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h /= 6;
  return [h, s, l];
}

function hue2rgb(p: number, q: number, t: number) {
  if (t < 0) t += 1;
  if (t > 1) t -= 1;
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 1 / 2) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue2rgb(p, q, h + 1 / 3) * 255, hue2rgb(p, q, h) * 255, hue2rgb(p, q, h - 1 / 3) * 255];
}

/** Apply an adjustment in place to straight-alpha RGBA pixels. Alpha is preserved. */
export function applyAdjustment(px: Uint8ClampedArray, a: Adjustment) {
  const lut = adjustmentLut(a);
  if (lut) {
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] === 0) continue;
      px[i] = lut[px[i]];
      px[i + 1] = lut[px[i + 1]];
      px[i + 2] = lut[px[i + 2]];
    }
    return;
  }
  if (a.type !== 'hueSaturation') return;
  const dh = a.hue / 360;
  const ds = a.saturation / 100;
  const dl = a.lightness / 100;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    let [h, s, l] = rgbToHsl(px[i], px[i + 1], px[i + 2]);
    h = (h + dh + 1) % 1;
    s = Math.min(1, Math.max(0, ds >= 0 ? s + (1 - s) * ds : s * (1 + ds)));
    l = Math.min(1, Math.max(0, dl >= 0 ? l + (1 - l) * dl : l * (1 + dl)));
    const [r, g, b] = hslToRgb(h, s, l);
    px[i] = r;
    px[i + 1] = g;
    px[i + 2] = b;
  }
}
