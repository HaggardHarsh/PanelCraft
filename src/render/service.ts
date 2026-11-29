import { decodeTile } from './tiles';
import { compositePlan, type AnyCanvas, type CompositeOptions, type CompositeResources } from './compositor';
import type { RenderPlan, TextMetrics } from './plan';
import type { WorkerIn, WorkerOut } from './worker';
import { TILE_SIZE } from '../domain/types';

export interface BlobSource {
  get(hash: string): Blob | undefined;
}

/** Text metrics measured with the bundled fonts through Canvas 2D. Shared by every renderer. */
export function canvasMetrics(): TextMetrics {
  const ctx = document.createElement('canvas').getContext('2d')!;
  const cache = new Map<string, number>();
  return {
    measure(text, size, font) {
      const f = font ?? `700 ${size}px "Comic Neue"`;
      const k = `${f}|${text}`;
      let v = cache.get(k);
      if (v === undefined) {
        ctx.font = f;
        v = ctx.measureText(text).width;
        if (cache.size > 20000) cache.clear();
        cache.set(k, v);
      }
      return v;
    },
  };
}

let sharedMetrics: TextMetrics | null = null;
export const metrics = () => (sharedMetrics ??= canvasMetrics());

/** Main-thread resources (used for exports and when workers are unavailable). */
export class MainThreadResources implements CompositeResources {
  private images = new Map<string, Promise<ImageBitmap | HTMLImageElement>>();
  private ready = new Map<string, ImageBitmap | HTMLImageElement>();
  private tiles = new Map<string, HTMLCanvasElement>();
  private masks = new Map<string, HTMLCanvasElement>();
  private tileBytes = new Map<string, Uint8Array>();
  constructor(private source: BlobSource) {}

  async load(plan: RenderPlan) {
    await Promise.all([...plan.assets.map((h) => this.loadImage(h)), ...plan.tiles.map((h) => this.loadTile(h))]);
  }
  async loadImage(hash: string) {
    if (this.ready.has(hash)) return;
    let p = this.images.get(hash);
    if (!p) {
      const blob = this.source.get(hash);
      if (!blob) throw new Error(`Artwork ${hash.slice(0, 10)}… is not available.`);
      p = (async () => {
        if (blob.type === 'image/svg+xml') {
          const url = URL.createObjectURL(blob);
          try {
            const img = new Image();
            img.src = url;
            await img.decode();
            // Rasterize vector art oversampled (up to 3×, ≤ 5 MP) so close-ups and print stay crisp.
            const w = img.naturalWidth || 1;
            const h = img.naturalHeight || 1;
            const k = Math.max(1, Math.min(3, Math.sqrt(5e6 / (w * h))));
            const c = this.createCanvas(Math.round(w * k), Math.round(h * k));
            (c.getContext('2d') as CanvasRenderingContext2D).drawImage(img, 0, 0, c.width, c.height);
            return createImageBitmap(c);
          } finally {
            URL.revokeObjectURL(url);
          }
        }
        return createImageBitmap(blob);
      })();
      this.images.set(hash, p);
    }
    this.ready.set(hash, await p);
  }
  async loadTile(hash: string) {
    if (this.tileBytes.has(hash)) return;
    const blob = this.source.get(hash);
    if (!blob) throw new Error(`A painted tile (${hash.slice(0, 10)}…) is not available.`);
    this.tileBytes.set(hash, new Uint8Array(await blob.arrayBuffer()));
  }
  image(hash: string) {
    return this.ready.get(hash);
  }
  private tileCanvas(hash: string, mask: boolean) {
    const cache = mask ? this.masks : this.tiles;
    let c = cache.get(hash);
    if (c) return c;
    const bytes = this.tileBytes.get(hash);
    if (!bytes) return undefined;
    const px = decodeTile(bytes);
    if (mask) for (let i = 0; i < px.length; i += 4) px[i + 3] = px[i];
    c = document.createElement('canvas');
    c.width = c.height = TILE_SIZE;
    c.getContext('2d')!.putImageData(new ImageData(px as unknown as Uint8ClampedArray<ArrayBuffer>, TILE_SIZE, TILE_SIZE), 0, 0);
    cache.set(hash, c);
    if (cache.size > 2048) cache.delete(cache.keys().next().value!);
    return c;
  }
  tile(hash: string) {
    return this.tileCanvas(hash, false);
  }
  maskTile(hash: string) {
    return this.tileCanvas(hash, true);
  }
  createCanvas(w: number, h: number): AnyCanvas {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
}

const FONT_FACES: { family: string; weight: string; style: string; url: string }[] = [];
export function registerWorkerFont(family: string, weight: string, style: string, url: string) {
  FONT_FACES.push({ family, weight, style, url });
}

/** Renders plans in a worker with a dirty-region surface cache; falls back to the main thread. */
export class RenderService {
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, { resolve: (b: ImageBitmap) => void; reject: (e: Error) => void; msg: WorkerIn & { type: 'render' }; retries: number }>();
  private sent = new Set<string>();
  private main: MainThreadResources;
  private queue: Promise<unknown> = Promise.resolve();
  stats = { renders: 0, partial: 0, skipped: 0, lastMs: 0 };

  constructor(private source: BlobSource) {
    this.main = new MainThreadResources(source);
    if (typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
        this.worker.onmessage = (e: MessageEvent<WorkerOut>) => this.onMessage(e.data);
        this.worker.onerror = () => this.disableWorker();
        this.worker.postMessage({ type: 'fonts', fonts: FONT_FACES } satisfies WorkerIn);
      } catch {
        this.worker = null;
      }
    }
  }

  private disableWorker() {
    this.worker?.terminate();
    this.worker = null;
    for (const [id, p] of this.pending) {
      this.pending.delete(id);
      this.renderMain(p.msg.plan, p.msg.opts).then(p.resolve, p.reject);
    }
  }

  private onMessage(m: WorkerOut) {
    if (m.type === 'fontsReady') return;
    const p = this.pending.get(m.id);
    if (!p) {
      if (m.type === 'rendered') m.bitmap.close();
      return;
    }
    if (m.type === 'rendered') {
      this.pending.delete(m.id);
      this.stats.renders++;
      if (m.dirty === 'partial') this.stats.partial++;
      if (m.dirty === 'none') this.stats.skipped++;
      p.resolve(m.bitmap);
    } else if (m.type === 'need') {
      const items: Extract<WorkerIn, { type: 'blobs' }>['items'] = [];
      const missing: string[] = [];
      for (const h of m.hashes) {
        const blob = this.source.get(h);
        if (!blob) missing.push(h);
        else items.push({ hash: h, blob, kind: blob.type === 'application/x-panelcraft-tile' ? 'tile' : 'image' });
      }
      if (missing.length || p.retries > 2) {
        this.pending.delete(m.id);
        // SVG artwork cannot be decoded in all workers; render this frame on the main thread.
        this.renderMain(p.msg.plan, p.msg.opts).then(p.resolve, p.reject);
        return;
      }
      p.retries++;
      for (const it of items) this.sent.add(it.hash);
      void this.sendBlobs(items).then(() => this.worker?.postMessage(p.msg));
    } else {
      this.pending.delete(m.id);
      p.reject(new Error(m.message));
    }
  }

  private async sendBlobs(items: Extract<WorkerIn, { type: 'blobs' }>['items']) {
    // Workers cannot decode SVG blobs with createImageBitmap; rasterize them here first.
    const out: typeof items = [];
    const transfer: Transferable[] = [];
    for (const it of items) {
      if (it.kind === 'image' && it.blob?.type === 'image/svg+xml') {
        await this.main.loadImage(it.hash);
        const bmp = await createImageBitmap(this.main.image(it.hash)!);
        out.push({ hash: it.hash, bitmap: bmp, kind: 'image' });
        transfer.push(bmp);
      } else out.push(it);
    }
    this.worker?.postMessage({ type: 'blobs', items: out } satisfies WorkerIn, transfer);
  }

  async renderMain(plan: RenderPlan, opts: CompositeOptions): Promise<ImageBitmap> {
    const t0 = performance.now();
    await this.main.load(plan);
    const c = this.main.createCanvas(Math.max(1, Math.round(plan.width * opts.scale)), Math.max(1, Math.round(plan.height * opts.scale)));
    compositePlan(c.getContext('2d') as CanvasRenderingContext2D, plan, this.main, opts);
    this.stats.lastMs = performance.now() - t0;
    this.stats.renders++;
    return createImageBitmap(c);
  }

  /** Render a plan. `key` enables incremental redraw for repeated renders of the same view. */
  render(plan: RenderPlan, opts: CompositeOptions, key: string | null = null): Promise<ImageBitmap> {
    if (!this.worker) {
      const job = this.queue.then(() => this.renderMain(plan, opts));
      this.queue = job.catch(() => {});
      return job;
    }
    const id = ++this.seq;
    const msg = { type: 'render' as const, id, key, plan, opts };
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, msg, retries: 0 });
      this.worker!.postMessage(msg);
    });
  }

  drop(key: string) {
    this.worker?.postMessage({ type: 'drop', key } satisfies WorkerIn);
  }

  /** Main-thread resources for synchronous compositing (exports, PSD). */
  get resources() {
    return this.main;
  }
}
