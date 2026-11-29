// Small helpers for the bundled, procedurally drawn artwork (original PanelCraft art, CC0).

/** Deterministic PRNG (mulberry32) so bundled art is identical on every run. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function svgDoc(w: number, h: number, body: string, defs = ''): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${defs ? `<defs>${defs}</defs>` : ''}${body}</svg>`;
}

const hex = (c: string) => {
  const s = c.replace('#', '');
  const f = s.length === 3 ? s.split('').map((x) => x + x).join('') : s;
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16));
};
const toHex = (rgb: number[]) => `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

/** Mix two colours; t = 0 → a, 1 → b. */
export function mix(a: string, b: string, t: number): string {
  const x = hex(a);
  const y = hex(b);
  return toHex(x.map((v, i) => v + (y[i] - v) * t));
}

/** Darken (amount < 0, toward a cool shadow) or lighten (amount > 0, toward white). */
export function shade(c: string, amount: number): string {
  return amount < 0 ? mix(c, '#2a1840', -amount) : mix(c, '#ffffff', amount);
}

export const INK = '#1b1724';

/** Round a number for compact SVG output. */
export const n = (v: number) => Math.round(v * 10) / 10;

export const pts = (p: [number, number][]) => p.map(([x, y]) => `${n(x)} ${n(y)}`).join(' L ');
