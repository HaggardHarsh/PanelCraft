// Copy-on-write raster editing on sparse 256 × 256 tiles. Used by the brush engine, selections and fills.
import { MAX_RASTER_PX, TILE_SIZE, parseTileKey, tileKey, type Rect, type Tiles } from '../domain/types';
import { decodeTile, encodeTile, isEmptyTile } from './tiles';
import { sha256Hex } from '../persistence/hash';

export interface TileStoreLike {
  get(hash: string): Blob | undefined;
  add(hash: string, blob: Blob, persist?: 'new', bytes?: Uint8Array): void;
}

/** Decoded-tile cache shared by editors (bounded). */
const decoded = new Map<string, Uint8ClampedArray>();
const DECODED_LIMIT = 1024;

export async function readTile(store: TileStoreLike, hash: string): Promise<Uint8ClampedArray> {
  const hit = decoded.get(hash);
  if (hit) {
    decoded.delete(hash);
    decoded.set(hash, hit);
    return hit;
  }
  const blob = store.get(hash);
  if (!blob) throw new Error(`A painted tile (${hash.slice(0, 10)}…) is not available.`);
  const px = decodeTile(new Uint8Array(await blob.arrayBuffer()));
  decoded.set(hash, px);
  if (decoded.size > DECODED_LIMIT) decoded.delete(decoded.keys().next().value!);
  return px;
}

/**
 * A full-resolution editable surface for one layer of one panel, built from tiles.
 * Writes are tracked per tile; `commit` re-encodes only touched tiles (copy-on-write).
 */
export class RasterSurface {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  readonly ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  readonly touched = new Set<string>();
  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    if (width > MAX_RASTER_PX || height > MAX_RASTER_PX) throw new Error(`Raster surfaces are limited to ${MAX_RASTER_PX} × ${MAX_RASTER_PX} pixels.`);
    this.canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height });
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  }

  static async fromTiles(store: TileStoreLike, tiles: Tiles, width: number, height: number, mask = false, fill: 0 | 255 = 0): Promise<RasterSurface> {
    const s = new RasterSurface(width, height);
    if (mask && fill === 255) {
      s.ctx.fillStyle = '#fff';
      s.ctx.fillRect(0, 0, width, height);
    }
    for (const [k, h] of Object.entries(tiles)) {
      const [tx, ty] = parseTileKey(k);
      const px = await readTile(store, h);
      s.ctx.putImageData(new ImageData(new Uint8ClampedArray(px) as unknown as Uint8ClampedArray<ArrayBuffer>, TILE_SIZE, TILE_SIZE), tx * TILE_SIZE, ty * TILE_SIZE);
    }
    return s;
  }

  markRect(r: Rect) {
    const x0 = Math.max(0, Math.floor(r.x / TILE_SIZE));
    const y0 = Math.max(0, Math.floor(r.y / TILE_SIZE));
    const x1 = Math.min(Math.ceil(this.width / TILE_SIZE) - 1, Math.floor((r.x + r.w) / TILE_SIZE));
    const y1 = Math.min(Math.ceil(this.height / TILE_SIZE) - 1, Math.floor((r.y + r.h) / TILE_SIZE));
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) this.touched.add(tileKey(tx, ty));
  }
  markAll() {
    this.markRect({ x: 0, y: 0, w: this.width, h: this.height });
  }

  /**
   * Encode touched tiles and add them to the store. Returns a tile patch (`null` removes a tile).
   * For masks, fully white tiles on a white-filled mask are removed (and black on black).
   */
  async commit(store: TileStoreLike, previous: Tiles, mask = false, fill: 0 | 255 = 0): Promise<Record<string, string | null>> {
    const patch: Record<string, string | null> = {};
    for (const k of this.touched) {
      const [tx, ty] = parseTileKey(k);
      const img = this.ctx.getImageData(tx * TILE_SIZE, ty * TILE_SIZE, TILE_SIZE, TILE_SIZE);
      const px = img.data;
      if (mask) {
        // Store luminance in R/G/B with opaque alpha; drop tiles equal to the fill.
        let uniform = true;
        for (let i = 0; i < px.length; i += 4) {
          const v = Math.round((px[i] * px[i + 3]) / 255);
          px[i] = px[i + 1] = px[i + 2] = v;
          px[i + 3] = 255;
          if (v !== fill) uniform = false;
        }
        if (uniform) {
          if (previous[k]) patch[k] = null;
          continue;
        }
      } else if (isEmptyTile(px)) {
        if (previous[k]) patch[k] = null;
        continue;
      }
      const bytes = encodeTile(px);
      const hash = await sha256Hex(bytes);
      if (previous[k] === hash) continue;
      store.add(hash, new Blob([bytes as BlobPart], { type: 'application/x-panelcraft-tile' }), 'new', bytes);
      decoded.set(hash, new Uint8ClampedArray(px));
      patch[k] = hash;
    }
    this.touched.clear();
    return patch;
  }
}

/** Encode an arbitrary RGBA canvas region into tiles (used for "Edit as independent copy" and rasterize). */
export async function canvasToTiles(store: TileStoreLike, canvas: HTMLCanvasElement | OffscreenCanvas): Promise<Tiles> {
  const s = new RasterSurface(canvas.width, canvas.height);
  s.ctx.drawImage(canvas, 0, 0);
  s.markAll();
  const patch = await s.commit(store, {});
  return Object.fromEntries(Object.entries(patch).filter((e): e is [string, string] => e[1] !== null));
}
