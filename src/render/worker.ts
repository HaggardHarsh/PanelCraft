/// <reference lib="webworker" />
// Render worker: decodes images and tiles, keeps bounded caches, composites plans on OffscreenCanvas,
// and reuses the previous surface per key to redraw only dirty regions.
import { inflateSync } from 'fflate';
import { TILE_SIZE } from '../domain/types';
import { compositePlan, planDiff, type CompositeOptions, type CompositeResources } from './compositor';
import type { RenderPlan } from './plan';

declare const self: DedicatedWorkerGlobalScope;

export type WorkerIn =
  | { type: 'fonts'; fonts: { family: string; url: string; weight: string; style: string }[] }
  | { type: 'blobs'; items: { hash: string; blob?: Blob; bitmap?: ImageBitmap; kind: 'image' | 'tile' }[] }
  | { type: 'render'; id: number; key: string | null; plan: RenderPlan; opts: CompositeOptions }
  | { type: 'drop'; key: string };

export type WorkerOut =
  | { type: 'rendered'; id: number; bitmap: ImageBitmap; dirty: 'full' | 'partial' | 'none' }
  | { type: 'need'; id: number; hashes: string[] }
  | { type: 'error'; id: number; message: string }
  | { type: 'fontsReady' };

/** Least-recently-used cache bounded by approximate decoded bytes. */
class Lru<V> {
  private map = new Map<string, { v: V; bytes: number }>();
  private total = 0;
  constructor(
    private budget: number,
    private onEvict: (v: V) => void = () => {},
  ) {}
  get(k: string): V | undefined {
    const e = this.map.get(k);
    if (!e) return undefined;
    this.map.delete(k);
    this.map.set(k, e);
    return e.v;
  }
  has(k: string) {
    return this.map.has(k);
  }
  set(k: string, v: V, bytes: number) {
    const old = this.map.get(k);
    if (old) {
      this.total -= old.bytes;
      this.map.delete(k);
    }
    this.map.set(k, { v, bytes });
    this.total += bytes;
    for (const [key, e] of this.map) {
      if (this.total <= this.budget || this.map.size <= 1) break;
      this.map.delete(key);
      this.total -= e.bytes;
      this.onEvict(e.v);
    }
  }
}

const close = (b: ImageBitmap | OffscreenCanvas) => 'close' in b && b.close();
const images = new Lru<ImageBitmap>(384 * 2 ** 20, close);
const tiles = new Lru<OffscreenCanvas>(192 * 2 ** 20);
const maskTiles = new Lru<OffscreenCanvas>(64 * 2 ** 20);
const tileBytes = new Map<string, Uint8Array>();
const tileByteLru = new Lru<string>(96 * 2 ** 20, (h) => tileBytes.delete(h));
const pendingImages = new Map<string, Promise<void>>();
const imageBlobs = new Lru<Blob>(256 * 2 ** 20);
const surfaces = new Map<string, { canvas: OffscreenCanvas; plan: RenderPlan; scale: number; at: number }>();

function decodeTileBytes(bytes: Uint8Array): Uint8ClampedArray {
  const raw = inflateSync(bytes.subarray(4), { out: new Uint8Array(TILE_SIZE * TILE_SIZE * 4) });
  return new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.byteLength);
}

function tileCanvas(hash: string, mask: boolean): OffscreenCanvas | undefined {
  const cache = mask ? maskTiles : tiles;
  const hit = cache.get(hash);
  if (hit) return hit;
  const bytes = tileBytes.get(hash);
  if (!bytes) return undefined;
  tileByteLru.get(hash);
  const px = decodeTileBytes(bytes);
  if (mask) for (let i = 0; i < px.length; i += 4) px[i + 3] = px[i];
  const c = new OffscreenCanvas(TILE_SIZE, TILE_SIZE);
  c.getContext('2d')!.putImageData(new ImageData(px as unknown as Uint8ClampedArray<ArrayBuffer>, TILE_SIZE, TILE_SIZE), 0, 0);
  cache.set(hash, c, TILE_SIZE * TILE_SIZE * 4);
  return c;
}

const res: CompositeResources = {
  image: (h) => images.get(h),
  tile: (h) => tileCanvas(h, false),
  maskTile: (h) => tileCanvas(h, true),
  createCanvas: (w, h) => new OffscreenCanvas(w, h),
};

async function ensureImage(hash: string) {
  if (images.has(hash)) return;
  const blob = imageBlobs.get(hash);
  if (!blob) return;
  let p = pendingImages.get(hash);
  if (!p) {
    p = createImageBitmap(blob)
      .then((bmp) => images.set(hash, bmp, bmp.width * bmp.height * 4))
      .finally(() => pendingImages.delete(hash));
    pendingImages.set(hash, p);
  }
  await p;
}

const pool: OffscreenCanvas[] = [];
let fontsReady: Promise<void> = Promise.resolve();

self.onmessage = async (e: MessageEvent<WorkerIn>) => {
  const m = e.data;
  if (m.type === 'fonts') {
    fontsReady = (async () => {
      await Promise.all(
        m.fonts.map(async (f) => {
          const face = new FontFace(f.family, `url(${f.url})`, { weight: f.weight, style: f.style });
          self.fonts.add(await face.load());
        }),
      );
      self.postMessage({ type: 'fontsReady' } satisfies WorkerOut);
    })();
    return;
  }
  if (m.type === 'blobs') {
    for (const it of m.items) {
      if (it.kind === 'tile' && it.blob) {
        const bytes = new Uint8Array(await it.blob.arrayBuffer());
        tileBytes.set(it.hash, bytes);
        tileByteLru.set(it.hash, it.hash, bytes.length);
      } else if (it.bitmap) images.set(it.hash, it.bitmap, it.bitmap.width * it.bitmap.height * 4);
      else if (it.blob) imageBlobs.set(it.hash, it.blob, it.blob.size);
    }
    return;
  }
  if (m.type === 'drop') {
    surfaces.delete(m.key);
    return;
  }
  const { id, plan, opts, key } = m;
  try {
    await fontsReady;
    const missing: string[] = [];
    await Promise.all(plan.assets.map((h) => ensureImage(h)));
    for (const h of plan.assets) if (!images.has(h)) missing.push(h);
    for (const h of plan.tiles) if (!tileBytes.has(h) && !tiles.has(h) && !maskTiles.has(h)) missing.push(h);
    if (missing.length) {
      self.postMessage({ type: 'need', id, hashes: missing } satisfies WorkerOut);
      return;
    }
    const w = Math.max(1, Math.round(plan.width * opts.scale));
    const h = Math.max(1, Math.round(plan.height * opts.scale));
    let surface = key ? surfaces.get(key) : undefined;
    let dirty: 'full' | 'partial' | 'none' = 'full';
    if (surface && surface.scale === opts.scale && surface.canvas.width === w && surface.canvas.height === h && !opts.rect && !opts.below && !opts.above && !opts.hide?.length) {
      const d = planDiff(surface.plan, plan);
      if (d === null) dirty = 'none';
      else if (d !== 'full') {
        dirty = 'partial';
        compositePlan(surface.canvas.getContext('2d')!, plan, res, { ...opts, rect: d }, pool);
      }
      if (d === 'full') compositePlan(surface.canvas.getContext('2d')!, plan, res, opts, pool);
    } else {
      surface = { canvas: new OffscreenCanvas(w, h), plan, scale: opts.scale, at: Date.now() };
      compositePlan(surface.canvas.getContext('2d')!, plan, res, opts, pool);
    }
    surface.plan = plan;
    surface.at = Date.now();
    if (key) {
      surfaces.set(key, surface);
      if (surfaces.size > 48) {
        const oldest = [...surfaces.entries()].sort((a, b) => a[1].at - b[1].at)[0];
        surfaces.delete(oldest[0]);
      }
    }
    if (pool.length > 12) pool.length = 12;
    const bitmap = await createImageBitmap(surface.canvas);
    self.postMessage({ type: 'rendered', id, bitmap, dirty } satisfies WorkerOut, [bitmap]);
  } catch (err) {
    self.postMessage({ type: 'error', id, message: err instanceof Error ? err.message : String(err) } satisfies WorkerOut);
  }
};
