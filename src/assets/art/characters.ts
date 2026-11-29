// Parametric manhwa-style characters (original PanelCraft art, CC0).
// Characters are modular: one head per expression and one body per pose, sharing fixed anchors
// (head neck → body neck) so any head fits any body of the same character.
import { INK, mix, n, shade, svgDoc } from './util';

export type Expression = 'neutral' | 'smile' | 'blush' | 'surprised' | 'angry' | 'sad' | 'powered';
export type HairStyle = 'long' | 'wavy' | 'bob' | 'messy' | 'spiky' | 'swept' | 'ponytail';
export type OutfitKind = 'blazer-f' | 'blazer-m' | 'coat' | 'robe' | 'gown' | 'uniform' | 'jersey' | 'cyber' | 'mannequin';
export type Pose = 'standing' | 'action';

export const EXPRESSIONS: Expression[] = ['neutral', 'smile', 'blush', 'surprised', 'angry', 'sad', 'powered'];
export const POSES: Pose[] = ['standing', 'action'];

export interface CharacterDesign {
  sex: 'f' | 'm';
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  /** Colour the hair fades to at the tips. */
  hairTip?: string;
  eyes: string;
  /** Eye glow for the "powered" expression. */
  glow?: string;
  outfit: { kind: OutfitKind; main: string; second: string; trim: string; accent?: string; number?: string };
}

export const HEAD_W = 160;
export const HEAD_H = 180;
export const HEAD_NECK = { x: 80, y: 172 };
/** Heads are drawn in a 140 × 160 design space and enlarged around the neck. */
const HEAD_SCALE = 1.1;
export const BODY_W = 300;
export const BODY_H = 420;
const CX = 150;
export const BODY_NECK = { x: CX, y: 76 };
export const BODY_FEET = { x: CX, y: 412 };

type P = [number, number];
const mirrorX = (d: string, w: number) => d.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (_, x, y) => `${n(w - Number(x))} ${y}`);
const path = (d: string, fill: string, extra = '') => `<path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"${extra}/>`;
const line = (d: string, color: string, w: number, extra = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${extra}/>`;

// ---------------------------------------------------------------- hair

interface HairShapes {
  back: string;
  front: string;
  /** Side locks, drawn mirrored on both sides in front of the face. */
  lock?: string;
  strands: string;
  highlight: string;
  /** Continuation behind the body asset (body coordinates). */
  bodyBack?: string;
}

const HAIR: Record<HairStyle, HairShapes> = {
  long: {
    back: 'M70 22 C38 22 22 46 23 84 C24 110 22 136 20 160 L120 160 C118 136 116 110 117 84 C118 46 102 22 70 22 Z',
    front: 'M33 92 C28 56 44 30 70 29 C96 30 112 56 107 92 C104 80 101 72 98 68 L95 82 C92 70 88 62 82 58 L80 74 C76 64 72 58 66 56 L62 72 C58 62 52 60 48 62 L46 80 C42 72 38 76 36 84 Z',
    lock: 'M36 70 C30 92 30 120 36 146 C40 132 42 118 43 100 C43 88 41 78 36 70 Z',
    strands: 'M58 34 C52 44 48 54 47 62 M80 32 C86 42 90 50 92 60 M30 110 C30 126 28 140 26 152 M110 110 C110 126 112 140 114 152',
    highlight: 'M44 46 C56 38 84 38 96 46 L94 51 C84 44 56 44 46 51 Z',
    bodyBack: 'M106 40 C94 100 90 160 96 222 L118 206 L132 226 L150 210 L168 226 L182 206 L204 222 C210 160 206 100 194 40 Z',
  },
  wavy: {
    back: 'M70 22 C36 22 20 46 22 84 C18 104 26 118 20 134 C16 146 22 154 20 160 L120 160 C118 154 124 146 120 134 C114 118 122 104 118 84 C120 46 104 22 70 22 Z',
    front: 'M32 94 C26 56 44 28 72 28 C98 28 114 54 108 94 C106 80 102 70 96 62 C90 70 84 74 78 74 C84 66 86 58 84 52 C74 64 58 70 42 72 C40 80 36 86 32 94 Z',
    lock: 'M36 74 C28 92 38 104 32 120 C28 132 34 142 38 150 C42 138 40 128 44 116 C48 102 42 90 36 74 Z',
    strands: 'M62 34 C56 46 50 56 44 64 M88 36 C94 46 98 56 100 66 M26 104 C22 118 28 128 24 140 M114 104 C118 118 112 128 116 140',
    highlight: 'M46 46 C58 38 84 37 98 46 L96 51 C84 44 58 44 48 51 Z',
    bodyBack: 'M104 40 C88 80 100 110 90 150 C82 180 96 210 88 250 L110 238 L124 262 L142 246 L158 262 L176 246 L190 262 L212 250 C204 210 218 180 210 150 C200 110 212 80 196 40 Z',
  },
  bob: {
    back: 'M70 22 C36 22 24 48 25 84 C25 106 28 124 34 136 L106 136 C112 124 115 106 115 84 C116 48 104 22 70 22 Z',
    front: 'M30 116 C24 70 40 30 70 29 C100 30 116 70 110 116 C106 100 104 86 102 72 L96 74 L90 67 L82 72 L76 65 L68 71 L62 65 L56 71 L48 66 L42 73 L38 72 C36 86 34 100 30 116 Z',
    strands: 'M56 34 C50 44 46 56 44 66 M84 34 C90 44 94 56 96 66 M34 92 C33 102 33 110 34 116 M106 92 C107 102 107 110 106 116',
    highlight: 'M42 48 C56 39 84 39 98 48 L96 53 C84 45 56 45 44 53 Z',
  },
  messy: {
    back: 'M70 20 C38 20 28 44 30 82 L34 104 L106 104 L110 82 C112 44 102 20 70 20 Z',
    front: 'M30 92 L27 66 L34 68 L31 46 L42 50 L44 30 L56 38 L66 18 L76 34 L90 24 L92 42 L104 38 L104 58 L113 58 L110 92 L104 74 L98 84 L92 66 L84 80 L76 62 L68 78 L60 62 L52 78 L46 64 L40 80 L35 70 Z',
    strands: 'M56 40 L60 56 M82 38 L80 54 M40 58 L44 70',
    highlight: 'M44 42 L58 36 L72 32 L88 36 L96 42 L92 46 L72 38 L50 46 Z',
  },
  spiky: {
    back: 'M70 14 C36 14 26 44 30 84 L36 108 L104 108 L110 84 C114 44 104 14 70 14 Z',
    front: 'M30 94 L22 64 L32 64 L22 38 L38 44 L36 18 L52 32 L58 4 L70 26 L84 4 L88 30 L104 16 L102 42 L118 38 L108 62 L118 66 L110 94 L104 76 L98 88 L90 68 L82 84 L74 62 L66 82 L58 64 L50 84 L44 68 L38 82 Z',
    strands: 'M58 20 L62 46 M84 18 L80 44 M36 46 L44 60 M104 44 L96 58',
    highlight: 'M42 40 L56 30 L70 34 L86 28 L100 38 L96 42 L84 36 L70 40 L56 36 L46 44 Z',
  },
  swept: {
    back: 'M70 20 C38 20 28 44 30 84 L34 106 L106 106 L110 84 C112 44 102 20 70 20 Z',
    front: 'M30 92 C26 58 42 26 72 24 C100 24 114 48 110 88 C108 76 106 68 102 62 L96 66 L92 52 C86 64 74 72 60 76 C66 72 70 68 72 62 C62 72 50 80 40 96 C36 92 33 90 30 92 Z',
    strands: 'M64 30 C56 40 50 50 44 62 M88 32 C94 40 98 48 100 58',
    highlight: 'M48 40 C60 32 86 32 98 42 L95 47 C84 38 62 38 50 45 Z',
  },
  ponytail: {
    back: 'M100 36 C122 30 136 44 132 70 C130 96 136 124 126 150 C120 132 118 112 114 96 C110 80 108 60 100 50 Z M70 22 C38 22 26 46 28 84 L32 110 L108 110 L112 84 C114 46 102 22 70 22 Z',
    front: 'M30 90 C26 56 42 28 70 28 C98 28 114 56 110 90 L104 70 L98 80 L92 62 C86 68 78 70 70 68 L72 58 C62 66 50 70 42 70 L38 82 Z',
    lock: 'M36 74 C32 90 34 104 38 114 C40 104 42 94 44 84 Z',
    strands: 'M60 32 C54 42 50 52 46 62 M86 32 C92 40 96 50 98 58 M120 60 C122 90 122 120 124 140',
    highlight: 'M44 44 C56 36 84 36 96 44 L94 49 C84 42 56 42 46 49 Z',
    bodyBack: 'M198 40 C214 60 214 90 204 120 C200 100 196 80 190 60 Z',
  },
};

function hairFill(d: CharacterDesign, id: string, y1: number, y2: number) {
  if (!d.hairTip) return { fill: d.hair, defs: '' };
  return {
    fill: `url(#${id}-hg)`,
    defs: `<linearGradient id="${id}-hg" gradientUnits="userSpaceOnUse" x1="0" y1="${y1}" x2="0" y2="${y2}"><stop offset="0" stop-color="${d.hair}"/><stop offset="0.55" stop-color="${d.hair}"/><stop offset="1" stop-color="${d.hairTip}"/></linearGradient>`,
  };
}

// ---------------------------------------------------------------- head

function eye(e: Expression, iris: string, glow: string, dx: number, id: string, female: boolean): string {
  const white =
    e === 'surprised'
      ? 'M66 94 C62 82 52 81 47 88 C50 97 60 100 66 94 Z'
      : e === 'angry'
        ? 'M66 92 C62 89 52 88 47 91 C50 96 60 98 66 94 Z'
        : e === 'sad'
          ? 'M66 91 C61 86 53 87 48 93 C52 98 61 99 66 94 Z'
          : 'M66 94 C62 86 52 85 47 90 C50 96 60 99 66 94 Z';
  const lash =
    e === 'surprised' ? 'M66 94 C62 82 52 81 47 88' : e === 'angry' ? 'M67 93 C62 88 52 87 46 91' : e === 'sad' ? 'M66 91 C61 86 53 87 47 93' : 'M66 94 C62 86 52 85 47 90';
  const brow =
    e === 'angry' ? 'M46 77 C53 77 60 80 67 85' : e === 'sad' ? 'M47 82 C53 81 60 78 65 75' : e === 'surprised' ? 'M47 75 C53 70 60 70 66 73' : e === 'powered' ? 'M46 78 C54 78 60 80 67 83' : 'M48 80 C53 77 60 77 65 79';
  const parts: string[] = [];
  if (e === 'smile') {
    // Happy closed eyes.
    parts.push(line('M47 94 C52 86 61 86 66 93', INK, 2.8));
    if (female) parts.push(line('M47 93 L43 91', INK, 1.8));
  } else {
    const ir = e === 'surprised' ? { rx: 4, ry: 4.6 } : { rx: 5.2, ry: 6 };
    const cx = 57 + dx;
    const cy = e === 'angry' ? 94 : 93;
    const col = e === 'powered' ? glow : iris;
    if (e === 'powered') parts.push(`<ellipse cx="57" cy="92" rx="12" ry="9" fill="${glow}" opacity="0.55" filter="url(#${id}-blur)"/>`);
    parts.push(`<path d="${white}" fill="#ffffff"/>`);
    parts.push(
      `<g clip-path="url(#${id}-eye-${e})">` +
        `<ellipse cx="${cx}" cy="${cy}" rx="${ir.rx}" ry="${ir.ry}" fill="${col}"/>` +
        `<path d="M${cx - ir.rx} ${cy} A${ir.rx} ${ir.ry} 0 0 1 ${cx + ir.rx} ${cy} Z" fill="${shade(col, -0.45)}" opacity="0.75"/>` +
        `<ellipse cx="${cx}" cy="${cy + 0.5}" rx="${ir.rx * 0.46}" ry="${ir.ry * 0.52}" fill="${e === 'powered' ? '#ffffff' : INK}" opacity="${e === 'powered' ? 0.85 : 1}"/>` +
        `<path d="M${cx - 3.6} ${cy + 3} Q${cx} ${cy + 5.4} ${cx + 3.6} ${cy + 3}" fill="none" stroke="${shade(col, 0.55)}" stroke-width="1.4"/>` +
        `<circle cx="${cx - 2}" cy="${cy - 2.6}" r="1.9" fill="#ffffff"/>` +
        `<circle cx="${cx + 2.2}" cy="${cy + 2.4}" r="0.9" fill="#ffffff"/>` +
        `</g>`,
    );
    parts.push(line(lash, INK, 2.8));
    if (female) parts.push(line(e === 'angry' ? 'M46 91 L42 89' : 'M47 90 L42.5 87.5', INK, 2));
    parts.push(line(e === 'sad' ? 'M49 95 C53 99 61 99 65 96' : 'M49 94 C53 98.5 61 99 65 96', INK, 0.9, ' opacity="0.7"'));
    if (e !== 'angry') parts.push(line('M63 87.5 C59 83.5 52 83.5 48 86.5', INK, 1, ' opacity="0.45"'));
    if (e === 'powered') parts.push(line('M47 90 C40 88 32 90 22 85', glow, 2.2, ` filter="url(#${id}-blur)"`), line('M47 90 C41 88.5 34 90 26 87', '#ffffff', 1, ' opacity="0.8"'));
    if (e === 'sad') parts.push(`<path d="M50 98 C48 103 47 106 49 108 C51 109 53 107 52 104 Z" fill="#bfe6ff" stroke="#6aaee0" stroke-width="0.8"/>`);
  }
  parts.push(line(brow, INK, 2.4, ' opacity="0.9"'));
  return parts.join('');
}

function mouth(e: Expression, lip: string): string {
  switch (e) {
    case 'smile':
      return `<path d="M61 113 Q70 125 79 113 Q70 117 61 113 Z" fill="#8a2f3c" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/><path d="M65 118 Q70 121.5 75 118 Q70 119 65 118 Z" fill="#e9798a"/>`;
    case 'blush':
      return line('M65 117 Q67.5 115 70 117 Q72.5 119 75 117', INK, 1.6);
    case 'surprised':
      return `<ellipse cx="70" cy="118" rx="3.6" ry="4.6" fill="#6e2433" stroke="${INK}" stroke-width="1.5"/>`;
    case 'angry':
      return `<path d="M61 114 L79 114 L77 121 L63 121 Z" fill="#ffffff" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>${line('M62 117.5 L78 117.5', INK, 0.9)}`;
    case 'sad':
      return line('M64 119.5 Q70 114.5 76 119.5', INK, 1.7);
    case 'powered':
      return line('M63 116 Q70 119.5 77 112.5', INK, 1.9);
    default:
      return `${line('M65 116 Q70 118.2 75 116', INK, 1.7)}<path d="M67 119.5 Q70 121 73 119.5" fill="none" stroke="${lip}" stroke-width="1.3" stroke-linecap="round"/>`;
  }
}

/** Head for one expression. `id` prefixes every internal SVG id. */
export function headSvg(d: CharacterDesign, e: Expression, id: string): string {
  const skin = d.skin;
  const skinSh = shade(skin, -0.22);
  const hairSh = shade(d.hair, -0.38);
  const hairHi = shade(d.hair, 0.5);
  const h = HAIR[d.hairStyle];
  const hf = hairFill(d, id, 20, 96);
  const female = d.sex === 'f';
  const glow = d.glow ?? '#5ff3ff';
  const eyeShapes = (['neutral', 'smile', 'blush', 'surprised', 'angry', 'sad', 'powered'] as Expression[])
    .filter((x) => x === e)
    .map((x) => {
      const white =
        x === 'surprised' ? 'M66 94 C62 82 52 81 47 88 C50 97 60 100 66 94 Z' : x === 'angry' ? 'M66 92 C62 89 52 88 47 91 C50 96 60 98 66 94 Z' : x === 'sad' ? 'M66 91 C61 86 53 87 48 93 C52 98 61 99 66 94 Z' : 'M66 94 C62 86 52 85 47 90 C50 96 60 99 66 94 Z';
      return `<clipPath id="${id}-eye-${x}"><path d="${white}"/></clipPath>`;
    })
    .join('');
  const defs = `${hf.defs}${eyeShapes}<filter id="${id}-blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.4"/></filter>`;
  const dx = e === 'blush' ? 2.6 : 1.2;
  const out: string[] = [];
  out.push(path(h.back, hf.fill));
  const backStrands = h.strands.split(' M').slice(2);
  if (backStrands.length) out.push(line(backStrands.map((x) => `M${x}`).join(' '), hairSh, 1.4, ' opacity="0.8"'));
  // Neck stub (continues into the body's neck).
  out.push(`<path d="M61 110 L61 160 L79 160 L79 110 Z" fill="${skin}"/>`, line('M61 112 L61 160 M79 112 L79 160', INK, 2.2));
  out.push(`<path d="M61 116 C66 130 74 130 79 116 L79 136 C72 142 68 142 61 136 Z" fill="${skinSh}"/>`);
  // Ears, face, cel shade under the fringe, cheeks.
  out.push(path('M40 86 C30 84 29 104 41 107 Z', skin), path(mirrorX('M40 86 C30 84 29 104 41 107 Z', 140), skin));
  out.push(path('M38 74 C38 44 102 44 102 74 C102 90 101 100 98 108 C92 120 80 130 70 133 C60 130 48 120 42 108 C39 100 38 90 38 74 Z', skin));
  out.push(`<path d="M38 64 C50 84 90 84 102 64 L102 56 L38 56 Z" fill="${skinSh}" opacity="0.75"/>`);
  out.push(`<path d="M98 100 C95 114 84 126 72 132 C82 124 92 114 96 98 Z" fill="${skinSh}" opacity="0.6"/>`);
  const blush = e === 'blush' ? 0.6 : female ? 0.28 : 0.12;
  out.push(`<ellipse cx="50" cy="106" rx="7" ry="3.4" fill="#ff7f9a" opacity="${blush}"/><ellipse cx="90" cy="106" rx="7" ry="3.4" fill="#ff7f9a" opacity="${blush}"/>`);
  if (e === 'blush') out.push(line('M45 105 L48 101 M49.5 106 L52.5 102 M54 106 L57 102 M85 106 L88 102 M89.5 106 L92.5 102 M94 105 L97 101', '#e0506c', 1.1));
  // Eyes (right eye mirrored, iris offset kept looking the same way).
  out.push(eye(e, d.eyes, glow, dx, id, female));
  out.push(`<g transform="translate(140 0) scale(-1 1)">${eye(e, d.eyes, glow, -dx, id, female)}</g>`);
  out.push(line('M71.5 101 L73 107 Q71.5 108.6 68.6 108', shade(skin, -0.5), 1.4));
  out.push(mouth(e, shade(skin, -0.3)));
  // Fringe and side locks over the face.
  if (h.lock) out.push(path(h.lock, hf.fill), path(mirrorX(h.lock, 140), hf.fill));
  out.push(path(h.front, hf.fill));
  out.push(line(h.strands.split(' M').slice(0, 2).join(' M'), hairSh, 1.4, ' opacity="0.85"'));
  out.push(`<path d="${h.highlight}" fill="${hairHi}" opacity="0.75"/>`);
  if (e === 'surprised') out.push(line('M24 70 L14 64 M22 82 L10 82 M116 70 L126 64 M118 82 L130 82', INK, 1.8));
  if (e === 'angry') out.push(line('M104 40 L112 36 M108 48 L116 46 M104 40 L106 32 M108 48 L112 54', '#e23a4b', 2));
  return svgDoc(HEAD_W, HEAD_H, `<g transform="translate(${HEAD_NECK.x} ${HEAD_NECK.y}) scale(${HEAD_SCALE}) translate(-70 -152)">${out.join('')}</g>`, defs);
}

// ---------------------------------------------------------------- body

interface Skeleton {
  shL: P;
  shR: P;
  elL: P;
  elR: P;
  wrL: P;
  wrR: P;
  hipL: P;
  hipR: P;
  knL: P;
  knR: P;
  anL: P;
  anR: P;
  sh: number;
  ww: number;
  hw: number;
}

function skeleton(sex: 'f' | 'm', pose: Pose, longSkirt: boolean): Skeleton {
  const sh = sex === 'f' ? 38 : 46;
  const ww = sex === 'f' ? 25 : 33;
  const hw = sex === 'f' ? 23 : 24;
  const y = 92;
  if (pose === 'action')
    return {
      sh,
      ww,
      hw,
      shL: [CX - sh, y],
      shR: [CX + sh, y],
      elL: [CX - sh - 22, 150],
      elR: [CX + sh + 38, 118],
      wrL: [CX - sh - 4, 198],
      wrR: [CX + sh + 74, 96],
      hipL: [CX - hw + 4, 214],
      hipR: [CX + hw - 4, 214],
      knL: longSkirt ? [CX - hw + 2, 310] : [CX - hw - 24, 304],
      knR: longSkirt ? [CX + hw - 2, 306] : [CX + hw + 22, 298],
      anL: longSkirt ? [CX - hw - 6, 396] : [CX - hw - 46, 396],
      anR: longSkirt ? [CX + hw + 4, 396] : [CX + hw + 36, 396],
    };
  return {
    sh,
    ww,
    hw,
    shL: [CX - sh, y],
    shR: [CX + sh, y],
    elL: [CX - sh - 9, 170],
    elR: [CX + sh + 9, 170],
    wrL: [CX - sh - 6, 244],
    wrR: [CX + sh + 6, 244],
    hipL: [CX - hw + 6, 214],
    hipR: [CX + hw - 6, 214],
    knL: [CX - hw + 8, 310],
    knR: [CX + hw - 8, 310],
    anL: [CX - hw + 10, 396],
    anR: [CX + hw - 10, 396],
  };
}

const seg = (a: P, b: P) => `M${n(a[0])} ${n(a[1])} L${n(b[0])} ${n(b[1])}`;
const lerp = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Limb drawn as ink outline strokes first, then the fill strokes on top (clean joints). */
function limb(a: P, b: P, c: P, w1: number, w2: number, color: string): string {
  return line(seg(a, b), INK, w1 + 4.4) + line(seg(b, c), INK, w2 + 4.4) + line(seg(a, b), color, w1) + line(seg(b, c), color, w2);
}

function hand(el: P, wr: P, skin: string, r: number): { svg: string; at: P } {
  const dx = wr[0] - el[0];
  const dy = wr[1] - el[1];
  const len = Math.hypot(dx, dy) || 1;
  const at: P = [wr[0] + (dx / len) * r * 0.8, wr[1] + (dy / len) * r * 0.8];
  return { svg: `<circle cx="${n(at[0])}" cy="${n(at[1])}" r="${r}" fill="${skin}" stroke="${INK}" stroke-width="2.2"/>`, at };
}

function shoe(an: P, color: string, sole: string): string {
  const [x, y] = an;
  return path(`M${n(x - 10)} ${n(y - 6)} L${n(x + 10)} ${n(y - 4)} C${n(x + 18)} ${n(y)} ${n(x + 20)} ${n(y + 10)} ${n(x + 14)} ${n(y + 14)} L${n(x - 11)} ${n(y + 14)} Z`, color) + line(`M${n(x - 10)} ${n(y + 12)} L${n(x + 15)} ${n(y + 12)}`, sole, 2.4);
}

export interface BodyArt {
  svg: string;
  hand: { x: number; y: number };
}

/** Body for one pose. `id` prefixes every internal SVG id. */
export function bodySvg(d: CharacterDesign, pose: Pose, id: string): BodyArt {
  const o = d.outfit;
  const s = skeleton(d.sex, pose, o.kind === 'robe' || o.kind === 'gown');
  const skin = d.skin;
  const skinSh = shade(skin, -0.22);
  const mainSh = shade(o.main, -0.28);
  const out: string[] = [];
  const defs: string[] = [`<filter id="${id}-glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.2"/></filter>`];
  const female = d.sex === 'f';
  const { sh, ww, hw } = s;
  // Torso outline (shoulders → waist → hips).
  const torso = `M${CX - sh} 88 C${CX - sh - 4} 120 ${CX - ww} 160 ${CX - ww} 192 L${CX - hw - 4} 224 L${CX + hw + 4} 224 L${CX + ww} 192 C${CX + ww} 160 ${CX + sh + 4} 120 ${CX + sh} 88 Q${CX} 76 ${CX - sh} 88 Z`;
  defs.push(`<clipPath id="${id}-torso"><path d="${torso}"/></clipPath>`);
  const celLeft = (fill: string, clip: string) => `<g clip-path="url(#${clip})"><path d="M0 0 L${CX - sh + 16} 0 L${CX - ww + 12} 200 L${CX - hw + 6} 420 L0 420 Z" fill="${fill}" opacity="0.85"/></g>`;

  // 1. Cape and long hair behind everything.
  if (o.kind === 'uniform') {
    const cape = `M${CX - sh - 4} 86 L${CX + sh + 4} 86 L${CX + sh + 44} 394 Q${CX} 410 ${CX - sh - 44} 394 Z`;
    out.push(path(cape, o.second), line(`M${CX - sh + 6} 100 L${CX - sh - 24} 388 M${CX + sh - 6} 100 L${CX + sh + 24} 388`, shade(o.second, -0.35), 3, ' opacity="0.7"'));
  }
  const hb = HAIR[d.hairStyle].bodyBack;
  if (hb) {
    const hf = hairFill(d, `${id}-b`, 40, 260);
    if (hf.defs) defs.push(hf.defs);
    out.push(path(hb, hf.fill));
  }

  // 2. Legs.
  const longSkirt = o.kind === 'robe' || o.kind === 'gown';
  const legColor = o.kind === 'blazer-f' || o.kind === 'jersey' ? skin : o.kind === 'uniform' ? o.main : o.second;
  const thigh = female ? 21 : 24;
  const calf = female ? 16 : 19;
  if (!longSkirt) {
    out.push(limb(s.hipL, s.knL, s.anL, thigh, calf, legColor), limb(s.hipR, s.knR, s.anR, thigh, calf, legColor));
    if (o.kind === 'blazer-f') out.push(line(seg(lerp(s.knL, s.anL, 0.12), s.anL), '#26305a', calf), line(seg(lerp(s.knR, s.anR, 0.12), s.anR), '#26305a', calf));
    if (o.kind === 'jersey') {
      out.push(line(seg(lerp(s.knL, s.anL, 0.45), s.anL), '#ffffff', calf), line(seg(lerp(s.knR, s.anR, 0.45), s.anR), '#ffffff', calf));
      out.push(line(seg(lerp(s.knL, s.anL, 0.47), lerp(s.knL, s.anL, 0.56)), o.trim, calf), line(seg(lerp(s.knR, s.anR, 0.47), lerp(s.knR, s.anR, 0.56)), o.trim, calf));
      out.push(`<ellipse cx="${n(s.knL[0])}" cy="${n(s.knL[1])}" rx="13" ry="11" fill="#f4f4f8" stroke="${INK}" stroke-width="2"/><ellipse cx="${n(s.knR[0])}" cy="${n(s.knR[1])}" rx="13" ry="11" fill="#f4f4f8" stroke="${INK}" stroke-width="2"/>`);
    }
    if (o.kind === 'uniform') out.push(line(seg(s.hipL, lerp(s.knL, s.anL, 0.3)), o.trim, 2.5), line(seg(s.hipR, lerp(s.knR, s.anR, 0.3)), o.trim, 2.5));
    if (o.kind === 'coat' || o.kind === 'uniform' || o.kind === 'cyber') {
      // Tall boots.
      const boot = o.kind === 'cyber' ? '#16141f' : '#1c1a22';
      out.push(line(seg(lerp(s.knL, s.anL, 0.25), s.anL), INK, calf + 6.4), line(seg(lerp(s.knR, s.anR, 0.25), s.anR), INK, calf + 6.4));
      out.push(line(seg(lerp(s.knL, s.anL, 0.27), s.anL), boot, calf + 2), line(seg(lerp(s.knR, s.anR, 0.27), s.anR), boot, calf + 2));
      if (o.kind === 'cyber' && o.accent) out.push(line(seg(lerp(s.knL, s.anL, 0.4), lerp(s.knL, s.anL, 0.9)), o.accent, 2.2, ` filter="url(#${id}-glow)"`), line(seg(lerp(s.knR, s.anR, 0.4), lerp(s.knR, s.anR, 0.9)), o.accent, 2.2, ` filter="url(#${id}-glow)"`));
    }
  }
  const shoeColor = o.kind === 'jersey' ? '#f6f6fb' : o.kind === 'blazer-f' || o.kind === 'blazer-m' ? '#5a3826' : o.kind === 'robe' ? '#d9c9f0' : o.kind === 'gown' ? '#f2c75c' : '#15131b';
  const sole = o.kind === 'jersey' ? o.trim : o.kind === 'cyber' && o.accent ? o.accent : '#0d0b12';
  out.push(shoe(s.anL, shoeColor, sole), shoe(s.anR, shoeColor, sole));

  // 3. Lower garments.
  if (o.kind === 'blazer-f') {
    const sk = `M${CX - ww - 1} 190 L${CX + ww + 1} 190 L${CX + ww + 26} 270 L${CX - ww - 26} 270 Z`;
    defs.push(`<clipPath id="${id}-skirt"><path d="${sk}"/></clipPath>`);
    out.push(path(sk, o.second), celLeft(shade(o.second, -0.3), `${id}-skirt`));
    const pleats = [-0.66, -0.33, 0, 0.33, 0.66].map((t) => `M${n(CX + t * ww)} 192 L${n(CX + t * (ww + 26))} 268`).join(' ');
    out.push(line(pleats, shade(o.second, -0.4), 1.5), line(`M${CX - ww - 24} 262 L${CX + ww + 24} 262`, o.trim, 2.5, ' opacity="0.8"'));
  }
  if (o.kind === 'jersey') {
    const sh2 = `M${CX - ww - 2} 194 L${CX + ww + 2} 194 L${CX + ww + 12} 262 L${CX + 4} 262 L${CX} 236 L${CX - 4} 262 L${CX - ww - 12} 262 Z`;
    out.push(path(sh2, o.second), line(`M${CX - ww - 6} 210 L${CX - ww - 10} 258 M${CX + ww + 6} 210 L${CX + ww + 10} 258`, o.trim, 3));
  }
  if (o.kind === 'robe') {
    const rb = `M${CX - ww - 2} 186 L${CX + ww + 2} 186 L${CX + ww + 44} 404 Q${CX} 412 ${CX - ww - 44} 404 Z`;
    defs.push(`<clipPath id="${id}-robe"><path d="${rb}"/></clipPath>`);
    out.push(path(rb, o.main), celLeft(mainSh, `${id}-robe`));
    out.push(`<path d="M${CX - 9} 190 L${CX + 9} 190 L${CX + 14} 406 L${CX - 14} 406 Z" fill="${o.trim}" stroke="${INK}" stroke-width="1.6"/>`);
    out.push(line(`M${CX - ww - 40} 392 Q${CX} 400 ${CX + ww + 40} 392`, o.trim, 4), line(`M${CX - 30} 210 L${CX - 44} 396 M${CX + 30} 210 L${CX + 44} 396`, mainSh, 1.4, ' opacity="0.7"'));
  }
  if (o.kind === 'gown') {
    const gw = `M${CX - ww} 186 C${CX - ww - 26} 250 ${CX - ww - 66} 330 ${CX - ww - 80} 408 L${CX + ww + 80} 408 C${CX + ww + 66} 330 ${CX + ww + 26} 250 ${CX + ww} 186 Z`;
    defs.push(`<clipPath id="${id}-gown"><path d="${gw}"/></clipPath>`);
    out.push(path(gw, o.main), celLeft(mainSh, `${id}-gown`));
    out.push(line(`M${CX - 8} 196 C${CX - 26} 280 ${CX - 50} 340 ${CX - 60} 404 M${CX + 14} 196 C${CX + 26} 280 ${CX + 40} 340 ${CX + 48} 404 M${CX - 24} 200 C${CX - 60} 290 ${CX - 84} 350 ${CX - 92} 404`, shade(o.main, -0.4), 1.6, ' opacity="0.8"'));
    out.push(line(`M${CX - ww - 78} 398 L${CX + ww + 78} 398`, o.second, 5), line(`M${CX - ww - 78} 398 L${CX + ww + 78} 398`, shade(o.second, 0.4), 1.2));
  }
  if (o.kind === 'coat') {
    const tl = `M${CX - ww} 188 L${CX - 2} 194 L${CX - 10} 338 L${CX - hw - 34} 330 Z`;
    const tr = `M${CX + ww} 188 L${CX + 2} 194 L${CX + 10} 338 L${CX + hw + 34} 330 Z`;
    out.push(path(tl, o.main), path(tr, o.main), line(`M${CX - 10} 336 L${CX - hw - 33} 328 M${CX + 10} 336 L${CX + hw + 33} 328 M${CX - 3} 196 L${CX - 10} 334 M${CX + 3} 196 L${CX + 10} 334`, o.trim, 2.2));
    out.push(`<path d="M${CX - ww + 4} 194 L${CX - 8} 198 L${CX - 14} 330 L${CX - hw - 26} 324 Z" fill="${mainSh}" opacity="0.7"/>`);
  }

  // 4. Neck, torso and details.
  out.push(`<path d="M${CX - 9} 50 L${CX - 9} 92 L${CX + 9} 92 L${CX + 9} 50 Z" fill="${skin}"/>`, line(`M${CX - 9} 50 L${CX - 9} 90 M${CX + 9} 50 L${CX + 9} 90`, INK, 2.2), `<path d="M${CX - 9} 50 L${CX + 9} 50 L${CX + 9} 64 Q${CX} 70 ${CX - 9} 64 Z" fill="${skinSh}"/>`);
  out.push(path(torso, o.main), celLeft(mainSh, `${id}-torso`));
  const tr: string[] = [];
  switch (o.kind) {
    case 'blazer-f':
    case 'blazer-m': {
      tr.push(`<path d="M${CX - 15} 80 L${CX} 150 L${CX + 15} 80 Z" fill="${o.accent ?? '#ffffff'}" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>`);
      if (o.kind === 'blazer-m') tr.push(path(`M${CX - 4} 88 L${CX + 4} 88 L${CX + 7} 136 L${CX} 146 L${CX - 7} 136 Z`, o.trim), line(`M${CX - 5} 104 L${CX + 6} 98 M${CX - 6} 118 L${CX + 6} 112 M${CX - 6} 132 L${CX + 6} 126`, shade(o.trim, 0.45), 1.6));
      else tr.push(path(`M${CX} 96 L${CX - 14} 88 L${CX - 14} 104 Z`, o.trim), path(`M${CX} 96 L${CX + 14} 88 L${CX + 14} 104 Z`, o.trim), path(`M${CX - 3} 96 L${CX - 7} 116 M${CX + 3} 96 L${CX + 7} 116`, 'none'), `<circle cx="${CX}" cy="96" r="3.4" fill="${shade(o.trim, -0.2)}" stroke="${INK}" stroke-width="1.6"/>`);
      tr.push(line(`M${CX - 16} 80 L${CX - 2} 152 L${CX - 24} 118 M${CX + 16} 80 L${CX + 2} 152 L${CX + 24} 118`, INK, 2));
      tr.push(`<circle cx="${CX + 6}" cy="166" r="2.8" fill="#f0c95a" stroke="${INK}" stroke-width="1.2"/><circle cx="${CX + 6}" cy="184" r="2.8" fill="#f0c95a" stroke="${INK}" stroke-width="1.2"/>`);
      tr.push(`<path d="M${CX - sh + 12} 118 L${CX - sh + 26} 118 L${CX - sh + 26} 132 Q${CX - sh + 19} 137 ${CX - sh + 12} 132 Z" fill="${o.trim}" stroke="${INK}" stroke-width="1.4"/>`);
      tr.push(line(`M${CX - ww + 4} 176 L${CX - 12} 176 M${CX + 12} 176 L${CX + ww - 4} 176`, INK, 1.4, ' opacity="0.6"'));
      break;
    }
    case 'coat': {
      tr.push(`<path d="M${CX - 12} 84 L${CX} 120 L${CX + 12} 84 Z" fill="${o.second}" stroke="${INK}" stroke-width="1.8"/>`);
      tr.push(path(`M${CX - 20} 64 L${CX - 26} 96 L${CX - 4} 124 L${CX - 12} 84 Z`, o.main), path(`M${CX + 20} 64 L${CX + 26} 96 L${CX + 4} 124 L${CX + 12} 84 Z`, o.main));
      tr.push(line(`M${CX - 20} 64 L${CX - 26} 96 L${CX - 4} 124 M${CX + 20} 64 L${CX + 26} 96 L${CX + 4} 124 M${CX - 3} 124 L${CX - 2} 192 M${CX + 3} 124 L${CX + 2} 192`, o.trim, 2.4, ` filter="url(#${id}-glow)"`));
      tr.push(line(`M${CX - 20} 64 L${CX - 26} 96 L${CX - 4} 124 M${CX + 20} 64 L${CX + 26} 96 L${CX + 4} 124`, shade(o.trim, 0.5), 1));
      tr.push(`<path d="M${CX - ww} 184 L${CX + ww} 184 L${CX + ww} 196 L${CX - ww} 196 Z" fill="#14121a" stroke="${INK}" stroke-width="1.6"/><rect x="${CX - 7}" y="182" width="14" height="16" rx="2" fill="${o.trim}" stroke="${INK}" stroke-width="1.4"/>`);
      break;
    }
    case 'robe': {
      tr.push(path(`M${CX - 16} 80 L${CX + 6} 150 L${CX + 16} 80 Q${CX} 92 ${CX - 16} 80 Z`, shade(o.main, -0.08)));
      tr.push(line(`M${CX - 16} 80 L${CX + 6} 150 M${CX + 16} 80 L${CX + 4} 112`, o.trim, 3.4));
      tr.push(`<path d="M${CX - ww} 176 L${CX + ww} 176 L${CX + ww} 192 L${CX - ww} 192 Z" fill="${o.trim}" stroke="${INK}" stroke-width="1.6"/>`, `<circle cx="${CX}" cy="184" r="5" fill="${o.second}" stroke="${INK}" stroke-width="1.4"/>`);
      break;
    }
    case 'gown': {
      tr.push(path(`M${CX - sh} 88 Q${CX} 76 ${CX + sh} 88 L${CX + sh - 8} 112 Q${CX} 126 ${CX - sh + 8} 112 Z`, skin));
      tr.push(`<path d="M${CX - sh + 2} 96 Q${CX} 86 ${CX + sh - 2} 96 L${CX + sh - 8} 112 Q${CX} 120 ${CX - sh + 8} 112 Z" fill="${skinSh}" opacity="0.35"/>`);
      tr.push(line(`M${CX - sh + 8} 112 Q${CX} 126 ${CX + sh - 8} 112`, o.second, 3.2), line(`M${CX - ww + 2} 186 L${CX + ww - 2} 186`, o.second, 3.4));
      tr.push(`<circle cx="${CX}" cy="128" r="4.5" fill="${o.second}" stroke="${INK}" stroke-width="1.4"/><path d="M${CX - 6} 136 L${CX} 176 L${CX + 6} 136" fill="none" stroke="${shade(o.main, -0.4)}" stroke-width="1.4"/>`);
      tr.push(`<path d="M${CX - 12} 100 L${CX - 8} 104 L${CX + 8} 104 L${CX + 12} 100" fill="none" stroke="#f7e7a8" stroke-width="1.6"/>`);
      break;
    }
    case 'uniform': {
      tr.push(path(`M${CX - 16} 60 L${CX - 18} 84 L${CX} 92 L${CX + 18} 84 L${CX + 16} 60 Z`, o.main), line(`M${CX - 18} 84 L${CX} 92 L${CX + 18} 84`, o.trim, 2.4));
      tr.push(path(`M${CX - sh + 4} 92 L${CX - sh + 20} 86 L${CX + ww + 2} 182 L${CX + ww - 14} 194 Z`, o.second), line(`M${CX - sh + 12} 89 L${CX + ww - 6} 188`, o.trim, 1.4));
      tr.push(line(`M${CX} 96 L${CX} 192`, INK, 1.6), [112, 132, 152, 172].map((y) => `<circle cx="${CX - 7}" cy="${y}" r="2.6" fill="${o.trim}" stroke="${INK}" stroke-width="1.1"/>`).join(''));
      tr.push(path(`M${CX - sh - 10} 84 L${CX - sh + 18} 82 L${CX - sh + 16} 96 L${CX - sh - 12} 98 Z`, o.trim), path(`M${CX + sh + 10} 84 L${CX + sh - 18} 82 L${CX + sh - 16} 96 L${CX + sh + 12} 98 Z`, o.trim));
      tr.push(line(`M${CX - sh - 10} 98 L${CX - sh - 12} 108 M${CX - sh - 4} 98 L${CX - sh - 5} 110 M${CX + sh + 10} 98 L${CX + sh + 12} 108 M${CX + sh + 4} 98 L${CX + sh + 5} 110`, o.trim, 1.6));
      tr.push(`<path d="M${CX - ww} 184 L${CX + ww} 184 L${CX + ww} 196 L${CX - ww} 196 Z" fill="${o.second}" stroke="${INK}" stroke-width="1.6"/>`);
      break;
    }
    case 'jersey': {
      tr.push(path(`M${CX - 16} 80 L${CX} 108 L${CX + 16} 80 Q${CX} 88 ${CX - 16} 80 Z`, skin), line(`M${CX - 17} 80 L${CX} 110 L${CX + 17} 80`, o.trim, 4));
      tr.push(line(`M${CX - sh + 2} 92 L${CX - ww + 2} 190 M${CX + sh - 2} 92 L${CX + ww - 2} 190`, o.trim, 5));
      tr.push(`<text x="${CX}" y="166" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="46" text-anchor="middle" fill="#ffffff" stroke="${INK}" stroke-width="2">${o.number ?? '7'}</text>`);
      break;
    }
    case 'cyber': {
      tr.push(`<path d="M${CX - ww - 1} 168 L${CX + ww + 1} 168 L${CX + ww} 192 L${CX + hw + 4} 224 L${CX - hw - 4} 224 L${CX - ww} 192 Z" fill="${o.second}" stroke="${INK}" stroke-width="2"/>`);
      tr.push(path(`M${CX - 18} 58 L${CX - 22} 92 L${CX} 100 L${CX + 22} 92 L${CX + 18} 58 Z`, o.main));
      const neon = o.accent ?? '#ff3fd2';
      tr.push(line(`M${CX - 22} 92 L${CX} 100 L${CX + 22} 92 M${CX - sh + 10} 100 L${CX - 10} 166 M${CX + sh - 10} 100 L${CX + 10} 166 M${CX - ww} 168 L${CX + ww} 168`, neon, 2.6, ` filter="url(#${id}-glow)"`));
      tr.push(line(`M${CX - 22} 92 L${CX} 100 L${CX + 22} 92 M${CX - sh + 10} 100 L${CX - 10} 166 M${CX + sh - 10} 100 L${CX + 10} 166 M${CX - ww} 168 L${CX + ww} 168`, shade(neon, 0.6), 1));
      tr.push(`<rect x="${CX + 10}" y="120" width="14" height="8" rx="2" fill="${neon}" opacity="0.9"/>`, line(`M${CX - hw} 206 L${CX + hw} 206`, neon, 1.6, ' opacity="0.8"'));
      break;
    }
    case 'mannequin': {
      tr.push(`<path d="M${CX - sh + 6} 128 L${CX + sh - 6} 128 L${CX + sh - 8} 142 L${CX - sh + 8} 142 Z" fill="${o.accent ?? o.trim}" stroke="${INK}" stroke-width="1.6"/>`);
      tr.push(line(`M${CX} 92 L${CX} 190`, shade(o.main, -0.3), 1.4));
      break;
    }
  }
  out.push(...tr);

  // 5. Arms (back arm first) and hands.
  const sleeve = o.kind === 'jersey' || o.kind === 'gown' ? skin : o.main;
  const upper = female ? 14 : 17;
  const fore = o.kind === 'robe' ? 24 : female ? 12 : 14;
  const handR = female ? 6.8 : 8;
  const arms = (a: P, b: P, c: P) => {
    let svg = limb(a, b, c, upper, fore, sleeve);
    if (o.kind === 'gown') svg += `<circle cx="${a[0]}" cy="${a[1] + 2}" r="13" fill="${o.main}" stroke="${INK}" stroke-width="2.2"/>` + line(seg(lerp(b, c, 0.78), lerp(b, c, 0.86)), o.second, fore + 1);
    if (o.kind === 'jersey') svg += line(seg(lerp(b, c, 0.8), lerp(b, c, 0.95)), o.trim, fore + 2);
    if (o.kind === 'cyber') svg += line(seg(a, lerp(b, c, 0.9)), o.accent ?? '#ff3fd2', 1.8, ` filter="url(#${id}-glow)"`);
    if (o.kind === 'blazer-f' || o.kind === 'blazer-m' || o.kind === 'uniform' || o.kind === 'coat') svg += line(seg(lerp(b, c, 0.86), lerp(b, c, 0.94)), o.kind === 'coat' ? o.trim : '#ffffff', fore + 1);
    if (o.kind === 'robe') svg += line(seg(lerp(b, c, 0.9), lerp(b, c, 0.98)), o.trim, fore);
    return svg;
  };
  out.push(arms(s.shL, s.elL, s.wrL));
  const hl = hand(s.elL, s.wrL, skin, handR);
  out.push(hl.svg);
  out.push(arms(s.shR, s.elR, s.wrR));
  const hr = hand(s.elR, s.wrR, skin, handR);
  out.push(hr.svg);
  if (o.kind === 'jersey' || o.kind === 'gown') out.push(line(seg(lerp(s.shR, s.elR, 0.1), lerp(s.shR, s.elR, 0.9)), skinSh, 3, ' opacity="0.6"'));

  return { svg: svgDoc(BODY_W, BODY_H, out.join(''), defs.join('')), hand: { x: n(hr.at[0]), y: n(hr.at[1]) } };
}

/** Reference sheet: neutral head on the standing body, in one image. */
export function referenceSvg(d: CharacterDesign, id: string): { svg: string; width: number; height: number } {
  const head = headSvg(d, 'neutral', `${id}-h`);
  const body = bodySvg(d, 'standing', `${id}-b`).svg;
  const top = BODY_NECK.y - HEAD_NECK.y; // negative: the head rises above the body canvas
  const H = BODY_H - top + 10;
  const inner = (svg: string) => svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
  const svg = svgDoc(
    BODY_W,
    H,
    `<rect width="${BODY_W}" height="${H}" fill="${mix('#ffffff', d.outfit.main, 0.08)}"/><g transform="translate(0 ${-top})">${inner(body)}</g><g transform="translate(${BODY_NECK.x - HEAD_NECK.x} 0)">${inner(head)}</g>`,
  );
  return { svg, width: BODY_W, height: H };
}
