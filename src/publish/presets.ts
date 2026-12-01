// New Comic presets: publishing formats with editable sample layouts, built through domain commands.
import { createBlankProject } from '../assets/blank';
import { executeCommand, type Command } from '../domain/commands';
import { LEGACY_OUTPUT } from '../domain/migrate';
import { PANEL_HEIGHT_MAX, PANEL_HEIGHT_MIN, PANEL_WIDTH, type OutputProfile, type PrintLayout, type PrintSlot, type Project } from '../domain/types';

export interface Preset {
  id: string;
  family: string;
  name: string;
  /** Trim, drawing resolution and export described separately, as shown in New Comic. */
  trim: string;
  drawing: string;
  export: string;
  density: number;
  output: OutputProfile;
  sample: string;
}

/** JIS B5 manga page: 182 × 257 mm trim, 3 mm bleed, right-to-left, 600 PPI monochrome. */
const MANGA_B5: OutputProfile = {
  version: 1,
  presetId: 'manga-b5',
  label: 'Manga page · JIS B5, right-to-left',
  format: 'paged',
  reading: 'rtl',
  page: { pageW: 182, pageH: 257, margin: 12, gutter: 4, bleed: 3, ppi: 600, cropMarks: true },
  export: { kind: 'print', format: 'pdf', destination: 'Print (PDF with trim and bleed boxes)' },
};

/** Vertical episode drawn on a 1,600 px master, exported for WEBTOON CANVAS (800 px wide, slices ≤ 1,280 px). */
const VERTICAL: OutputProfile = {
  version: 1,
  presetId: 'vertical-webtoon',
  label: 'Vertical episode · WEBTOON CANVAS',
  format: 'vertical',
  reading: 'ltr',
  page: null,
  export: { kind: 'strips', width: 800, maxSliceHeight: 1280, destination: 'WEBTOON CANVAS' },
};

export const PRESETS: Preset[] = [
  {
    id: 'manga-b5',
    family: 'Manga',
    name: 'Manga page (JIS B5)',
    trim: '182 × 257 mm trim, 3 mm bleed per side, crop marks',
    drawing: 'Panels drawn at 2,400 px across; pages render at 600 PPI (monochrome)',
    export: 'PDF or PNG pages at 600 PPI · 4,724 × 6,496 px with bleed and slug',
    density: 3,
    output: MANGA_B5,
    sample: 'Five-frame page, read right to left: two frames, a wide frame, two frames',
  },
  {
    id: 'vertical-webtoon',
    family: 'Manhwa / webtoon',
    name: 'Vertical episode',
    trim: 'No trim: continuous vertical scroll',
    drawing: '1,600 px-wide master',
    export: 'WEBTOON CANVAS: 800 px wide, slices up to 1,280 px high, cut between panels',
    density: 2,
    output: VERTICAL,
    sample: 'Episode opener: tall establishing panel, a beat, a close-up, a pause and a cliffhanger',
  },
];

/** Frames of the sample B5 page, in reading order (right-to-left: the first frame is top right). */
const B5_FRAMES: Omit<PrintSlot, 'id' | 'panelId' | 'fit'>[] = [
  { x: 80, y: 12, w: 90, h: 70 },
  { x: 12, y: 12, w: 64, h: 70 },
  { x: 12, y: 86, w: 158, h: 80 },
  { x: 106, y: 170, w: 64, h: 75 },
  { x: 12, y: 170, w: 90, h: 75 },
];

const VERTICAL_PANELS: { height: number; gap: number; framing: 'wide' | 'medium' | 'close' }[] = [
  { height: 1200, gap: 120, framing: 'wide' },
  { height: 700, gap: 60, framing: 'medium' },
  { height: 900, gap: 40, framing: 'close' },
  { height: 500, gap: 160, framing: 'wide' },
  { height: 1100, gap: 60, framing: 'medium' },
];

/** Panel height that matches a frame's aspect, so Draw Panel by Panel shows what the page shows. */
export function panelHeightForFrame(w: number, h: number) {
  return Math.round(Math.max(PANEL_HEIGHT_MIN, Math.min(PANEL_HEIGHT_MAX, (PANEL_WIDTH * h) / w)));
}

/** A new comic in the preset's format, blank or with the editable sample layout. */
export function createFromPreset(presetId: string, sample: boolean, title = 'Untitled comic'): Project {
  const preset = PRESETS.find((p) => p.id === presetId);
  let p = createBlankProject(title, preset?.output ?? LEGACY_OUTPUT);
  if (!preset) return p;
  p = { ...p, canvas: { density: preset.density } };
  const run = (c: Command) => {
    const r = executeCommand(p, c);
    if (!r.ok) throw new Error(`Preset setup failed: ${r.error}`);
    p = r.project;
  };
  if (preset.output.format === 'paged' && preset.output.page) {
    const t = preset.output.page;
    const frames = sample ? B5_FRAMES : [];
    frames.forEach((f, i) => run({ type: 'insertBeat', sceneId: 'sc_1', index: i, height: panelHeightForFrame(f.w, f.h), framing: i === 2 ? 'wide' : 'medium', panelId: `panel_${i + 1}`, beatId: `beat_${i + 1}`, stage: [] }));
    const layout: PrintLayout = {
      id: 'pl_1',
      name: 'Pages',
      chapterId: 'ch_1',
      template: { ...t },
      reading: preset.output.reading,
      pages: [{ id: 'pg_1', slots: frames.map((f, i) => ({ ...f, id: `slot_${i + 1}`, panelId: `panel_${i + 1}`, fit: 'cover' })) }],
    };
    run({ type: 'upsertPrintLayout', layout });
  } else if (sample) {
    VERTICAL_PANELS.forEach((v, i) => {
      run({ type: 'insertBeat', sceneId: 'sc_1', index: i, height: v.height, framing: v.framing, panelId: `panel_${i + 1}`, beatId: `beat_${i + 1}`, stage: [] });
      run({ type: 'setPanel', panelId: `panel_${i + 1}`, patch: { gap: v.gap } });
    });
  }
  return { ...p, revision: 0 };
}
