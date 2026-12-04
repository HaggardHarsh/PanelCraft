import { resolvePanel, type ResolvedBubble, type ResolvedPanel } from '../domain/resolve';
import {
  PANEL_WIDTH,
  SCENE_HEIGHT,
  SCENE_WIDTH,
  TILE_SIZE,
  parseTileKey,
  type Adjustment,
  type AssetHash,
  type AssetMeta,
  type BlendMode,
  type Effects,
  type ID,
  type Layer,
  type LayerKind,
  type Point,
  type Project,
  type RasterMask,
  type Rect,
  type ShapeData,
  type Tiles,
} from '../domain/types';

export const LEGACY_FONT_SIZES = [24, 22, 20, 18];
/** Minimum readable lettering size in panel units. */
export const MIN_FONT_SIZE = 18;
const PAD = 16;
const MARGIN = 8;

export interface TextMetrics {
  /** Width of `text` in panel units at `size` using the CSS `font` (family/weight/style). */
  measure(text: string, size: number, font?: string): number;
}

/** Affine matrix [a b c d e f] mapping local -> panel units. */
export type Matrix = [number, number, number, number, number, number];
export const mul = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
export const translate = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];
export const scaleM = (sx: number, sy: number): Matrix => [sx, 0, 0, sy, 0, 0];
export const rotateM = (deg: number): Matrix => {
  const r = (deg * Math.PI) / 180;
  return [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0];
};
export const applyMatrix = (m: Matrix, p: Point): Point => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });
export function invert(m: Matrix): Matrix {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-12;
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
}
function boundsOf(m: Matrix, w: number, h: number): Rect {
  const pts = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: 0, y: h },
    { x: w, y: h },
  ].map((p) => applyMatrix(m, p));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}
export function unionRect(a: Rect | null, b: Rect | null): Rect | null {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}
export const intersects = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export interface Camera {
  s: number;
  ox: number;
  oy: number;
}

const ZOOM = { wide: 1, medium: 1.6, close: 2.4 } as const;

export function computeCamera(r: ResolvedPanel): Camera {
  const H = r.panel.height;
  const base = Math.max(PANEL_WIDTH / SCENE_WIDTH, H / SCENE_HEIGHT);
  const s = base * ZOOM[r.panel.framing];
  let fx = SCENE_WIDTH / 2;
  let fy = SCENE_HEIGHT / 2;
  if (r.characters.length) {
    const headRise = r.panel.framing === 'close' ? 385 : r.panel.framing === 'medium' ? 330 : 200;
    fx = r.characters.reduce((a, c) => a + c.instance.x, 0) / r.characters.length;
    fy = r.characters.reduce((a, c) => a + c.instance.y - headRise * c.instance.scale, 0) / r.characters.length;
  }
  const looseProp = r.props.find((x) => x.drawn && x.holder === null);
  if (r.panel.framing === 'close' && looseProp) {
    fx = looseProp.placement.x;
    fy = looseProp.placement.y;
  }
  const vw = PANEL_WIDTH / s;
  const vh = H / s;
  const clamp = (v: number, lo: number, hi: number) => (hi < lo ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));
  return { s, ox: clamp(fx - vw / 2, 0, SCENE_WIDTH - vw), oy: clamp(fy - vh / 2, 0, SCENE_HEIGHT - vh) };
}

export function cameraMatrix(c: Camera): Matrix {
  return mul(scaleM(c.s, c.s), translate(-c.ox, -c.oy));
}

// ---------- Plan types ----------

export interface PlanImage {
  asset: AssetHash;
  matrix: Matrix;
  w: number;
  h: number;
  source?: Rect;
  role: 'background' | 'body' | 'head' | 'figure' | 'prop' | 'image';
}

/** Standing height, in scene units, that character art is drawn at when Scale is 1. */
export const FIGURE_HEIGHT = 470;

/**
 * Scene units per image pixel for figure art. Approved AI art records it; AI art approved before that
 * (an un-normalised draft image, often 2000+ px tall) is sized from its height so it stands like other figures.
 */
export function figureUnit(art: { unit?: number; feet: Point }, asset: AssetMeta): number {
  if (art.unit) return art.unit;
  if (asset.role === 'draft' && art.feet.y > FIGURE_HEIGHT * 1.5) return FIGURE_HEIGHT / art.feet.y;
  return 1;
}

export function figureBounds(items: PlanImage[]): Rect {
  const [first, ...rest] = items;
  const bounds = boundsOf(first.matrix, first.w, first.h);
  return rest.reduce((rect, item) => unionRect(rect, boundsOf(item.matrix, item.w, item.h))!, bounds);
}

export function orientCrop(crop: Rect, mirrored: boolean): Rect {
  return mirrored ? { ...crop, x: 1 - crop.x - crop.w } : crop;
}

export interface LayoutBubble {
  bubbleId: ID;
  lineId: ID;
  kind: ResolvedBubble['bubble']['kind'];
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  bodyPath: string | null;
  tailPath: string | null;
  tailDots: { x: number; y: number; r: number }[];
  dash: number[] | null;
  fill: string;
  stroke: string;
  strokeWidth: number;
  font: string;
  fontSize: number;
  lineHeight: number;
  color: string;
  textOutline: string | null;
  lines: { text: string; x: number; y: number }[];
  overflow: boolean;
  overflowReason?: string;
}

export type PlanContent =
  | { t: 'images'; items: PlanImage[]; clipRect: Rect | null }
  | { t: 'tiles'; tiles: Tiles }
  | { t: 'shape'; path: string; fill: string | null; stroke: string | null; strokeWidth: number }
  | { t: 'lettering'; bubble: LayoutBubble }
  | { t: 'adjust'; adjust: Adjustment }
  | { t: 'missing'; rect: Rect; label: string }
  | { t: 'group'; children: PlanLayer[] }
  | { t: 'none' };

export interface PlanLayer {
  id: ID;
  name: string;
  kind: LayerKind;
  visible: boolean;
  opacity: number;
  blend: BlendMode;
  clip: boolean;
  mask: RasterMask | null;
  effects: Effects;
  content: PlanContent;
  /** Panel-unit bounds of the content, null when unbounded (tiles, adjustments) or empty. */
  bounds: Rect | null;
  instanceId?: ID;
  bubbleId?: ID;
  propId?: ID;
}

export interface HitBox {
  kind: 'character' | 'prop' | 'bubble' | 'image' | 'shape' | 'background';
  id: ID;
  layerId: ID;
  rect: Rect;
}

export interface RenderPlan {
  panelId: ID;
  width: number;
  height: number;
  density: number;
  camera: Camera;
  layers: PlanLayer[];
  bubbles: LayoutBubble[];
  hits: HitBox[];
  missing: { instanceId: ID; reason: string }[];
  /** All blob hashes the plan needs (images and tiles). */
  assets: AssetHash[];
  tiles: AssetHash[];
}

// ---------- Lettering ----------

export function wrapText(text: string, maxWidth: number, size: number, m: TextMetrics, font?: string): { lines: string[]; fits: boolean } {
  const lines: string[] = [];
  let fits = true;
  for (const para of text.split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    let cur = '';
    for (const w of words) {
      const trial = cur ? `${cur} ${w}` : w;
      if (m.measure(trial, size, font) <= maxWidth) cur = trial;
      else {
        if (cur) lines.push(cur);
        cur = w;
        if (m.measure(w, size, font) > maxWidth) fits = false;
      }
    }
    lines.push(cur);
  }
  return { lines, fits };
}

export function roundedRect(x: number, y: number, w: number, h: number, r: number): string {
  r = Math.min(r, w / 2, h / 2);
  return `M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z`;
}

function cloudPath(x: number, y: number, w: number, h: number): string {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const rx = w / 2;
  const ry = h / 2;
  const n = Math.max(8, Math.round((w + h) / 46));
  let d = '';
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const px = cx + Math.cos(a) * rx;
    const py = cy + Math.sin(a) * ry;
    if (i === 0) d += `M${px} ${py}`;
    else {
      const am = ((i - 0.5) / n) * Math.PI * 2;
      d += `Q${cx + Math.cos(am) * rx * 1.18} ${cy + Math.sin(am) * ry * 1.22} ${px} ${py}`;
    }
  }
  return d + 'Z';
}

function burstPath(x: number, y: number, w: number, h: number): string {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const n = Math.max(12, Math.round((w + h) / 26));
  let d = '';
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2;
    const k = i % 2 === 0 ? 1.16 : 0.96;
    const px = cx + Math.cos(a) * (w / 2) * k;
    const py = cy + Math.sin(a) * (h / 2) * k;
    d += `${i === 0 ? 'M' : 'L'}${px.toFixed(2)} ${py.toFixed(2)}`;
  }
  return d + 'Z';
}

export function fontString(style: { font: string; weight: number; italic: boolean }, size: number) {
  return `${style.italic ? 'italic ' : ''}${style.weight} ${size}px "${style.font}"`;
}

function layoutBubble(rb: ResolvedBubble, H: number, metrics: TextMetrics, headPoints: Map<ID, Point>): LayoutBubble {
  const { bubble, style } = rb;
  const kind = bubble.kind;
  const legacy = rb.legacyFit;
  const text = style.uppercase ? rb.text.toUpperCase() : rb.text;
  const sizes = legacy ? LEGACY_FONT_SIZES : sizeLadder(style.size);
  const minW = legacy ? 80 : 60;
  const w = Math.max(minW, Math.min(bubble.width, PANEL_WIDTH - 2 * MARGIN));
  const pad = kind === 'sfx' ? 4 : kind === 'thought' ? PAD + 10 : kind === 'shout' ? PAD + 8 : PAD;
  const inner = w - 2 * pad;
  let chosen = { size: MIN_FONT_SIZE, lines: [] as string[], fits: false, h: 0 };
  for (const size of sizes) {
    const font = legacy ? `700 ${size}px "Comic Neue"` : fontString(style, size);
    const { lines, fits } = wrapText(text || ' ', inner, size, metrics, font);
    const hh = lines.length * size * 1.2 + 2 * pad;
    chosen = { size, lines, fits, h: hh };
    if (fits && hh <= H - 2 * MARGIN) break;
  }
  const h = chosen.h;
  // Keep lettering inside the visible panel; the stored position is unchanged.
  const x = Math.max(MARGIN, Math.min(bubble.x, PANEL_WIDTH - w - MARGIN));
  const y = Math.max(MARGIN, Math.min(bubble.y, H - h - MARGIN));
  let overflowReason: string | undefined;
  if (!chosen.fits) overflowReason = 'A word is wider than the balloon.';
  else if (h > H - 2 * MARGIN) overflowReason = 'The text is taller than the panel.';
  const lh = chosen.size * 1.2;
  const lines = chosen.lines.map((t, i) => ({ text: t, x: x + w / 2, y: y + pad + lh * i + chosen.size * 0.95 }));

  let tailPath: string | null = null;
  const tailDots: LayoutBubble['tailDots'] = [];
  const target = bubble.tail ?? (rb.speakerId ? headPoints.get(rb.speakerId) : undefined);
  const hasTail = kind === 'speech' || kind === 'whisper' || kind === 'shout' || kind === 'thought';
  if (target && hasTail) {
    const bottom = y + h;
    const below = target.y > bottom;
    const edgeY = below ? bottom : y;
    if (!(target.x > x && target.x < x + w && target.y > y && target.y < bottom)) {
      const bx = Math.max(x + 28, Math.min(x + w - 28, target.x));
      const dx = target.x - bx;
      const dy = target.y - edgeY;
      const dist = Math.hypot(dx, dy) || 1;
      const len = bubble.tail ? Math.max(12, dist) : Math.min(70, Math.max(24, dist - 50));
      const tip = {
        x: Math.max(MARGIN, Math.min(PANEL_WIDTH - MARGIN, bx + (dx / dist) * len)),
        y: Math.max(MARGIN, Math.min(H - MARGIN, edgeY + (dy / dist) * len)),
      };
      if (kind === 'thought') {
        for (let i = 1; i <= 3; i++) {
          const t = i / 3.4;
          tailDots.push({ x: bx + (tip.x - bx) * t, y: edgeY + (tip.y - edgeY) * t, r: 9 - i * 2 });
        }
      } else {
        const inset = below ? -6 : 6;
        tailPath = `M${bx - 13} ${edgeY + inset}L${tip.x} ${tip.y}L${bx + 13} ${edgeY + inset}Z`;
      }
    }
  }
  const bodyPath =
    kind === 'sfx'
      ? null
      : kind === 'thought'
        ? cloudPath(x, y, w, h)
        : kind === 'shout'
          ? burstPath(x, y, w, h)
          : kind === 'caption'
            ? roundedRect(x, y, w, h, legacy || style.radius === undefined ? 2 : Math.min(h / 2, style.radius))
            : roundedRect(x, y, w, h, legacy || style.radius === undefined ? 22 : Math.min(h / 2, style.radius));
  const border = legacy || style.border === undefined ? (kind === 'shout' ? 4 : 3) : style.border;
  return {
    bubbleId: bubble.id,
    lineId: bubble.lineId,
    kind,
    x,
    y,
    w,
    h,
    rotation: bubble.rotation,
    bodyPath,
    tailPath,
    tailDots,
    dash: kind === 'whisper' ? [10, 7] : null,
    fill: legacy ? '#ffffff' : style.fill,
    // A zero-width outline is drawn as a transparent stroke (canvas ignores lineWidth 0).
    stroke: legacy ? '#1d1a24' : border > 0 ? style.outline : 'transparent',
    strokeWidth: border > 0 ? border : 1,
    font: legacy ? `700 ${chosen.size}px "Comic Neue"` : fontString(style, chosen.size),
    fontSize: chosen.size,
    lineHeight: lh,
    color: legacy ? '#1d1a24' : style.color,
    textOutline: kind === 'sfx' ? style.outline : null,
    lines,
    overflow: !!overflowReason,
    overflowReason,
  };
}

function sizeLadder(max: number): number[] {
  const out: number[] = [];
  for (let s = max; s > MIN_FONT_SIZE; s -= Math.max(2, Math.round(max / 12))) out.push(s);
  out.push(MIN_FONT_SIZE);
  return out;
}

// ---------- Shapes ----------

export function shapePath(s: ShapeData): string {
  const [a, b] = s.points;
  if (s.type === 'line') return `M${a.x} ${a.y}L${b.x} ${b.y}`;
  if (s.type === 'polygon') return s.points.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join('') + 'Z';
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const w = Math.abs(b.x - a.x);
  const h = Math.abs(b.y - a.y);
  if (s.type === 'rect') return s.radius > 0 ? roundedRect(x, y, w, h, s.radius) : `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
  const rx = w / 2;
  const ry = h / 2;
  const cx = x + rx;
  const cy = y + ry;
  return `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`;
}

function shapeBounds(s: ShapeData): Rect {
  const xs = s.points.map((p) => p.x);
  const ys = s.points.map((p) => p.y);
  const pad = s.strokeWidth / 2;
  return { x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, w: Math.max(...xs) - Math.min(...xs) + 2 * pad, h: Math.max(...ys) - Math.min(...ys) + 2 * pad };
}

export function tilesBounds(tiles: Tiles, density: number): Rect | null {
  let r: Rect | null = null;
  const t = TILE_SIZE / density;
  for (const k of Object.keys(tiles)) {
    const [tx, ty] = parseTileKey(k);
    r = unionRect(r, { x: tx * t, y: ty * t, w: t, h: t });
  }
  return r;
}

// ---------- Plan builder ----------

export function buildRenderPlan(project: Project, panelId: ID, metrics: TextMetrics): RenderPlan {
  const r = resolvePanel(project, panelId);
  const assets = project.assets;
  const H = r.panel.height;
  const cam = computeCamera(r);
  const camM = cameraMatrix(cam);
  const handPoints = new Map<ID, Point>();
  const headPoints = new Map<ID, Point>();
  const charContent = new Map<ID, { content: PlanContent; bounds: Rect | null }>();
  const missing: RenderPlan['missing'] = [];
  const hits: HitBox[] = [];
  const usedAssets = new Set<AssetHash>();
  const usedTiles = new Set<AssetHash>();
  const img = (asset: AssetMeta, matrix: Matrix, role: PlanImage['role']): PlanImage => {
    usedAssets.add(asset.hash);
    return { asset: asset.hash, matrix, w: asset.width, h: asset.height, role };
  };

  function croppedImage(a: AssetMeta, matrix: Matrix, role: PlanImage['role'], crop?: Rect | null) {
    const item = img(a, matrix, role);
    if (!crop) return { item, bounds: boundsOf(matrix, a.width, a.height) };
    const source = { x: crop.x * a.width, y: crop.y * a.height, w: crop.w * a.width, h: crop.h * a.height };
    item.source = source;
    const bounds = boundsOf(mul(matrix, translate(source.x, source.y)), source.w, source.h);
    return { item, bounds };
  }

  for (const c of r.characters) {
    const inst = c.instance;
    const feetAt = applyMatrix(camM, { x: inst.x, y: inst.y });
    if (c.artwork.kind === 'detached') {
      charContent.set(inst.id, { content: { t: 'none' }, bounds: null });
      continue;
    }
    if (c.artwork.kind === 'unavailable' || (c.artwork.kind === 'modular' && (!assets[c.artwork.body] || !assets[c.artwork.head])) || (c.artwork.kind === 'figure' && !assets[c.artwork.asset])) {
      const reason = c.artwork.kind === 'unavailable' ? c.artwork.reason : `${c.character.name}: artwork is missing.`;
      missing.push({ instanceId: inst.id, reason });
      const sz = 200 * inst.scale * cam.s;
      const rect = { x: feetAt.x - sz / 2, y: feetAt.y - sz * 2, w: sz, h: sz * 2 };
      charContent.set(inst.id, { content: { t: 'missing', rect, label: 'Artwork unavailable' }, bounds: rect });
      continue;
    }
    const main = assets[c.artwork.kind === 'modular' ? c.artwork.body : c.artwork.asset];
    const feet = c.artwork.kind === 'figure' ? c.artwork.feet : main.anchors.feet ?? { x: main.width / 2, y: main.height };
    const flip = (main.facing ?? 'right') !== inst.facing ? -1 : 1;
    const unit = c.artwork.kind === 'figure' ? figureUnit(c.artwork, main) : 1;
    const bodyM = mul(camM, mul(translate(inst.x, inst.y), mul(scaleM(flip * inst.scale * unit, inst.scale * unit), translate(-feet.x, -feet.y))));
    const items: PlanImage[] = [img(main, bodyM, c.artwork.kind === 'modular' ? 'body' : 'figure')];
    const hand = (c.artwork.kind === 'figure' ? c.artwork.hand : undefined) ?? main.anchors.hand ?? { x: main.width * 0.75, y: main.height * 0.55 };
    handPoints.set(inst.characterId, applyMatrix(bodyM, hand));
    let headPoint = applyMatrix(bodyM, { x: main.width / 2, y: main.height * 0.12 });
    if (c.artwork.kind === 'modular') {
      const head = assets[c.artwork.head];
      const neck = main.anchors.neck ?? { x: main.width / 2, y: 0 };
      const hn = head.anchors.neck ?? { x: head.width / 2, y: head.height };
      const headM = mul(bodyM, translate(neck.x - hn.x, neck.y - hn.y));
      items.push(img(head, headM, 'head'));
      headPoint = applyMatrix(headM, { x: head.width / 2, y: head.height * 0.5 });
    }
    headPoints.set(inst.characterId, headPoint);
    const bounds = figureBounds(items);
    let clipRect: Rect | null = null;
    if (inst.crop) {
      const cr = orientCrop(inst.crop, flip < 0);
      clipRect = { x: bounds.x + cr.x * bounds.w, y: bounds.y + cr.y * bounds.h, w: cr.w * bounds.w, h: cr.h * bounds.h };
    }
    charContent.set(inst.id, { content: { t: 'images', items, clipRect }, bounds: clipRect ?? bounds });
  }

  const propContent = new Map<ID, { content: PlanContent; bounds: Rect | null }>();
  for (const pr of r.props) {
    const a = pr.prop?.asset ? assets[pr.prop.asset] : undefined;
    if (!pr.drawn || !a) {
      propContent.set(pr.propId, { content: { t: 'none' }, bounds: null });
      continue;
    }
    const anchor = a.anchors.hand ?? { x: a.width / 2, y: a.height / 2 };
    const at = pr.holder ? handPoints.get(pr.holder) : applyMatrix(camM, { x: pr.placement.x, y: pr.placement.y });
    if (!at) {
      propContent.set(pr.propId, { content: { t: 'none' }, bounds: null });
      continue;
    }
    const holderScale = pr.holder ? (r.characters.find((c) => c.character.id === pr.holder)?.instance.scale ?? 1) : 1;
    const k = cam.s * pr.placement.scale * holderScale;
    const m = mul(translate(at.x, at.y), mul(scaleM(k, k), translate(-anchor.x, -anchor.y)));
    propContent.set(pr.propId, { content: { t: 'images', items: [img(a, m, 'prop')], clipRect: null }, bounds: boundsOf(m, a.width, a.height) });
  }

  const bubbleLayouts = new Map<ID, LayoutBubble>();
  for (const rb of r.bubbles) bubbleLayouts.set(rb.bubble.id, layoutBubble(rb, H, metrics, headPoints));

  const build = (l: Layer, ancestorsVisible: boolean): PlanLayer => {
    const visible = ancestorsVisible && l.visible;
    const base = {
      id: l.id,
      name: l.name,
      kind: l.kind,
      visible: l.visible,
      opacity: l.opacity,
      blend: l.blend,
      clip: l.clip,
      mask: l.mask,
      effects: l.effects,
    };
    if (l.mask) for (const h of Object.values(l.mask.tiles)) usedTiles.add(h);
    switch (l.kind) {
      case 'background': {
        const hash = l.asset ?? r.location?.backgroundAsset;
        const a = hash && assets[hash];
        if (!a) return { ...base, content: { t: 'none' }, bounds: null };
        let m = mul(camM, scaleM(SCENE_WIDTH / a.width, SCENE_HEIGHT / a.height));
        const cx = PANEL_WIDTH / 2, cy = H / 2;
        if (l.asset || l.crop) {
          const crop = l.crop ?? { x: 0, y: 0, w: 1, h: 1 };
          const cover = Math.max(PANEL_WIDTH / (a.width * crop.w), H / (a.height * crop.h));
          m = mul(translate(cx, cy), mul(scaleM(cover, cover), translate(-(crop.x + crop.w / 2) * a.width, -(crop.y + crop.h / 2) * a.height)));
        }
        if (l.scale !== undefined || l.x || l.y) {
          const scale = l.scale ?? 1;
          m = mul(translate(cx + (l.x ?? 0), cy + (l.y ?? 0)), mul(scaleM(scale, scale), mul(translate(-cx, -cy), m)));
        }
        const { item, bounds } = croppedImage(a, m, 'background', l.crop);
        // Backdrops often cover more than the panel. Keep the handles on the visible artwork.
        const x = Math.max(0, bounds.x), y = Math.max(0, bounds.y);
        const w = Math.min(PANEL_WIDTH, bounds.x + bounds.w) - x;
        const h = Math.min(H, bounds.y + bounds.h) - y;
        if (visible && w > 0 && h > 0) hits.push({ kind: 'background', id: l.id, layerId: l.id, rect: { x, y, w, h } });
        return { ...base, content: { t: 'images', items: [item], clipRect: null }, bounds };
      }
      case 'character': {
        const cc = charContent.get(l.instanceId) ?? { content: { t: 'none' } as PlanContent, bounds: null };
        if (visible && cc.bounds) hits.push({ kind: 'character', id: l.instanceId, layerId: l.id, rect: cc.bounds });
        return { ...base, content: cc.content, bounds: cc.bounds, instanceId: l.instanceId };
      }
      case 'prop': {
        const pc = propContent.get(l.propId) ?? { content: { t: 'none' } as PlanContent, bounds: null };
        if (visible && pc.bounds) hits.push({ kind: 'prop', id: l.propId, layerId: l.id, rect: pc.bounds });
        return { ...base, content: pc.content, bounds: pc.bounds, propId: l.propId };
      }
      case 'lettering': {
        const b = bubbleLayouts.get(l.bubbleId);
        if (!b) return { ...base, content: { t: 'none' }, bounds: null };
        const rect = { x: b.x, y: b.y, w: b.w, h: b.h };
        if (visible) hits.push({ kind: 'bubble', id: l.bubbleId, layerId: l.id, rect });
        return { ...base, content: { t: 'lettering', bubble: b }, bounds: rect, bubbleId: l.bubbleId };
      }
      case 'paint': {
        for (const h of Object.values(l.tiles)) usedTiles.add(h);
        return { ...base, content: { t: 'tiles', tiles: l.tiles }, bounds: tilesBounds(l.tiles, project.canvas.density) };
      }
      case 'image': {
        const a = assets[l.asset];
        if (!a) return { ...base, content: { t: 'missing', rect: { x: 0, y: 0, w: 80, h: 80 }, label: 'Image missing' }, bounds: null };
        const local = mul(translate(l.x, l.y), mul(rotateM(l.rotation), mul(scaleM((l.flipX ? -1 : 1) * l.scale, l.scale), translate(-a.width / 2, -a.height / 2))));
        const m = l.space === 'scene' ? mul(camM, local) : local;
        const { item, bounds } = croppedImage(a, m, 'image', l.crop);
        if (visible) hits.push({ kind: 'image', id: l.id, layerId: l.id, rect: bounds });
        return { ...base, content: { t: 'images', items: [item], clipRect: null }, bounds };
      }
      case 'shape': {
        const bounds = shapeBounds(l.shape);
        if (visible) hits.push({ kind: 'shape', id: l.id, layerId: l.id, rect: bounds });
        return { ...base, content: { t: 'shape', path: shapePath(l.shape), fill: l.shape.fill, stroke: l.shape.stroke, strokeWidth: l.shape.strokeWidth }, bounds };
      }
      case 'adjustment':
        return { ...base, content: { t: 'adjust', adjust: l.adjust }, bounds: null };
      case 'group': {
        const children = l.children.map((child) => build(child, visible));
        return { ...base, content: { t: 'group', children }, bounds: children.reduce<Rect | null>((a, c) => unionRect(a, c.bounds), null) };
      }
    }
  };
  const layers = r.panel.layers.map((layer) => build(layer, true));
  return {
    panelId,
    width: PANEL_WIDTH,
    height: H,
    density: project.canvas.density,
    camera: cam,
    layers,
    bubbles: r.panel.bubbles.map((b) => bubbleLayouts.get(b.id)!).filter(Boolean),
    hits,
    missing,
    assets: [...usedAssets],
    tiles: [...usedTiles],
  };
}

// ---------- Pacing ----------

export interface PacingFlag {
  kind: 'overflow' | 'crowded';
  panelId: ID;
  bubbleIds: ID[];
  message: string;
}

export function pacingFlags(plan: RenderPlan): PacingFlag[] {
  const flags: PacingFlag[] = [];
  for (const b of plan.bubbles) if (b.overflow) flags.push({ kind: 'overflow', panelId: plan.panelId, bubbleIds: [b.bubbleId], message: b.overflowReason! });
  const bs = plan.bubbles.filter((b) => b.kind !== 'sfx');
  for (let i = 0; i < bs.length; i++)
    for (let j = i + 1; j < bs.length; j++)
      if (intersects(bs[i], bs[j])) flags.push({ kind: 'crowded', panelId: plan.panelId, bubbleIds: [bs[i].bubbleId, bs[j].bubbleId], message: 'Two balloons overlap.' });
  return flags;
}

/** Visible layers flattened depth-first (used for hit testing order: topmost last). */
export function flattenLayers(layers: PlanLayer[], out: PlanLayer[] = []): PlanLayer[] {
  for (const l of layers) {
    out.push(l);
    if (l.content.t === 'group') flattenLayers(l.content.children, out);
  }
  return out;
}
