// FROZEN: v1/v2 resolver, kept only as the migration oracle. Do not edit.
import type { ResolvedPanel } from './resolve';
import { SCENE_HEIGHT, SCENE_WIDTH, type AssetHash, type AssetMeta, type ID, type Point, type Project } from './types';

export const PANEL_WIDTH = 800;
export const FONT_FAMILY = '"Comic Neue"';
export const FONT_SIZES = [24, 22, 20, 18];
/** Minimum readable lettering size in output pixels. */
export const MIN_FONT_SIZE = 18;
const PAD = 16;
const MARGIN = 8;

export interface TextMetrics {
  measure(text: string, fontSize: number): number;
}

/** Affine matrix [a b c d e f] mapping local -> panel coordinates. */
export type Matrix = [number, number, number, number, number, number];

const mul = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const translate = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];
const scale = (sx: number, sy: number): Matrix => [sx, 0, 0, sy, 0, 0];
export const applyMatrix = (m: Matrix, p: Point): Point => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });

export interface Camera {
  s: number;
  ox: number;
  oy: number;
}

export interface LayoutImage {
  key: string;
  asset: AssetHash;
  matrix: Matrix;
  width: number;
  height: number;
  role: 'background' | 'body' | 'head' | 'complete' | 'prop';
  instanceId?: ID;
}

export interface LayoutBubble {
  bubbleId: ID;
  lineId: ID;
  x: number;
  y: number;
  w: number;
  h: number;
  bodyPath: string;
  tailPath: string | null;
  fontSize: number;
  lineHeight: number;
  lines: { text: string; x: number; y: number }[];
  overflow: boolean;
  overflowReason?: string;
}

export interface HitBox {
  kind: 'character' | 'prop';
  id: ID;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PanelRenderLayout {
  panelId: ID;
  width: number;
  height: number;
  camera: Camera;
  images: LayoutImage[];
  missing: { instanceId: ID; reason: string; x: number; y: number }[];
  bubbles: LayoutBubble[];
  hits: HitBox[];
}

const ZOOM = { wide: 1, medium: 1.6, close: 2.4 } as const;

export function computeCamera(r: ResolvedPanel, assets: Record<AssetHash, AssetMeta>): Camera {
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
  if (r.panel.framing === 'close' && r.propDrawn && r.propHolder === null) {
    fx = r.panel.prop.x;
    fy = r.panel.prop.y;
  }
  void assets;
  const vw = PANEL_WIDTH / s;
  const vh = H / s;
  const clamp = (v: number, lo: number, hi: number) => (hi < lo ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));
  return { s, ox: clamp(fx - vw / 2, 0, SCENE_WIDTH - vw), oy: clamp(fy - vh / 2, 0, SCENE_HEIGHT - vh) };
}

export function wrapText(text: string, maxWidth: number, size: number, m: TextMetrics): { lines: string[]; fits: boolean } {
  const lines: string[] = [];
  let fits = true;
  for (const para of text.split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    let cur = '';
    for (const w of words) {
      const trial = cur ? `${cur} ${w}` : w;
      if (m.measure(trial, size) <= maxWidth) cur = trial;
      else {
        if (cur) lines.push(cur);
        cur = w;
        if (m.measure(w, size) > maxWidth) fits = false;
      }
    }
    lines.push(cur);
  }
  return { lines, fits };
}

function roundedRect(x: number, y: number, w: number, h: number, r: number): string {
  r = Math.min(r, w / 2, h / 2);
  return `M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z`;
}

export function buildRenderLayout(
  r: ResolvedPanel,
  project: Pick<Project, 'assets'>,
  metrics: TextMetrics,
): PanelRenderLayout {
  const assets = project.assets;
  const H = r.panel.height;
  const cam = computeCamera(r, assets);
  const camM: Matrix = mul(scale(cam.s, cam.s), translate(-cam.ox, -cam.oy));
  const images: LayoutImage[] = [];
  const missing: PanelRenderLayout['missing'] = [];
  const hits: HitBox[] = [];
  const handPoints = new Map<ID, Point>();
  const headPoints = new Map<ID, Point>();

  if (r.backgroundAsset && assets[r.backgroundAsset]) {
    const a = assets[r.backgroundAsset];
    images.push({
      key: 'bg',
      asset: a.hash,
      matrix: mul(camM, scale(SCENE_WIDTH / a.width, SCENE_HEIGHT / a.height)),
      width: a.width,
      height: a.height,
      role: 'background',
    });
  }

  const ordered = [...r.characters].sort((a, b) => a.instance.y - b.instance.y);
  for (const c of ordered) {
    const inst = c.instance;
    const feetAt = applyMatrix(camM, { x: inst.x, y: inst.y });
    if (c.artwork.kind === 'unavailable') {
      missing.push({ instanceId: inst.id, reason: c.artwork.reason, x: feetAt.x, y: feetAt.y });
      const sz = 200 * inst.scale * cam.s;
      hits.push({ kind: 'character', id: inst.id, x: feetAt.x - sz / 2, y: feetAt.y - sz * 2, w: sz, h: sz * 2 });
      continue;
    }
    const mainHash = c.artwork.kind === 'modular' ? c.artwork.body : c.artwork.asset;
    const main = assets[mainHash];
    const feet = main.anchors.feet ?? { x: main.width / 2, y: main.height };
    const flip = (main.facing ?? 'right') !== inst.facing ? -1 : 1;
    const bodyM = mul(camM, mul(translate(inst.x, inst.y), mul(scale(flip * inst.scale, inst.scale), translate(-feet.x, -feet.y))));
    images.push({
      key: `${inst.id}:main`,
      asset: main.hash,
      matrix: bodyM,
      width: main.width,
      height: main.height,
      role: c.artwork.kind === 'modular' ? 'body' : 'complete',
      instanceId: inst.id,
    });
    const corners = [
      { x: 0, y: 0 },
      { x: main.width, y: main.height },
    ].map((p) => applyMatrix(bodyM, p));
    let top = Math.min(corners[0].y, corners[1].y);
    const hand = main.anchors.hand ?? { x: main.width * 0.75, y: main.height * 0.55 };
    handPoints.set(inst.characterId, applyMatrix(bodyM, hand));
    let headPoint = applyMatrix(bodyM, { x: main.width / 2, y: main.height * 0.12 });
    if (c.artwork.kind === 'modular') {
      const head = assets[c.artwork.head];
      const neck = main.anchors.neck ?? { x: main.width / 2, y: 0 };
      const hn = head.anchors.neck ?? { x: head.width / 2, y: head.height };
      const headM = mul(bodyM, translate(neck.x - hn.x, neck.y - hn.y));
      images.push({
        key: `${inst.id}:head`,
        asset: head.hash,
        matrix: headM,
        width: head.width,
        height: head.height,
        role: 'head',
        instanceId: inst.id,
      });
      top = Math.min(top, applyMatrix(headM, { x: 0, y: 0 }).y);
      headPoint = applyMatrix(headM, { x: head.width / 2, y: head.height * 0.5 });
    }
    headPoints.set(inst.characterId, headPoint);
    const left = Math.min(corners[0].x, corners[1].x);
    const right = Math.max(corners[0].x, corners[1].x);
    hits.push({ kind: 'character', id: inst.id, x: left, y: top, w: right - left, h: Math.max(corners[0].y, corners[1].y) - top });
  }

  if (r.propDrawn && r.propAsset && assets[r.propAsset]) {
    const a = assets[r.propAsset];
    const anchor = a.anchors.hand ?? { x: a.width / 2, y: a.height / 2 };
    const at = r.propHolder ? handPoints.get(r.propHolder) : applyMatrix(camM, { x: r.panel.prop.x, y: r.panel.prop.y });
    if (at) {
      const k = cam.s * r.panel.prop.scale * (r.propHolder ? (r.characters.find((c) => c.character.id === r.propHolder)?.instance.scale ?? 1) : 1);
      const m = mul(translate(at.x, at.y), mul(scale(k, k), translate(-anchor.x, -anchor.y)));
      images.push({ key: 'prop', asset: a.hash, matrix: m, width: a.width, height: a.height, role: 'prop' });
      hits.push({ kind: 'prop', id: 'prop', x: at.x - anchor.x * k, y: at.y - anchor.y * k, w: a.width * k, h: a.height * k });
    }
  }

  const bubbles = r.bubbles.map(({ bubble, text, speakerId }): LayoutBubble => {
    const w = Math.max(80, Math.min(bubble.width, PANEL_WIDTH - 2 * MARGIN));
    const inner = w - 2 * PAD;
    let chosen = { size: MIN_FONT_SIZE, lines: [] as string[], fits: false, h: 0 };
    for (const size of FONT_SIZES) {
      const { lines, fits } = wrapText(text || ' ', inner, size, metrics);
      const h = lines.length * size * 1.2 + 2 * PAD;
      chosen = { size, lines, fits, h };
      if (fits && h <= H - 2 * MARGIN) break;
    }
    const h = chosen.h;
    // Keep lettering inside the visible panel; stored position is unchanged.
    const x = Math.max(MARGIN, Math.min(bubble.x, PANEL_WIDTH - w - MARGIN));
    const y = Math.max(MARGIN, Math.min(bubble.y, H - h - MARGIN));
    let overflowReason: string | undefined;
    if (!chosen.fits) overflowReason = 'A word is wider than the bubble.';
    else if (h > H - 2 * MARGIN) overflowReason = 'The text is taller than the panel.';
    const lh = chosen.size * 1.2;
    const lines = chosen.lines.map((t, i) => ({ text: t, x: x + w / 2, y: y + PAD + lh * i + chosen.size * 0.95 }));

    let tailPath: string | null = null;
    const target = headPoints.get(speakerId);
    if (target) {
      const bottom = y + h;
      const below = target.y > bottom;
      const edgeY = below ? bottom : y;
      if (!(target.x > x && target.x < x + w && target.y > y && target.y < bottom)) {
        const bx = Math.max(x + 28, Math.min(x + w - 28, target.x));
        const dx = target.x - bx;
        const dy = target.y - edgeY;
        const dist = Math.hypot(dx, dy) || 1;
        const len = Math.min(70, Math.max(24, dist - 50));
        const tip = {
          x: Math.max(MARGIN, Math.min(PANEL_WIDTH - MARGIN, bx + (dx / dist) * len)),
          y: Math.max(MARGIN, Math.min(H - MARGIN, edgeY + (dy / dist) * len)),
        };
        const inset = below ? -6 : 6;
        tailPath = `M${bx - 13} ${edgeY + inset}L${tip.x} ${tip.y}L${bx + 13} ${edgeY + inset}Z`;
      }
    }
    return {
      bubbleId: bubble.id,
      lineId: bubble.lineId,
      x,
      y,
      w,
      h,
      bodyPath: roundedRect(x, y, w, h, 22),
      tailPath,
      fontSize: chosen.size,
      lineHeight: lh,
      lines,
      overflow: !!overflowReason,
      overflowReason,
    };
  });

  return { panelId: r.panel.id, width: PANEL_WIDTH, height: H, camera: cam, images, missing, bubbles, hits };
}

/** Deterministic pacing checks: overflow and overlapping bubbles. */
export interface PacingFlag {
  kind: 'overflow' | 'crowded';
  panelId: ID;
  bubbleIds: ID[];
  message: string;
}

export function pacingFlags(layout: PanelRenderLayout): PacingFlag[] {
  const flags: PacingFlag[] = [];
  for (const b of layout.bubbles)
    if (b.overflow) flags.push({ kind: 'overflow', panelId: layout.panelId, bubbleIds: [b.bubbleId], message: b.overflowReason! });
  const bs = layout.bubbles;
  for (let i = 0; i < bs.length; i++)
    for (let j = i + 1; j < bs.length; j++) {
      const a = bs[i];
      const b = bs[j];
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h)
        flags.push({
          kind: 'crowded',
          panelId: layout.panelId,
          bubbleIds: [a.bubbleId, b.bubbleId],
          message: 'Two bubbles overlap.',
        });
    }
  return flags;
}

/** Canvas-based text metrics using the bundled lettering font. */
export function canvasMetrics(): TextMetrics {
  const ctx = document.createElement('canvas').getContext('2d')!;
  const cache = new Map<string, number>();
  return {
    measure(text, size) {
      const k = `${size}|${text}`;
      let v = cache.get(k);
      if (v === undefined) {
        ctx.font = `700 ${size}px ${FONT_FAMILY}`;
        v = ctx.measureText(text).width;
        if (cache.size > 5000) cache.clear();
        cache.set(k, v);
      }
      return v;
    },
  };
}
