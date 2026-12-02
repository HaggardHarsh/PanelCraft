// Shared Canvas 2D compositor. Runs in the render worker (OffscreenCanvas) and on the main thread.
// Order per layer: pixels → raster mask → effects (stroke, shadow behind) → clipping → opacity/blend.
import { TILE_SIZE, parseTileKey, type ID, type Rect } from '../domain/types';
import { applyAdjustment } from './adjust';
import type { LayoutBubble, PlanLayer, RenderPlan } from './plan';

export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

export interface CompositeResources {
  image(hash: string): CanvasImageSource | undefined;
  /** 256 × 256 straight-alpha tile. */
  tile(hash: string): CanvasImageSource | undefined;
  /** 256 × 256 alpha-only mask tile (alpha = stored luminance). */
  maskTile(hash: string): CanvasImageSource | undefined;
  createCanvas(w: number, h: number): AnyCanvas;
}

export interface CompositeOptions {
  /** Output pixels per panel unit. */
  scale: number;
  /** Panel-unit region to redraw; everything else in the target is left untouched. */
  rect?: Rect | null;
  /** Paper colour under all layers; null leaves transparency. */
  paper?: string | null;
  border?: boolean;
  /** Draw only top-level layers strictly below / above this layer's top-level ancestor. */
  below?: ID;
  above?: ID;
  /** Layers rendered as if hidden. */
  hide?: ID[];
}

export const INK = '#1d1a24';
export const PANEL_BORDER = 4;

interface PaintPreview { layerId: ID; canvas: AnyCanvas }

interface Env {
  paintPreview?: PaintPreview;
  res: CompositeResources;
  s: number;
  w: number;
  h: number;
  /** Device-pixel region being drawn. */
  clip: { x: number; y: number; w: number; h: number };
  hide: Set<ID>;
  density: number;
  pool: AnyCanvas[];
}

function borrow(env: Env): Ctx {
  const c = env.pool.pop() ?? env.res.createCanvas(env.w, env.h);
  if (c.width !== env.w || c.height !== env.h) {
    c.width = env.w;
    c.height = env.h;
  }
  const ctx = c.getContext('2d') as Ctx;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.clearRect(env.clip.x, env.clip.y, env.clip.w, env.clip.h);
  return ctx;
}
function giveBack(env: Env, ctx: Ctx) {
  env.pool.push(ctx.canvas as AnyCanvas);
}

function hasIsolation(l: PlanLayer): boolean {
  const fx = l.effects;
  return !!(l.mask?.enabled || fx.stroke?.enabled || fx.shadow?.enabled || fx.blur?.enabled || (l.content.t === 'group' && groupNeedsIsolation(l)));
}
function groupNeedsIsolation(g: PlanLayer): boolean {
  if (g.content.t !== 'group') return false;
  return g.opacity < 1 || g.blend !== 'normal' || g.content.children.some((c) => c.content.t === 'adjust' || c.clip || c.blend !== 'normal');
}

export function setPanelTransform(ctx: Ctx, s: number) {
  ctx.setTransform(s, 0, 0, s, 0, 0);
}

function drawContent(ctx: Ctx, l: PlanLayer, env: Env) {
  const c = l.content;
  const s = env.s;
  ctx.save();
  switch (c.t) {
    case 'images': {
      if (c.clipRect) {
        setPanelTransform(ctx, s);
        ctx.beginPath();
        ctx.rect(c.clipRect.x, c.clipRect.y, c.clipRect.w, c.clipRect.h);
        ctx.clip();
      }
      ctx.imageSmoothingQuality = 'high';
      for (const it of c.items) {
        const img = env.res.image(it.asset);
        if (!img) continue;
        const m = it.matrix;
        ctx.setTransform(s * m[0], s * m[1], s * m[2], s * m[3], s * m[4], s * m[5]);
        if (it.source) {
          const { x, y, w, h } = it.source;
          ctx.drawImage(img, x, y, w, h, x, y, w, h);
        } else ctx.drawImage(img, 0, 0, it.w, it.h);
      }
      break;
    }
    case 'tiles': {
      const k = s / env.density;
      const t = TILE_SIZE * k;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.imageSmoothingEnabled = k < 1;
      if (env.paintPreview?.layerId === l.id) {
        const preview = env.paintPreview.canvas;
        ctx.drawImage(preview, 0, 0, preview.width * k, preview.height * k);
        break;
      }
      for (const [key, hash] of Object.entries(c.tiles)) {
        const [tx, ty] = parseTileKey(key);
        const x = tx * t;
        const y = ty * t;
        if (x >= env.clip.x + env.clip.w || y >= env.clip.y + env.clip.h || x + t <= env.clip.x || y + t <= env.clip.y) continue;
        const img = env.res.tile(hash);
        if (img) ctx.drawImage(img, x, y, t, t);
      }
      break;
    }
    case 'shape': {
      setPanelTransform(ctx, s);
      const p = new Path2D(c.path);
      if (c.fill) {
        ctx.fillStyle = c.fill;
        ctx.fill(p);
      }
      if (c.stroke && c.strokeWidth > 0) {
        ctx.strokeStyle = c.stroke;
        ctx.lineWidth = c.strokeWidth;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke(p);
      }
      break;
    }
    case 'lettering':
      drawBubble(ctx, c.bubble, s);
      break;
    case 'missing': {
      setPanelTransform(ctx, s);
      const r = c.rect;
      ctx.fillStyle = '#fde8e6';
      ctx.strokeStyle = '#a8231b';
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 6]);
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      ctx.setLineDash([]);
      ctx.fillStyle = '#a8231b';
      ctx.font = '600 16px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(c.label, r.x + r.w / 2, r.y + r.h / 2);
      break;
    }
    case 'group':
      renderList(ctx, c.children, env);
      break;
    case 'adjust':
    case 'none':
      break;
  }
  ctx.restore();
}

export function drawBubble(ctx: Ctx, b: LayoutBubble, s: number) {
  ctx.save();
  setPanelTransform(ctx, s);
  if (b.rotation) {
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    ctx.translate(cx, cy);
    ctx.rotate((b.rotation * Math.PI) / 180);
    ctx.translate(-cx, -cy);
  }
  ctx.lineJoin = 'round';
  ctx.fillStyle = b.fill;
  ctx.strokeStyle = b.stroke;
  ctx.lineWidth = b.strokeWidth;
  if (b.dash) ctx.setLineDash(b.dash);
  const tail = b.tailPath ? new Path2D(b.tailPath) : null;
  if (tail) {
    ctx.fill(tail);
    ctx.stroke(tail);
  }
  for (const d of b.tailDots) {
    ctx.beginPath();
    ctx.ellipse(d.x, d.y, d.r, d.r * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  if (b.bodyPath) {
    const body = new Path2D(b.bodyPath);
    ctx.fill(body);
    ctx.stroke(body);
    if (tail) ctx.fill(tail);
  }
  ctx.setLineDash([]);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = b.font;
  if (b.textOutline) {
    ctx.strokeStyle = b.textOutline;
    ctx.lineWidth = Math.max(3, b.fontSize / 8);
    for (const l of b.lines) ctx.strokeText(l.text, l.x, l.y);
  }
  ctx.fillStyle = b.color;
  for (const l of b.lines) ctx.fillText(l.text, l.x, l.y);
  ctx.restore();
}

function applyMask(ctx: Ctx, l: PlanLayer, env: Env) {
  const m = l.mask;
  if (!m?.enabled) return;
  const k = env.s / env.density;
  const t = TILE_SIZE * k;
  const mask = borrow(env);
  if (m.fill === 255) {
    mask.fillStyle = '#000';
    mask.fillRect(env.clip.x, env.clip.y, env.clip.w, env.clip.h);
  }
  mask.imageSmoothingEnabled = k < 1;
  for (const [key, hash] of Object.entries(m.tiles)) {
    const [tx, ty] = parseTileKey(key);
    const img = env.res.maskTile(hash);
    mask.clearRect(tx * t, ty * t, t, t);
    if (img) mask.drawImage(img, tx * t, ty * t, t, t);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(mask.canvas, 0, 0);
  ctx.restore();
  giveBack(env, mask);
}

/** Effects drawn behind the layer (stroke, shadow) and blur on the layer itself. */
function applyEffects(src: Ctx, l: PlanLayer, env: Env): Ctx {
  const fx = l.effects;
  const s = env.s;
  let cur = src;
  if (fx.blur?.enabled && fx.blur.radius > 0) {
    const out = borrow(env);
    out.filter = `blur(${fx.blur.radius * s}px)`;
    out.drawImage(cur.canvas, 0, 0);
    out.filter = 'none';
    giveBack(env, cur);
    cur = out;
  }
  const behind: ((dst: Ctx) => void)[] = [];
  const tinted = (color: string): Ctx => {
    const t = borrow(env);
    t.drawImage(cur.canvas, 0, 0);
    t.globalCompositeOperation = 'source-in';
    t.fillStyle = color;
    t.fillRect(env.clip.x, env.clip.y, env.clip.w, env.clip.h);
    t.globalCompositeOperation = 'source-over';
    return t;
  };
  if (fx.shadow?.enabled) {
    const sh = fx.shadow;
    behind.push((dst) => {
      const t = tinted(sh.color);
      dst.save();
      dst.globalAlpha = sh.opacity;
      dst.filter = sh.blur > 0 ? `blur(${sh.blur * s}px)` : 'none';
      dst.drawImage(t.canvas, sh.dx * s, sh.dy * s);
      dst.restore();
      giveBack(env, t);
    });
  }
  if (fx.stroke?.enabled && fx.stroke.size > 0) {
    const st = fx.stroke;
    behind.push((dst) => {
      const t = tinted(st.color);
      const r = st.size * s;
      const steps = Math.max(12, Math.min(48, Math.round(r * 2)));
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        dst.drawImage(t.canvas, Math.cos(a) * r, Math.sin(a) * r);
      }
      for (let rr = r / 2; rr > 0.75; rr /= 2)
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          dst.drawImage(t.canvas, Math.cos(a) * rr, Math.sin(a) * rr);
        }
      giveBack(env, t);
    });
  }
  if (!behind.length) return cur;
  const out = borrow(env);
  for (const f of behind.reverse()) f(out);
  out.drawImage(cur.canvas, 0, 0);
  giveBack(env, cur);
  return out;
}

function adjustInPlace(ctx: Ctx, l: PlanLayer, env: Env, preserveFrom?: Ctx) {
  if (l.content.t !== 'adjust') return;
  const { x, y, w, h } = env.clip;
  if (w <= 0 || h <= 0) return;
  const orig = ctx.getImageData(x, y, w, h);
  const adj = new ImageData(new Uint8ClampedArray(orig.data), w, h);
  applyAdjustment(adj.data, l.content.adjust);
  const tmp = borrow(env);
  tmp.putImageData(adj, x, y);
  applyMask(tmp, l, env);
  if (preserveFrom) {
    tmp.globalCompositeOperation = 'destination-in';
    tmp.drawImage(preserveFrom.canvas, 0, 0);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = l.opacity;
  ctx.globalCompositeOperation = l.blend === 'normal' ? 'source-atop' : (l.blend as GlobalCompositeOperation);
  ctx.drawImage(tmp.canvas, 0, 0);
  ctx.restore();
  giveBack(env, tmp);
}

function renderIsolated(l: PlanLayer, env: Env): Ctx {
  const buf = borrow(env);
  drawContent(buf, l, env);
  applyMask(buf, l, env);
  return applyEffects(buf, l, env);
}

function renderList(target: Ctx, layers: PlanLayer[], env: Env) {
  let i = 0;
  while (i < layers.length) {
    const base = layers[i];
    let j = i + 1;
    const clips: PlanLayer[] = [];
    while (j < layers.length && layers[j].clip) clips.push(layers[j++]);
    i = j;
    if (!base.visible || env.hide.has(base.id) || base.opacity <= 0) continue;
    if (base.content.t === 'adjust') {
      adjustInPlace(target, base, env);
      continue;
    }
    const liveClips = clips.filter((c) => c.visible && !env.hide.has(c.id) && c.opacity > 0);
    if (!liveClips.length && !hasIsolation(base) && base.content.t !== 'group') {
      target.save();
      target.globalAlpha = base.opacity;
      target.globalCompositeOperation = base.blend as GlobalCompositeOperation;
      drawContent(target, base, env);
      target.restore();
      continue;
    }
    if (!liveClips.length && base.content.t === 'group' && !hasIsolation(base)) {
      drawContent(target, base, env);
      continue;
    }
    let buf = renderIsolated(base, env);
    if (liveClips.length) {
      const baseAlpha = borrow(env);
      baseAlpha.drawImage(buf.canvas, 0, 0);
      for (const c of liveClips) {
        if (c.content.t === 'adjust') {
          adjustInPlace(buf, c, env, baseAlpha);
          continue;
        }
        const cb = renderIsolated(c, env);
        buf.save();
        buf.globalAlpha = c.opacity;
        buf.globalCompositeOperation = c.blend === 'normal' ? 'source-atop' : (c.blend as GlobalCompositeOperation);
        buf.drawImage(cb.canvas, 0, 0);
        buf.restore();
        giveBack(env, cb);
      }
      if (liveClips.some((c) => c.blend !== 'normal')) {
        buf.globalCompositeOperation = 'destination-in';
        buf.drawImage(baseAlpha.canvas, 0, 0);
        buf.globalCompositeOperation = 'source-over';
      }
      giveBack(env, baseAlpha);
    }
    target.save();
    target.setTransform(1, 0, 0, 1, 0, 0);
    target.globalAlpha = base.opacity;
    target.globalCompositeOperation = base.blend as GlobalCompositeOperation;
    target.drawImage(buf.canvas, 0, 0);
    target.restore();
    giveBack(env, buf);
    buf = null as never;
  }
}

/** Composite a render plan into `ctx`, whose canvas is plan.width × plan.height × scale pixels. */
export function compositePlan(ctx: Ctx, plan: RenderPlan, res: CompositeResources, opts: CompositeOptions, pool: AnyCanvas[] = [], paintPreview?: PaintPreview) {
  const s = opts.scale;
  const w = Math.max(1, Math.round(plan.width * s));
  const h = Math.max(1, Math.round(plan.height * s));
  const r = opts.rect;
  const clip = r
    ? (() => {
        const x = Math.max(0, Math.floor(r.x * s));
        const y = Math.max(0, Math.floor(r.y * s));
        return { x, y, w: Math.min(w, Math.ceil((r.x + r.w) * s)) - x, h: Math.min(h, Math.ceil((r.y + r.h) * s)) - y };
      })()
    : { x: 0, y: 0, w, h };
  if (clip.w <= 0 || clip.h <= 0) return;
  const env: Env = { res, s, w, h, clip, hide: new Set(opts.hide ?? []), density: plan.density, pool, paintPreview };
  let layers = plan.layers;
  const split = opts.below ?? opts.above;
  if (split) {
    const idx = layers.findIndex((l) => l.id === split || (l.content.t === 'group' && containsId(l, split)));
    if (idx >= 0) layers = opts.below ? layers.slice(0, idx) : layers.slice(idx + 1);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath();
  ctx.rect(clip.x, clip.y, clip.w, clip.h);
  ctx.clip();
  ctx.clearRect(clip.x, clip.y, clip.w, clip.h);
  if (opts.paper && !opts.above) {
    ctx.fillStyle = opts.paper;
    ctx.fillRect(clip.x, clip.y, clip.w, clip.h);
  }
  renderList(ctx, layers, env);
  if (opts.border && !opts.below) {
    ctx.setTransform(s, 0, 0, s, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = INK;
    ctx.lineWidth = PANEL_BORDER;
    ctx.strokeRect(PANEL_BORDER / 2, PANEL_BORDER / 2, plan.width - PANEL_BORDER, plan.height - PANEL_BORDER);
  }
  ctx.restore();
}

function containsId(l: PlanLayer, id: ID): boolean {
  if (l.id === id) return true;
  return l.content.t === 'group' && l.content.children.some((c) => containsId(c, id));
}

// ---------- Dirty regions ----------

const effectPad = (l: PlanLayer) => {
  const fx = l.effects;
  let p = 2;
  if (fx.blur?.enabled) p += fx.blur.radius * 3;
  if (fx.stroke?.enabled) p += fx.stroke.size + 2;
  if (fx.shadow?.enabled) p += Math.max(Math.abs(fx.shadow.dx), Math.abs(fx.shadow.dy)) + fx.shadow.blur * 3;
  return p;
};

function pad(r: Rect | null, p: number): Rect | null {
  return r ? { x: r.x - p, y: r.y - p, w: r.w + 2 * p, h: r.h + 2 * p } : null;
}

function union(a: Rect | null, b: Rect | null): Rect | null {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

function tileDiffRect(a: Record<string, string>, b: Record<string, string>, density: number): Rect | null {
  let r: Rect | null = null;
  const t = TILE_SIZE / density;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)]))
    if (a[k] !== b[k]) {
      const [tx, ty] = parseTileKey(k);
      r = union(r, { x: tx * t, y: ty * t, w: t, h: t });
    }
  return r;
}

const sig = (l: PlanLayer) => JSON.stringify(l);

/**
 * Panel-unit rectangle that differs between two plans, `null` when nothing changed,
 * or `'full'` when a whole-panel redraw is required.
 */
export function planDiff(prev: RenderPlan, next: RenderPlan): Rect | null | 'full' {
  if (prev.height !== next.height || prev.width !== next.width || prev.density !== next.density) return 'full';
  if (JSON.stringify(prev.camera) !== JSON.stringify(next.camera)) return 'full';
  const a = prev.layers;
  const b = next.layers;
  if (a.length !== b.length || a.some((l, i) => l.id !== b[i].id)) return 'full';
  let dirty: Rect | null = null;
  for (let i = 0; i < a.length; i++) {
    if (sig(a[i]) === sig(b[i])) continue;
    const pa = a[i];
    const pb = b[i];
    if (pa.content.t === 'adjust' || pb.content.t === 'adjust') return 'full';
    if (JSON.stringify(pa.mask?.fill) !== JSON.stringify(pb.mask?.fill) || pa.blend !== pb.blend || pa.clip !== pb.clip) return 'full';
    const padBy = Math.max(effectPad(pa), effectPad(pb));
    const onlyTiles = pa.content.t === 'tiles' && pb.content.t === 'tiles' && JSON.stringify({ ...pa, content: 0, bounds: 0 }) === JSON.stringify({ ...pb, content: 0, bounds: 0 });
    if (onlyTiles) {
      dirty = union(dirty, pad(tileDiffRect((pa.content as { tiles: Record<string, string> }).tiles, (pb.content as { tiles: Record<string, string> }).tiles, next.density), padBy));
      continue;
    }
    const maskChanged = JSON.stringify(pa.mask) !== JSON.stringify(pb.mask);
    if (maskChanged && pa.mask && pb.mask && JSON.stringify({ ...pa, mask: 0 }) === JSON.stringify({ ...pb, mask: 0 })) {
      dirty = union(dirty, pad(tileDiffRect(pa.mask.tiles, pb.mask.tiles, next.density), padBy));
      continue;
    }
    if (!pa.bounds && !pb.bounds && pa.content.t === 'none' && pb.content.t === 'none') continue;
    if ((pa.content.t === 'tiles' || pb.content.t === 'tiles' || maskChanged) && !(pa.bounds && pb.bounds)) return 'full';
    if (!pa.bounds && !pb.bounds) {
      if (pa.content.t === 'none' || pb.content.t === 'none') {
        dirty = union(dirty, pad(pa.bounds ?? pb.bounds, padBy));
        continue;
      }
      return 'full';
    }
    dirty = union(dirty, pad(union(pa.bounds, pb.bounds), padBy));
  }
  // Clipped layers above a changed base depend on it: widen to the full base when present.
  return dirty;
}
