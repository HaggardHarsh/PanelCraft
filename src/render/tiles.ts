import { deflateSync, inflateSync } from 'fflate';
import { TILE_SIZE } from '../domain/types';

const MAGIC = [0x50, 0x43, 0x54, 0x31]; // "PCT1"
export const TILE_BYTES = TILE_SIZE * TILE_SIZE * 4;
export const TILE_MIME = 'application/x-panelcraft-tile';

/** Encode straight-alpha RGBA tile pixels as a deterministic `.pct` blob payload. */
export function encodeTile(rgba: Uint8ClampedArray | Uint8Array): Uint8Array {
  if (rgba.length !== TILE_BYTES) throw new Error('Tile must be 256 × 256 RGBA.');
  const body = deflateSync(rgba instanceof Uint8Array ? rgba : new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength), { level: 1 });
  const out = new Uint8Array(4 + body.length);
  out.set(MAGIC, 0);
  out.set(body, 4);
  return out;
}

export function decodeTile(bytes: Uint8Array): Uint8ClampedArray {
  if (bytes.length < 5 || MAGIC.some((m, i) => bytes[i] !== m)) throw new Error('Not a PanelCraft tile.');
  const raw = inflateSync(bytes.subarray(4), { out: new Uint8Array(TILE_BYTES) });
  if (raw.length !== TILE_BYTES) throw new Error('Tile has the wrong size.');
  return new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.byteLength);
}

/** True when every pixel is fully transparent (such tiles are dropped instead of stored). */
export function isEmptyTile(rgba: Uint8ClampedArray): boolean {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 0) return false;
  return true;
}
