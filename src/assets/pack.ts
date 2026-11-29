// Original PanelCraft artwork, authored as SVG for this project.
// Characters are modular: heads (per expression) and bodies (per outfit + pose)
// share fixed anchor points so any head fits any body of the same character.

import type { AssetAnchors, AssetRole, Facing } from '../domain/types';

export const PROVENANCE = 'Original PanelCraft artwork (bundled, CC0)';

export const BODY_W = 240;
export const BODY_H = 420;
export const HEAD_W = 160;
export const HEAD_H = 170;
export const BODY_ANCHORS = {
  standing: { feet: { x: 120, y: 412 }, neck: { x: 120, y: 66 }, hand: { x: 186, y: 236 } },
  gesturing: { feet: { x: 120, y: 412 }, neck: { x: 120, y: 66 }, hand: { x: 214, y: 128 } },
} as const;
export const HEAD_ANCHORS = { neck: { x: 80, y: 162 } };

interface Palette {
  skin: string;
  skinShade: string;
  hair: string;
  legs: string;
  shoes: string;
}

interface OutfitStyle {
  main: string;
  trim: string;
  long: boolean;
  label: string;
}

const svg = (w: number, h: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;

function bodySvg(p: Palette, o: OutfitStyle, pose: 'standing' | 'gesturing'): string {
  const a = BODY_ANCHORS[pose];
  const frontArm =
    pose === 'standing'
      ? `M164 98 Q182 160 ${a.hand.x} ${a.hand.y - 8}`
      : `M164 98 Q200 120 ${a.hand.x - 4} ${a.hand.y + 8}`;
  const hem = o.long ? 330 : 262;
  return svg(
    BODY_W,
    BODY_H,
    `
  <g stroke="#1d1a24" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
    <path d="M78 98 Q60 170 64 232" fill="none" stroke="${o.main}" stroke-width="24"/>
    <path d="M78 98 Q60 170 64 232" fill="none" stroke="#1d1a24" stroke-width="2" opacity="0.4"/>
    <circle cx="64" cy="240" r="11" fill="${p.skinShade}"/>
    <rect x="94" y="250" width="22" height="150" rx="8" fill="${p.legs}"/>
    <rect x="124" y="250" width="22" height="150" rx="8" fill="${p.legs}"/>
    <ellipse cx="108" cy="404" rx="20" ry="9" fill="${p.shoes}"/>
    <ellipse cx="140" cy="404" rx="20" ry="9" fill="${p.shoes}"/>
    <rect x="108" y="52" width="24" height="40" rx="8" fill="${p.skin}"/>
    <path d="M72 92 Q120 76 168 92 L172 ${hem - 40} Q176 ${hem} 166 ${hem} L74 ${hem} Q64 ${hem} 68 ${hem - 40} Z" fill="${o.main}"/>
    <path d="M120 84 L120 ${hem - 6}" fill="none" stroke="${o.trim}" stroke-width="4"/>
    <path d="M100 88 L120 118 L140 88" fill="${o.trim}"/>
    <circle cx="128" cy="140" r="3.5" fill="${o.trim}" stroke="none"/>
    <circle cx="128" cy="180" r="3.5" fill="${o.trim}" stroke="none"/>
    <circle cx="128" cy="220" r="3.5" fill="${o.trim}" stroke="none"/>
    <path d="${frontArm}" fill="none" stroke="${o.main}" stroke-width="26"/>
    <path d="${frontArm}" fill="none" stroke="#1d1a24" stroke-width="2" opacity="0.4"/>
    <circle cx="${a.hand.x}" cy="${a.hand.y}" r="12" fill="${p.skin}"/>
  </g>`,
  );
}

type Expression = 'neutral' | 'concerned' | 'suspicious' | 'surprised';

function face(e: Expression): string {
  const ink = '#1d1a24';
  const s = `stroke="${ink}" stroke-width="4" stroke-linecap="round" fill="none"`;
  switch (e) {
    case 'neutral':
      return `<circle cx="72" cy="88" r="5" fill="${ink}"/><circle cx="106" cy="88" r="5" fill="${ink}"/>
        <path d="M62 72 L80 72 M98 72 L116 72" ${s}/><path d="M80 124 L102 124" ${s}/>`;
    case 'concerned':
      return `<circle cx="72" cy="90" r="5" fill="${ink}"/><circle cx="106" cy="90" r="5" fill="${ink}"/>
        <path d="M62 76 L80 68 M98 68 L116 76" ${s}/><path d="M78 130 Q91 120 104 130" ${s}/>`;
    case 'suspicious':
      return `<path d="M64 90 L80 88 M98 88 L114 90" stroke="${ink}" stroke-width="5" stroke-linecap="round" fill="none"/>
        <path d="M62 78 L82 82 M96 80 L118 70" ${s}/><path d="M80 126 Q94 128 106 120" ${s}/>`;
    case 'surprised':
      return `<circle cx="72" cy="88" r="8" fill="#fff" stroke="${ink}" stroke-width="3"/><circle cx="72" cy="88" r="3.5" fill="${ink}"/>
        <circle cx="106" cy="88" r="8" fill="#fff" stroke="${ink}" stroke-width="3"/><circle cx="106" cy="88" r="3.5" fill="${ink}"/>
        <path d="M60 64 Q71 56 82 62 M96 62 Q107 56 118 64" ${s}/><ellipse cx="92" cy="128" rx="8" ry="11" fill="${ink}"/>`;
  }
}

function headSvg(p: Palette, hairStyle: 'long' | 'short', e: Expression): string {
  const hairBack =
    hairStyle === 'long'
      ? `<path d="M24 80 Q20 20 84 18 Q146 20 138 92 L142 162 Q120 150 116 120 L40 120 Q36 150 18 160 Z" fill="${p.hair}"/>`
      : '';
  const hairFront =
    hairStyle === 'long'
      ? `<path d="M28 78 Q36 22 88 24 Q136 28 136 70 Q110 52 82 50 Q54 50 28 78 Z" fill="${p.hair}"/>`
      : `<path d="M28 74 Q30 22 84 22 Q134 24 134 66 Q124 46 96 44 Q60 42 46 60 Q38 66 28 74 Z" fill="${p.hair}"/>`;
  const stubble =
    hairStyle === 'short' ? `<path d="M46 118 Q82 156 124 116 Q120 146 84 150 Q52 148 46 118 Z" fill="${p.hair}" opacity="0.28"/>` : '';
  return svg(
    HEAD_W,
    HEAD_H,
    `<g stroke="#1d1a24" stroke-width="4" stroke-linejoin="round">
      ${hairBack}
      <ellipse cx="34" cy="96" rx="9" ry="13" fill="${p.skinShade}"/>
      <path d="M30 80 Q30 30 84 30 Q136 32 134 88 Q132 150 84 152 Q34 150 30 80 Z" fill="${p.skin}"/>
      ${stubble}
      <path d="M120 96 Q130 108 118 112" fill="none"/>
      ${hairFront}
    </g>
    <g>${face(e)}</g>`,
  );
}

function backgroundSvg(): string {
  return svg(
    800,
    600,
    `<defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#3b3f6b"/><stop offset="0.6" stop-color="#b97a6a"/><stop offset="1" stop-color="#e8b27a"/>
      </linearGradient>
    </defs>
    <rect width="800" height="600" fill="url(#sky)"/>
    <circle cx="640" cy="170" r="46" fill="#f5d39a" opacity="0.7"/>
    <path d="M0 300 L120 270 L220 290 L360 250 L520 285 L680 255 L800 280 L800 420 L0 420 Z" fill="#4b4560" opacity="0.6"/>
    <rect x="0" y="120" width="800" height="26" fill="#3a3240"/>
    <path d="M0 146 L800 146 L800 160 L0 160 Z" fill="#2a2430"/>
    ${[60, 260, 460, 660]
      .map(
        (x) => `<rect x="${x}" y="146" width="24" height="330" fill="#544a5c" stroke="#1d1a24" stroke-width="3"/>
      <rect x="${x - 8}" y="146" width="40" height="14" fill="#3a3240"/>`,
      )
      .join('')}
    <g stroke="#1d1a24" stroke-width="3">
      <rect x="320" y="176" width="160" height="42" rx="4" fill="#2f5d50"/>
      <text x="400" y="205" font-family="sans-serif" font-size="22" font-weight="700" text-anchor="middle" fill="#e9e3d0" stroke="none">PLATFORM 2</text>
      <line x1="350" y1="160" x2="350" y2="176"/><line x1="450" y1="160" x2="450" y2="176"/>
      <circle cx="560" cy="230" r="30" fill="#e9e3d0"/>
      <path d="M560 230 L560 210 M560 230 L574 238" stroke-width="4"/>
      <path d="M540 214 L556 236" stroke="#7a6f66" stroke-width="2"/>
    </g>
    <rect x="0" y="476" width="800" height="124" fill="#6e6470"/>
    <rect x="0" y="476" width="800" height="12" fill="#d8c27a"/>
    <path d="M0 488 L800 488" stroke="#1d1a24" stroke-width="3"/>
    <g fill="#5b5260">${Array.from({ length: 16 }, (_, i) => `<rect x="${i * 52 + 6}" y="500" width="40" height="3"/>`).join('')}</g>
    <g stroke="#3d6a3a" stroke-width="3" fill="none" stroke-linecap="round">
      <path d="M120 488 q-4 -18 2 -30 M126 488 q6 -16 14 -22 M700 488 q-6 -20 0 -34 M706 488 q8 -14 16 -18"/>
    </g>
    <rect x="160" y="420" width="120" height="16" rx="3" fill="#7b5a3e" stroke="#1d1a24" stroke-width="3"/>
    <rect x="170" y="436" width="10" height="40" fill="#5a3f2a"/><rect x="260" y="436" width="10" height="40" fill="#5a3f2a"/>`,
  );
}

function letterSvg(): string {
  return svg(
    72,
    52,
    `<g stroke="#1d1a24" stroke-width="3" stroke-linejoin="round">
      <rect x="4" y="6" width="64" height="42" rx="3" fill="#f4ecd8" transform="rotate(-6 36 26)"/>
      <path d="M8 12 L36 32 L64 6" fill="none" transform="rotate(-6 36 26)"/>
      <circle cx="38" cy="30" r="6" fill="#b3312c" stroke-width="2"/>
    </g>`,
  );
}

export interface PackAsset {
  key: string;
  role: AssetRole;
  name: string;
  svg: string;
  width: number;
  height: number;
  anchors: AssetAnchors;
  facing?: Facing;
}

export interface PackCharacter {
  key: 'mira' | 'arun';
  name: string;
  notes: string;
  outfits: string[];
  poses: string[];
  expressions: Expression[];
  defaultLook: { outfit: string; pose: string; expression: string };
  heads: Record<string, string>;
  bodies: Record<string, string>;
}

const EXPRESSIONS: Expression[] = ['neutral', 'concerned', 'suspicious', 'surprised'];
const POSES = ['standing', 'gesturing'] as const;

const CAST = [
  {
    key: 'mira' as const,
    name: 'Mira',
    notes: 'Long dark hair. Keeps her coat buttoned when she is guarded.',
    palette: { skin: '#d9a07a', skinShade: '#c48862', hair: '#2b1d22', legs: '#3b3346', shoes: '#2a1f1a' },
    hair: 'long' as const,
    outfits: {
      'red coat': { main: '#b8413a', trim: '#f0d9b0', long: true, label: 'red coat' },
      'blue dress': { main: '#3f6fa8', trim: '#e8e2d2', long: true, label: 'blue dress' },
    },
  },
  {
    key: 'arun' as const,
    name: 'Arun',
    notes: 'Short hair, stubble. Holds things close when he is hiding something.',
    palette: { skin: '#a8714f', skinShade: '#8f5d40', hair: '#17141a', legs: '#2f3a4a', shoes: '#1a1614' },
    hair: 'short' as const,
    outfits: {
      'brown jacket': { main: '#7a5434', trim: '#e3c99a', long: false, label: 'brown jacket' },
      'grey suit': { main: '#5d6370', trim: '#d8dde6', long: false, label: 'grey suit' },
    },
  },
];

export function buildPack(): { assets: PackAsset[]; characters: PackCharacter[]; background: string; prop: string } {
  const assets: PackAsset[] = [];
  const characters: PackCharacter[] = [];
  for (const c of CAST) {
    const heads: Record<string, string> = {};
    const bodies: Record<string, string> = {};
    for (const e of EXPRESSIONS) {
      const key = `${c.key}-head-${e}`;
      assets.push({
        key,
        role: 'head',
        name: `${c.name} – ${e}`,
        svg: headSvg(c.palette, c.hair, e),
        width: HEAD_W,
        height: HEAD_H,
        anchors: HEAD_ANCHORS,
        facing: 'right',
      });
      heads[e] = key;
    }
    for (const [outfit, style] of Object.entries(c.outfits))
      for (const pose of POSES) {
        const key = `${c.key}-body-${outfit.replace(/\s/g, '_')}-${pose}`;
        assets.push({
          key,
          role: 'body',
          name: `${c.name} – ${outfit}, ${pose}`,
          svg: bodySvg(c.palette, style, pose),
          width: BODY_W,
          height: BODY_H,
          anchors: BODY_ANCHORS[pose],
          facing: 'right',
        });
        bodies[`${outfit}/${pose}`] = key;
      }
    const outfits = Object.keys(c.outfits);
    characters.push({
      key: c.key,
      name: c.name,
      notes: c.notes,
      outfits,
      poses: [...POSES],
      expressions: EXPRESSIONS,
      defaultLook: { outfit: outfits[0], pose: 'standing', expression: 'neutral' },
      heads,
      bodies,
    });
  }
  assets.push({
    key: 'bg-station',
    role: 'background',
    name: 'Abandoned railway station',
    svg: backgroundSvg(),
    width: 800,
    height: 600,
    anchors: {},
  });
  assets.push({
    key: 'prop-letter',
    role: 'prop',
    name: 'Letter',
    svg: letterSvg(),
    width: 72,
    height: 52,
    anchors: { hand: { x: 36, y: 26 } },
  });
  return { assets, characters, background: 'bg-station', prop: 'prop-letter' };
}
