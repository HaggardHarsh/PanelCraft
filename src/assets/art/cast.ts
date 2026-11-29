import type { CharacterDesign } from './characters';

/** Original demo cast (style-inspired by webtoon/manhwa conventions; not based on any existing character). */
export const DEMO_CAST = {
  haneul: { sex: 'f', skin: '#f6d5c0', hair: '#8a5236', hairStyle: 'long', eyes: '#8a4f2c', outfit: { kind: 'blazer-f', main: '#34427e', second: '#8c3b4f', trim: '#e8475f' } },
  jiwoo: { sex: 'm', skin: '#f0cdb5', hair: '#1f1b2a', hairStyle: 'messy', eyes: '#4a3326', outfit: { kind: 'blazer-m', main: '#34427e', second: '#4a4e62', trim: '#c9384c' } },
  rhen: { sex: 'm', skin: '#eec9b0', hair: '#dde3ef', hairStyle: 'spiky', eyes: '#3a6fb0', glow: '#4ff0ff', outfit: { kind: 'coat', main: '#1f1f2b', second: '#2c2d3c', trim: '#3fe0ff' } },
  sera: { sex: 'f', skin: '#f8dccb', hair: '#b9a3e8', hairStyle: 'bob', eyes: '#7d5bd0', glow: '#d2b4ff', outfit: { kind: 'robe', main: '#f6f3fc', second: '#8f6be0', trim: '#e2b75a' } },
  elara: { sex: 'f', skin: '#f9dccc', hair: '#f2c35b', hairStyle: 'wavy', eyes: '#2f8f7a', glow: '#ffe27a', outfit: { kind: 'gown', main: '#c4243f', second: '#f2c75c', trim: '#f2c75c' } },
  kael: { sex: 'm', skin: '#f2cfb8', hair: '#28376a', hairStyle: 'swept', eyes: '#c9a640', glow: '#ffd75e', outfit: { kind: 'uniform', main: '#f4f5fa', second: '#22305e', trim: '#e7bf4f' } },
  daon: { sex: 'm', skin: '#e9b994', hair: '#f07a2a', hairStyle: 'messy', eyes: '#6b3a1e', glow: '#ffb347', outfit: { kind: 'jersey', main: '#e8343e', second: '#1f2440', trim: '#ffffff', number: '7' } },
  yuri: { sex: 'f', skin: '#f3cdb4', hair: '#2b2233', hairStyle: 'ponytail', eyes: '#4a2f2a', glow: '#7fd4ff', outfit: { kind: 'jersey', main: '#2f6fe0', second: '#1f2440', trim: '#ffd23f', number: '11' } },
  vex: { sex: 'm', skin: '#e6c0a6', hair: '#2a2438', hairTip: '#ff3fd2', hairStyle: 'swept', eyes: '#9a4fd6', glow: '#ff4fe0', outfit: { kind: 'cyber', main: '#1d1b2e', second: '#2b2a40', trim: '#ff3fd2', accent: '#ff3fd2' } },
  nova: { sex: 'f', skin: '#f1d2c2', hair: '#2fd3c7', hairStyle: 'bob', eyes: '#1fa8a0', glow: '#5ff8ff', outfit: { kind: 'cyber', main: '#232036', second: '#2f2c46', trim: '#3ff0e0', accent: '#3ff0e0' } },
} satisfies Record<string, CharacterDesign>;

export type DemoCastKey = keyof typeof DEMO_CAST;

const STAND_IN_ACCENTS = ['#ff6b8b', '#4fb3ff', '#ffc94f', '#6fdc8c', '#b48cff', '#ff9a4f'];
const STAND_IN_HAIR: CharacterDesign['hairStyle'][] = ['messy', 'bob', 'swept', 'long', 'spiky', 'ponytail'];

/** Neutral stand-in figure for speakers who have no art yet (Comic Chat flow). */
export function standInDesign(index: number): CharacterDesign {
  const accent = STAND_IN_ACCENTS[index % STAND_IN_ACCENTS.length];
  return {
    sex: index % 2 ? 'f' : 'm',
    skin: '#e9dccf',
    hair: '#6d6a7a',
    hairStyle: STAND_IN_HAIR[index % STAND_IN_HAIR.length],
    eyes: '#4a4658',
    glow: accent,
    outfit: { kind: 'mannequin', main: '#c9ccd6', second: '#8a8fa0', trim: accent, accent },
  };
}
