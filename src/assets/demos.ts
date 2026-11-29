// Demo comics, built on request through ordinary domain commands. All art and stories are original.
import { executeCommand, type Command } from '../domain/commands';
import { readingOrder } from '../domain/resolve';
import type { BlendMode, BubbleKind, Framing, ID, LetterStyle, Project } from '../domain/types';
import { artByKey } from './art/backdrops';
import { DEMO_CAST, type DemoCastKey } from './art/cast';
import type { Expression, Pose } from './art/characters';
import { createBlankProject } from './blank';
import { artAsset, buildCharacter, insertArtCommands } from './library';

export interface DemoInfo {
  key: string;
  title: string;
  genre: string;
  blurb: string;
  /** Panel shown on the gallery card (reading-order index). */
  cover: number;
  accent: string;
}

type CastSpec = { who: DemoCastKey; x: number; facing?: 'left' | 'right'; scale?: number; y?: number; expression?: Expression; pose?: Pose };
type LineSpec =
  | { who: DemoCastKey; text: string; kind?: Extract<BubbleKind, 'speech' | 'thought' | 'shout' | 'whisper'>; at?: [number, number, number?] }
  | { caption: string; style?: string; at?: [number, number, number?] }
  | { sfx: string; style?: string; at?: [number, number, number?]; rot?: number }
  | { direction: string };

interface PanelSpec {
  height: number;
  framing: Framing;
  gap?: number;
  cast: CastSpec[];
  lines: LineSpec[];
  /** Panel-space background effect (above the scene backdrop, below the cast). */
  bg?: string;
  overlays?: (string | { key: string; blend?: BlendMode; opacity?: number })[];
  /** Prop in this panel: hidden, held (by the story or an explicit holder) or loose. */
  prop?: { visible: false } | { holder?: DemoCastKey | null; x?: number; y?: number; scale?: number };
  creature?: { x: number; y: number; scale: number };
  /** Record a story event before this panel (prop handoff). */
  handoff?: { to: DemoCastKey; note: string };
}

interface CharacterSpec {
  key: DemoCastKey;
  name: string;
  notes: string;
  traits: string[];
  outfit: string;
}

interface DemoSpec extends DemoInfo {
  episode: string;
  scene: string;
  backdrop: string;
  cast: CharacterSpec[];
  prop: { art: string; name: string; startsWith: DemoCastKey | null };
  styles?: LetterStyle[];
  panels: PanelSpec[];
}

const style = (id: string, name: string, p: Partial<LetterStyle>): LetterStyle => ({ id, name, font: 'Bangers', size: 60, weight: 400, italic: false, uppercase: true, color: '#d6402c', fill: '#ffffff', outline: '#1d1a24', ...p });
const SYSTEM = style('style_system', 'System window', { font: 'Comic Neue', size: 22, weight: 700, uppercase: false, color: '#dff8ff', fill: '#0d1a3a', outline: '#3fe0ff' });
const NIGHT_CAPTION = style('style_caption_night', 'Night caption', { font: 'Patrick Hand', size: 23, uppercase: false, color: '#ffffff', fill: '#1a1238', outline: '#8a5cff' });
const SFX_PINK = style('style_sfx_pink', 'SFX pink', { color: '#ff4f8a', outline: '#5a1030' });
const SFX_CYAN = style('style_sfx_cyan', 'SFX cyan', { color: '#7ff4ff', outline: '#0d1a3a', size: 72 });
const SFX_GOLD = style('style_sfx_gold', 'SFX gold', { color: '#ffd23f', outline: '#5a2a00', size: 72 });
const SFX_RED = style('style_sfx_red', 'SFX red', { color: '#ff3a4a', outline: '#2a0610', size: 80 });

const DEMO_SPECS: DemoSpec[] = [
  {
    key: 'rooftop',
    title: 'Petals on the Rooftop',
    genre: 'School romance',
    blurb: 'A love letter, a sunset rooftop and the longest ten seconds of Haneul’s life.',
    cover: 2,
    accent: '#ff6fa5',
    episode: 'Episode 1: The Note',
    scene: 'The rooftop after school',
    backdrop: 'rooftop-sunset',
    cast: [
      { key: 'haneul', name: 'Haneul', notes: 'Long chestnut hair. Writes letters she never sends — until today.', traits: ['long chestnut hair', 'red ribbon on her uniform', 'blushes up to her ears'], outfit: 'school uniform' },
      { key: 'jiwoo', name: 'Jiwoo', notes: 'Messy black hair. Pretends not to care, cares a lot.', traits: ['messy black hair', 'loosened red tie'], outfit: 'school uniform' },
    ],
    prop: { art: 'prop-love-letter', name: 'Love letter', startsWith: 'jiwoo' },
    styles: [SFX_PINK],
    panels: [
      {
        height: 900,
        framing: 'wide',
        cast: [
          { who: 'haneul', x: 300, facing: 'right', scale: 0.82 },
          { who: 'jiwoo', x: 500, facing: 'left', scale: 0.86, expression: 'neutral' },
        ],
        overlays: ['ov-petals'],
        prop: { visible: false },
        lines: [
          { caption: 'Seorin High. The rooftop nobody is supposed to use.', at: [20, 20, 420] },
          { who: 'haneul', text: 'You came. I wasn’t sure you’d read my note.', at: [40, 118, 330] },
        ],
      },
      {
        height: 820,
        framing: 'medium',
        cast: [
          { who: 'haneul', x: 250, facing: 'right' },
          { who: 'jiwoo', x: 520, facing: 'left', expression: 'surprised' },
        ],
        lines: [{ who: 'jiwoo', text: 'This letter… you wrote it? For me?', at: [330, 30, 300] }],
      },
      {
        height: 760,
        framing: 'close',
        bg: 'fx-shoujo-bokeh',
        overlays: [{ key: 'ov-sparkles', blend: 'screen' }],
        cast: [{ who: 'haneul', x: 400, facing: 'right', expression: 'blush' }],
        prop: { visible: false },
        lines: [
          { who: 'haneul', kind: 'thought', text: 'Say something. Anything!', at: [20, 24, 260] },
          { sfx: 'ba-dump', style: 'style_sfx_pink', at: [520, 40, 260], rot: 10 },
        ],
      },
      {
        // Haneul is drawn holding the letter here, which disagrees with the story: Continuity flags it.
        height: 820,
        framing: 'medium',
        cast: [
          { who: 'haneul', x: 260, facing: 'right', expression: 'angry', pose: 'action' },
          { who: 'jiwoo', x: 540, facing: 'left', expression: 'blush' },
        ],
        prop: { holder: 'haneul' },
        lines: [{ who: 'haneul', kind: 'shout', text: 'Then give it back if you don’t want it!', at: [360, 26, 320] }],
      },
      {
        height: 760,
        framing: 'close',
        bg: 'fx-golden-glow',
        overlays: [{ key: 'ov-sparkles', blend: 'screen' }],
        cast: [{ who: 'jiwoo', x: 400, facing: 'left', expression: 'smile' }],
        prop: { visible: false },
        lines: [{ who: 'jiwoo', text: 'I didn’t say that. I’ve read it eleven times.', at: [470, 30, 300] }],
      },
      {
        height: 1000,
        framing: 'wide',
        gap: 120,
        overlays: ['ov-flower-frame', 'ov-petals'],
        cast: [
          { who: 'haneul', x: 350, facing: 'right', scale: 0.8, expression: 'surprised' },
          { who: 'jiwoo', x: 450, facing: 'left', scale: 0.84, expression: 'smile' },
        ],
        prop: { visible: false },
        lines: [
          { who: 'haneul', text: '…Eleven?', at: [70, 150, 200] },
          { who: 'jiwoo', text: 'Twelve, after today.', at: [470, 220, 250] },
          { caption: 'The bell rang. Neither of them moved.', at: [180, 900, 440] },
        ],
      },
    ],
  },
  {
    key: 'gate',
    title: 'Gate Breaker',
    genre: 'Action fantasy',
    blurb: 'A B-rank gate that isn’t B-rank, a hunter who hates overtime, and one very bad monster.',
    cover: 4,
    accent: '#3fe0ff',
    episode: 'Episode 1: Off the Charts',
    scene: 'Old Seoul gate',
    backdrop: 'gate-night',
    cast: [
      { key: 'rhen', name: 'Rhen', notes: 'Silver spiky hair. Lightning-type hunter with a cyan-lit coat.', traits: ['spiky silver hair', 'cyan trim on a black coat', 'eyes glow when he uses a skill'], outfit: 'hunter coat' },
      { key: 'sera', name: 'Sera', notes: 'Lavender bob. Healer and gate analyst.', traits: ['lavender bob', 'white robe with gold trim'], outfit: 'healer robe' },
    ],
    prop: { art: 'prop-sword', name: 'Storm blade', startsWith: 'rhen' },
    styles: [SYSTEM, NIGHT_CAPTION, SFX_CYAN, SFX_RED],
    panels: [
      {
        height: 1000,
        framing: 'wide',
        cast: [
          { who: 'sera', x: 150, facing: 'right', scale: 0.78 },
          { who: 'rhen', x: 260, facing: 'right', scale: 0.82 },
        ],
        lines: [
          { caption: '[SYSTEM] A B-rank gate has opened in Old Seoul. Hunters on site: 2.', style: 'style_system', at: [150, 24, 500] },
          { who: 'sera', text: 'These readings are off the charts. This isn’t B-rank.', at: [20, 150, 300] },
        ],
      },
      {
        height: 820,
        framing: 'medium',
        overlays: [{ key: 'ov-lightning', blend: 'screen' }],
        cast: [{ who: 'rhen', x: 400, facing: 'right', expression: 'powered' }],
        lines: [{ who: 'rhen', text: 'Then I’ll rank it myself.', at: [30, 40, 250] }],
      },
      {
        height: 1000,
        framing: 'wide',
        creature: { x: 560, y: 360, scale: 1 },
        overlays: [{ key: 'ov-lightning', blend: 'screen', opacity: 0.8 }],
        cast: [{ who: 'rhen', x: 240, facing: 'right', scale: 0.8, pose: 'action', expression: 'angry' }],
        lines: [{ sfx: 'GRRRAAAH', style: 'style_sfx_red', at: [250, 40, 520], rot: -6 }],
      },
      {
        height: 760,
        framing: 'close',
        bg: 'fx-speed-radial',
        overlays: [{ key: 'ov-aura', blend: 'screen' }],
        cast: [{ who: 'rhen', x: 400, facing: 'right', expression: 'powered' }],
        prop: { visible: false },
        lines: [
          { caption: '[SKILL] Thunder Step — activated.', style: 'style_system', at: [30, 26, 330] },
          { sfx: 'ZZT', style: 'style_sfx_cyan', at: [560, 560, 200], rot: 12 },
        ],
      },
      {
        height: 1100,
        framing: 'wide',
        bg: 'fx-impact',
        creature: { x: 600, y: 330, scale: 0.9 },
        overlays: [{ key: 'ov-energy-slash', blend: 'screen' }],
        cast: [{ who: 'rhen', x: 300, facing: 'right', scale: 0.86, pose: 'action', expression: 'powered' }],
        lines: [{ sfx: 'KRAAANG!', style: 'style_sfx_cyan', at: [240, 40, 520], rot: -8 }],
      },
      {
        height: 820,
        framing: 'medium',
        overlays: [{ key: 'ov-sparkles', blend: 'screen' }],
        cast: [{ who: 'sera', x: 400, facing: 'left', expression: 'surprised' }],
        prop: { visible: false },
        lines: [{ who: 'sera', kind: 'shout', text: 'One hit?! Who ARE you?', at: [470, 40, 300] }],
      },
      {
        height: 760,
        framing: 'close',
        cast: [{ who: 'rhen', x: 400, facing: 'left', expression: 'smile' }],
        prop: { visible: false },
        lines: [
          { who: 'rhen', text: 'Just a guy who hates overtime.', at: [470, 30, 300] },
          { caption: '[SYSTEM] Gate cleared. Reward: ???', style: 'style_system', at: [20, 640, 360] },
        ],
      },
    ],
  },
  {
    key: 'duchess',
    title: 'The Duchess Returns',
    genre: 'Romance fantasy',
    blurb: 'She died at this palace once. Back three years early, Elara has a plan — and a prince who wasn’t in it.',
    cover: 4,
    accent: '#f2c75c',
    episode: 'Episode 1: Second Spring',
    scene: 'The imperial rose garden',
    backdrop: 'palace-garden',
    cast: [
      { key: 'elara', name: 'Elara', notes: 'Wavy gold hair, crimson gown. Remembers her first life.', traits: ['wavy gold hair', 'emerald eyes', 'crimson gown with gold trim'], outfit: 'crimson gown' },
      { key: 'kael', name: 'Kael', notes: 'Crown prince. Navy hair, white dress uniform with a navy cape.', traits: ['swept navy hair', 'gold eyes', 'white uniform, navy cape'], outfit: 'dress uniform' },
    ],
    prop: { art: 'prop-rose', name: 'Red rose', startsWith: 'kael' },
    styles: [SFX_GOLD],
    panels: [
      {
        height: 900,
        framing: 'wide',
        overlays: [{ key: 'ov-sparkles', blend: 'screen', opacity: 0.8 }],
        cast: [{ who: 'elara', x: 400, facing: 'right', scale: 0.82 }],
        prop: { visible: false },
        lines: [
          { caption: 'In my first life, I died at this palace.', at: [20, 24, 380] },
          { caption: 'In my second, I came back three years early.', at: [400, 800, 380] },
        ],
      },
      {
        height: 760,
        framing: 'close',
        bg: 'fx-dramatic',
        cast: [{ who: 'elara', x: 400, facing: 'right', expression: 'powered' }],
        prop: { visible: false },
        lines: [{ who: 'elara', kind: 'thought', text: 'This time, I choose who I marry.', at: [20, 28, 280] }],
      },
      {
        height: 860,
        framing: 'medium',
        cast: [
          { who: 'elara', x: 250, facing: 'right', expression: 'neutral' },
          { who: 'kael', x: 540, facing: 'left', expression: 'smile' },
        ],
        lines: [{ who: 'kael', text: 'Lady Elara. You dropped this.', at: [300, 30, 280] }],
      },
      {
        height: 760,
        framing: 'close',
        cast: [{ who: 'elara', x: 400, facing: 'right', expression: 'surprised' }],
        prop: { visible: false },
        lines: [
          { who: 'elara', kind: 'thought', text: 'Crown Prince Kael?! He was supposed to hate me!', at: [20, 24, 300] },
          { sfx: '!!', style: 'style_sfx_gold', at: [620, 60, 140], rot: 8 },
        ],
      },
      {
        height: 860,
        framing: 'medium',
        bg: 'fx-golden-glow',
        overlays: ['ov-flower-frame'],
        cast: [{ who: 'kael', x: 400, facing: 'left', expression: 'blush' }],
        lines: [{ who: 'kael', text: 'Would you walk with me? Just to the fountain.', at: [460, 50, 300] }],
      },
      {
        height: 1000,
        framing: 'wide',
        handoff: { to: 'elara', note: 'Kael gives Elara the rose' },
        overlays: [{ key: 'ov-sparkles', blend: 'screen' }],
        cast: [
          { who: 'elara', x: 340, facing: 'right', scale: 0.8, expression: 'smile' },
          { who: 'kael', x: 470, facing: 'left', scale: 0.86, expression: 'smile' },
        ],
        lines: [
          { who: 'elara', text: 'Just to the fountain.', at: [40, 170, 240] },
          { caption: 'Plans change.', at: [520, 900, 240] },
        ],
      },
    ],
  },
  {
    key: 'spike',
    title: 'Last Spike',
    genre: 'Sports',
    blurb: 'Set point in the regional finals. One toss, three steps, and a jump Daon has missed a hundred times.',
    cover: 3,
    accent: '#ff7a3a',
    episode: 'Episode 1: Set Point',
    scene: 'Regional finals',
    backdrop: 'gym-court',
    cast: [
      { key: 'daon', name: 'Daon', notes: 'Orange messy hair, #7. Jumps higher than he can land.', traits: ['messy orange hair', 'red jersey #7', 'white knee pads'], outfit: 'red jersey' },
      { key: 'yuri', name: 'Yuri', notes: 'Black ponytail, setter, #11. Never wastes a word.', traits: ['black ponytail', 'blue jersey #11', 'yellow wristbands'], outfit: 'blue jersey' },
    ],
    prop: { art: 'prop-volleyball', name: 'Volleyball', startsWith: 'yuri' },
    styles: [SFX_GOLD, SFX_RED],
    panels: [
      {
        height: 900,
        framing: 'wide',
        cast: [
          { who: 'daon', x: 290, facing: 'right', scale: 0.8 },
          { who: 'yuri', x: 510, facing: 'left', scale: 0.78 },
        ],
        lines: [
          { caption: 'Regional finals. Set point. 24–23.', at: [20, 24, 360] },
          { sfx: 'WAAAAH', style: 'style_sfx_gold', at: [420, 30, 360], rot: 6 },
        ],
      },
      {
        height: 820,
        framing: 'medium',
        cast: [{ who: 'yuri', x: 400, facing: 'left', expression: 'angry' }],
        lines: [{ who: 'yuri', kind: 'shout', text: 'Daon! Trust your timing!', at: [470, 40, 300] }],
      },
      {
        height: 760,
        framing: 'close',
        bg: 'fx-speed-horizontal',
        cast: [{ who: 'daon', x: 400, facing: 'right', expression: 'powered' }],
        prop: { visible: false },
        lines: [{ who: 'daon', kind: 'thought', text: 'Three steps. Jump. Don’t think.', at: [20, 30, 260] }],
      },
      {
        height: 1100,
        framing: 'wide',
        bg: 'fx-speed-radial',
        handoff: { to: 'daon', note: 'Yuri sets the ball for Daon' },
        cast: [{ who: 'daon', x: 360, facing: 'right', scale: 0.92, y: 520, pose: 'action', expression: 'powered' }],
        prop: { holder: 'daon' },
        lines: [{ sfx: 'BAM!!', style: 'style_sfx_red', at: [440, 60, 320], rot: -10 }],
      },
      {
        height: 820,
        framing: 'medium',
        bg: 'fx-golden-glow',
        overlays: [{ key: 'ov-sparkles', blend: 'screen' }],
        cast: [{ who: 'yuri', x: 400, facing: 'left', expression: 'surprised' }],
        prop: { visible: false },
        lines: [{ who: 'yuri', kind: 'shout', text: 'IT’S IN!!', at: [470, 50, 240] }],
      },
      {
        height: 900,
        framing: 'wide',
        overlays: [{ key: 'ov-sparkles', blend: 'screen' }],
        cast: [
          { who: 'daon', x: 330, facing: 'right', scale: 0.82, expression: 'smile', pose: 'action' },
          { who: 'yuri', x: 470, facing: 'left', scale: 0.78, expression: 'smile' },
        ],
        prop: { visible: false },
        lines: [
          { who: 'daon', text: 'We did it… we actually did it!', at: [30, 150, 300] },
          { caption: 'Final score: 25–23.', at: [520, 820, 240] },
        ],
      },
    ],
  },
  {
    key: 'neon',
    title: 'Neon Requiem',
    genre: 'Cyberpunk',
    blurb: 'Neo-Busan, 2089. A stolen chip holds every memory they erased from Vex — and the drones want it back.',
    cover: 4,
    accent: '#ff3fd2',
    episode: 'Episode 1: Rain Signal',
    scene: 'Back alley, Neo-Busan',
    backdrop: 'neon-alley',
    cast: [
      { key: 'vex', name: 'Vex', notes: 'Black hair with magenta tips. Courier with missing memories.', traits: ['black hair, magenta tips', 'neon-lined jacket'], outfit: 'neon jacket' },
      { key: 'nova', name: 'Nova', notes: 'Teal bob, hacker. Always three moves ahead.', traits: ['teal bob', 'teal neon trim'], outfit: 'neon jacket' },
    ],
    prop: { art: 'prop-data-chip', name: 'Memory chip', startsWith: 'nova' },
    styles: [NIGHT_CAPTION, SFX_PINK, SFX_RED],
    panels: [
      {
        height: 1000,
        framing: 'wide',
        overlays: ['ov-rain'],
        cast: [
          { who: 'vex', x: 320, facing: 'right', scale: 0.82 },
          { who: 'nova', x: 490, facing: 'left', scale: 0.78 },
        ],
        prop: { visible: false },
        lines: [{ caption: 'Neo-Busan, 2089. It never stops raining here.', style: 'style_caption_night', at: [20, 24, 420] }],
      },
      {
        height: 820,
        framing: 'medium',
        overlays: ['ov-rain'],
        cast: [{ who: 'nova', x: 400, facing: 'left', expression: 'neutral' }],
        lines: [{ who: 'nova', text: 'This chip holds every memory they erased from you.', at: [470, 40, 300] }],
      },
      {
        height: 760,
        framing: 'close',
        overlays: ['ov-rain'],
        cast: [{ who: 'vex', x: 400, facing: 'right', expression: 'sad' }],
        prop: { visible: false },
        lines: [{ who: 'vex', text: 'Why would you steal that… for me?', at: [20, 30, 270] }],
      },
      {
        height: 860,
        framing: 'medium',
        overlays: ['ov-alarm', 'ov-rain'],
        cast: [{ who: 'nova', x: 400, facing: 'left', expression: 'surprised' }],
        prop: { visible: false },
        lines: [
          { who: 'nova', kind: 'shout', text: 'Drones! They tracked the signal!', at: [470, 40, 300] },
          { sfx: 'WEE-OOO', style: 'style_sfx_red', at: [20, 640, 360], rot: -6 },
        ],
      },
      {
        height: 1100,
        framing: 'wide',
        bg: 'fx-speed-horizontal',
        overlays: [{ key: 'ov-energy-slash', blend: 'screen' }, 'ov-rain'],
        cast: [{ who: 'vex', x: 330, facing: 'right', scale: 0.9, pose: 'action', expression: 'powered' }],
        prop: { visible: false },
        lines: [
          { sfx: 'SHHK', style: 'style_sfx_pink', at: [460, 60, 300], rot: -12 },
          { who: 'vex', text: 'Run. I’ll hold them off.', at: [30, 200, 250] },
        ],
      },
      {
        height: 760,
        framing: 'close',
        overlays: [{ key: 'ov-sparkles', blend: 'screen' }, 'ov-rain'],
        cast: [{ who: 'nova', x: 400, facing: 'left', expression: 'smile' }],
        prop: { visible: false },
        lines: [{ who: 'nova', text: 'Not this time. We run together.', at: [470, 30, 300] }],
      },
    ],
  },
];

export const DEMOS: DemoInfo[] = DEMO_SPECS.map(({ key, title, genre, blurb, cover, accent }) => ({ key, title, genre, blurb, cover, accent }));

/** Build a demo comic as a new project (fresh ID every time). */
export async function buildDemo(key: string): Promise<{ project: Project; blobs: Map<string, Blob> }> {
  const spec = DEMO_SPECS.find((d) => d.key === key);
  if (!spec) throw new Error(`Unknown demo “${key}”.`);
  let p = createBlankProject(spec.title);
  const blobs = new Map<string, Blob>();
  const run = (c: Command) => {
    const r = executeCommand(p, c);
    if (!r.ok) throw new Error(`Demo setup failed (${c.type}): ${r.error}`);
    p = r.project;
  };
  const batch = (label: string, commands: Command[]) => commands.length && run({ type: 'batch', label, commands });

  run({ type: 'renameChapter', chapterId: 'ch_1', title: spec.episode });
  run({ type: 'updateScene', sceneId: 'sc_1', patch: { title: spec.scene } });
  for (const s of spec.styles ?? []) run({ type: 'upsertStyle', style: s });

  // Cast.
  const ids = {} as Record<DemoCastKey, ID>;
  for (const c of spec.cast) {
    const id = `char_${c.key}`;
    const built = await buildCharacter(DEMO_CAST[c.key], { id, name: c.name, notes: c.notes, traits: c.traits, outfit: c.outfit });
    built.blobs.forEach((b, h) => blobs.set(h, b));
    batch(`Create ${c.name}`, built.commands);
    ids[c.key] = id;
  }
  const art = async (k: string) => {
    const a = await artAsset(k);
    blobs.set(a.meta.hash, a.blob);
    return { piece: artByKey(k)!, meta: a.meta };
  };

  // Backdrop and the tracked prop.
  const bd = await art(spec.backdrop);
  batch('Backdrop', insertArtCommands(p, bd.piece, bd.meta, { sceneId: 'sc_1', panelId: null }).commands);
  const pr = await art(spec.prop.art);
  const propId = 'prop_1';
  batch('Prop', [{ type: 'registerAsset', meta: pr.meta }, { type: 'addProp', id: propId, name: spec.prop.name, asset: pr.meta.hash }, { type: 'setInitialProp', sceneId: 'sc_1', propId, holder: spec.prop.startsWith ? ids[spec.prop.startsWith] : null }]);

  // Panels.
  for (const [i, ps] of spec.panels.entries()) {
    const panelId = `panel_${i + 1}`;
    run({ type: 'insertBeat', sceneId: 'sc_1', index: i, framing: ps.framing, height: ps.height, stage: ps.cast.map((c) => ids[c.who]), panelId, beatId: `beat_${i + 1}` });
    const cmds: Command[] = [];
    if (ps.gap !== undefined) cmds.push({ type: 'setPanel', panelId, patch: { gap: ps.gap } });
    const panel = () => p.panels[panelId];
    for (const c of ps.cast) {
      const inst = panel().characters.find((x) => x.characterId === ids[c.who])!;
      cmds.push({ type: 'setInstance', panelId, instanceId: inst.id, patch: { x: c.x, facing: c.facing ?? (c.x < 400 ? 'right' : 'left'), scale: c.scale ?? 1, ...(c.y !== undefined ? { y: c.y } : {}) } });
      const look: Record<string, string> = {};
      if (c.expression && c.expression !== 'neutral') look.expression = c.expression;
      if (c.pose && c.pose !== 'standing') look.pose = c.pose;
      if (Object.keys(look).length) cmds.push({ type: 'setLook', panelId, instanceId: inst.id, look });
    }
    if (ps.prop && 'visible' in ps.prop) cmds.push({ type: 'setProp', panelId, propId, patch: { visible: false } });
    else if (ps.prop) {
      const holder = ps.prop.holder === undefined ? undefined : ps.prop.holder === null ? null : ids[ps.prop.holder];
      const patch = { ...(ps.prop.x !== undefined ? { x: ps.prop.x } : {}), ...(ps.prop.y !== undefined ? { y: ps.prop.y } : {}), ...(ps.prop.scale !== undefined ? { scale: ps.prop.scale } : {}) };
      cmds.push({ type: 'setProp', panelId, propId, patch, ...(holder !== undefined ? { holder } : {}) });
    }
    batch(`Stage panel ${i + 1}`, cmds);
    if (ps.handoff) run({ type: 'addContinuityEvent', panelId, fact: { kind: 'propHolder', propId }, value: ids[ps.handoff.to], note: ps.handoff.note });

    // Art layers: creature first, then the effect background (which then sits below it).
    if (ps.creature) {
      const cr = await art('creature-gate-beast');
      const layerId = `ly_beast_${i + 1}`;
      batch('Creature', [...insertArtCommands(p, cr.piece, cr.meta, { sceneId: 'sc_1', panelId }, 'creature', { layerId }).commands, { type: 'updateLayer', panelId, layerId, patch: { x: ps.creature.x, y: ps.creature.y, scale: ps.creature.scale } }]);
    }
    if (ps.bg) {
      const fx = await art(ps.bg);
      batch('Panel background', insertArtCommands(p, fx.piece, fx.meta, { sceneId: 'sc_1', panelId }, 'panel-background').commands);
    }
    for (const o of ps.overlays ?? []) {
      const spec2 = typeof o === 'string' ? { key: o } : o;
      const ov = await art(spec2.key);
      batch('Overlay', insertArtCommands(p, ov.piece, ov.meta, { sceneId: 'sc_1', panelId }, 'overlay', { blend: spec2.blend, opacity: spec2.opacity }).commands);
    }

    // Script lines and lettering.
    const beatId = `beat_${i + 1}`;
    for (const l of ps.lines) {
      if ('direction' in l) {
        run({ type: 'addLine', beatId, line: { kind: 'direction', text: l.direction } });
        continue;
      }
      const line = 'who' in l ? ({ kind: 'dialogue', speakerId: ids[l.who], text: l.text } as const) : 'caption' in l ? ({ kind: 'caption', text: l.caption } as const) : ({ kind: 'sfx', text: l.sfx } as const);
      run({ type: 'addLine', beatId, line });
      const lineId = p.beats[beatId].lineIds.at(-1)!;
      const b = panel().bubbles.find((x) => x.lineId === lineId);
      if (!b) continue;
      const patch: Parameters<typeof setBubble>[0] = {};
      if (l.at) Object.assign(patch, { x: l.at[0], y: l.at[1], ...(l.at[2] ? { width: l.at[2] } : {}) });
      if ('who' in l && l.kind && l.kind !== 'speech') Object.assign(patch, { kind: l.kind, styleId: `style_${l.kind}` });
      if ('style' in l && l.style) patch.styleId = l.style;
      if ('rot' in l && l.rot !== undefined) patch.rotation = l.rot;
      if (Object.keys(patch).length) run(setBubble(patch, panelId, b.id));
    }
  }
  // Demos open at revision 0 with nothing to undo.
  return { project: { ...p, revision: 0 }, blobs };
}

function setBubble(patch: Partial<{ x: number; y: number; width: number; kind: BubbleKind; styleId: string; rotation: number }>, panelId: ID, bubbleId: ID): Command {
  return { type: 'setBubble', panelId, bubbleId, patch };
}

export function coverPanelId(project: Project, info: DemoInfo): ID {
  const order = readingOrder(project);
  return order[Math.min(info.cover, order.length - 1)];
}
