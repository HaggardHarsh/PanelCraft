import type { Point } from '../domain/types';
import type { RasterSurface } from '../render/raster';
import type { PixelSelection } from './selection';

export type RetouchTool = 'warp' | 'smudge';

export interface RetouchSettings {
  tool: RetouchTool;
  radius: number;
  strength: number;
  alphaLock: boolean;
  selection: PixelSelection | null;
}

/** Sample each dab from an immutable neighborhood so reversing the drag is symmetric. */
function dab(surface: RasterSurface, end: Point, dx: number, dy: number, options: RetouchSettings) {
  const { radius, strength, tool, selection, alphaLock } = options;
  const x0 = Math.max(0, Math.floor(end.x - radius)),
    y0 = Math.max(0, Math.floor(end.y - radius));
  const x1 = Math.min(surface.width, Math.ceil(end.x + radius)),
    y1 = Math.min(surface.height, Math.ceil(end.y + radius));
  if (x1 <= x0 || y1 <= y0) return;
  const left = Math.max(0, Math.floor(x0 - Math.max(dx, 0)) - 1);
  const top = Math.max(0, Math.floor(y0 - Math.max(dy, 0)) - 1);
  const right = Math.min(surface.width, Math.ceil(x1 - Math.min(dx, 0)) + 1);
  const bottom = Math.min(surface.height, Math.ceil(y1 - Math.min(dy, 0)) + 1);
  const source = surface.ctx.getImageData(left, top, right - left, bottom - top);
  const output = surface.ctx.createImageData(x1 - x0, y1 - y0);
  const pixels = source.data;
  const stride = source.width;
  for (let y = y0; y < y1; y++) {
    const row = ((y - top) * stride + x0 - left) * 4;
    output.data.set(pixels.subarray(row, row + output.width * 4), (y - y0) * output.width * 4);
    for (let x = x0; x < x1; x++) {
      const dest = ((y - y0) * output.width + x - x0) * 4;
      const orig = ((y - top) * stride + x - left) * 4;
      const falloff = Math.max(0, 1 - ((x + 0.5 - end.x) ** 2 + (y + 0.5 - end.y) ** 2) / radius ** 2);
      const coverage = selection ? selection.alpha[y * selection.width + x] / 255 : 1;
      if (!falloff || !coverage || (alphaLock && !pixels[orig + 3])) continue;
      const weight = strength * falloff ** 2;
      const pull = tool === 'warp' ? weight : 1;
      const mix = tool === 'warp' ? coverage : coverage * weight;
      const sx = Math.max(0, Math.min(source.width - 1, x - left - dx * pull));
      const sy = Math.max(0, Math.min(source.height - 1, y - top - dy * pull));
      const ix = Math.floor(sx),
        iy = Math.floor(sy);
      const fx = sx - ix,
        fy = sy - iy;
      const a = 4 * (iy * stride + ix);
      const b = ix + 1 < stride ? a + 4 : a;
      const c = iy + 1 < source.height ? a + 4 * stride : a;
      const d = c + b - a;
      // Interpolate premultiplied colors so transparent edges retain their hue.
      const wa = (1 - fx) * (1 - fy) * mix * pixels[a + 3];
      const wb = fx * (1 - fy) * mix * pixels[b + 3];
      const wc = (1 - fx) * fy * mix * pixels[c + 3];
      const wd = fx * fy * mix * pixels[d + 3];
      const wo = (1 - mix) * pixels[orig + 3];
      const alpha = wa + wb + wc + wd + wo;
      output.data[dest + 3] = alphaLock ? pixels[orig + 3] : alpha;
      for (let ch = 0; ch < 3; ch++) {
        output.data[dest + ch] = alpha
          ? (wa * pixels[a + ch] + wb * pixels[b + ch] + wc * pixels[c + ch] + wd * pixels[d + ch] + wo * pixels[orig + ch]) / alpha
          : pixels[orig + ch];
      }
    }
  }
  surface.ctx.putImageData(output, x0, y0);
  surface.markRect({ x: x0, y: y0, w: output.width, h: output.height });
}

export function retouchSegment(surface: RasterSurface, from: Point, to: Point, options: RetouchSettings) {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  if (!distance || !options.strength) return;
  const steps = Math.ceil(distance / Math.max(1, options.radius / 3));
  const dx = (to.x - from.x) / steps,
    dy = (to.y - from.y) / steps;
  for (let i = 1; i <= steps; i++) dab(surface, { x: from.x + dx * i, y: from.y + dy * i }, dx, dy, options);
}
