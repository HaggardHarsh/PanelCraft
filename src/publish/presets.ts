// New Comic presets: publishing formats with editable sample layouts, built through domain commands.
import { createBlankProject } from '../assets/blank';
import { executeCommand, newId, type Command } from '../domain/commands';
import { LEGACY_OUTPUT } from '../domain/migrate';
import { PANEL_HEIGHT_MAX, PANEL_HEIGHT_MIN, PANEL_WIDTH, type ID, type OutputProfile, type PrintLayout, type PrintSlot, type PrintTemplate, type Project, type ReadingDirection } from '../domain/types';

export interface Preset {
  id: string;
  family: 'Manga' | 'Manhwa / webtoon' | 'Manhua' | 'Western / custom';
  name: string;
  /** Trim, drawing resolution and export described separately, as shown in New Comic. */
  trim: string;
  drawing: string;
  export: string;
  density: number;
  output: OutputProfile;
  /** Sample layouts offered for this preset (first is the default). */
  layouts: string[];
  custom?: boolean;
}

// ---------------------------------------------------------------- page layouts

/** Rows top to bottom; each row lists frame widths in reading order (relative within the row). */
export interface PageLayoutDef {
  id: string;
  name: string;
  description: string;
  rows: { h: number; cols: number[] }[];
  /** One frame covering the bleed box (splash page). */
  fullBleed?: boolean;
}

export const PAGE_LAYOUTS: PageLayoutDef[] = [
  { id: 'classic', name: 'Five-frame page', description: 'Two frames, a wide frame, two frames', rows: [{ h: 70, cols: [90, 64] }, { h: 80, cols: [1] }, { h: 75, cols: [64, 90] }] },
  { id: 'splash', name: 'Splash page', description: 'One frame to the bleed edge', rows: [{ h: 1, cols: [1] }], fullBleed: true },
  { id: 'four-grid', name: 'Four-panel grid', description: 'Two by two', rows: [{ h: 1, cols: [1, 1] }, { h: 1, cols: [1, 1] }] },
  { id: 'six-panel', name: 'Six-panel page', description: 'Three rows of two', rows: [{ h: 1, cols: [1, 1] }, { h: 1, cols: [1, 1] }, { h: 1, cols: [1, 1] }] },
  { id: 'dialogue', name: 'Dialogue page', description: 'Two-shot, wide reaction, close-ups', rows: [{ h: 30, cols: [1, 1] }, { h: 36, cols: [1] }, { h: 34, cols: [55, 45] }] },
  { id: 'action', name: 'Action page', description: 'Wide establishing, big hit, two reactions', rows: [{ h: 36, cols: [1] }, { h: 38, cols: [62, 38] }, { h: 26, cols: [40, 60] }] },
];

export const VERTICAL_LAYOUT = { id: 'episode-opener', name: 'Vertical episode opener', description: 'Tall establishing panel, a beat, a close-up, a pause and a cliffhanger' };

/** Frames for a layout on a page, in reading order (right-to-left rows start at the right edge). */
export function layoutFrames(def: PageLayoutDef, t: PrintTemplate, reading: ReadingDirection): Omit<PrintSlot, 'id' | 'panelId'>[] {
  if (def.fullBleed) return [{ x: -t.bleed, y: -t.bleed, w: t.pageW + 2 * t.bleed, h: t.pageH + 2 * t.bleed, fit: 'cover' }];
  const innerW = t.pageW - 2 * t.margin;
  const innerH = t.pageH - 2 * t.margin - t.gutter * (def.rows.length - 1);
  const totalH = def.rows.reduce((a, r) => a + r.h, 0);
  const out: Omit<PrintSlot, 'id' | 'panelId'>[] = [];
  let y = t.margin;
  for (const row of def.rows) {
    const h = (innerH * row.h) / totalH;
    const avail = innerW - t.gutter * (row.cols.length - 1);
    const sum = row.cols.reduce((a, b) => a + b, 0);
    let along = 0;
    for (const c of row.cols) {
      const w = (avail * c) / sum;
      const x = reading === 'rtl' ? t.margin + innerW - along - w : t.margin + along;
      out.push({ x: round(x), y: round(y), w: round(w), h: round(h), fit: 'cover' });
      along += w + t.gutter;
    }
    y += h + t.gutter;
  }
  return out;
}
const round = (v: number) => Math.round(v * 100) / 100;

/** Panel height that matches a frame's aspect, so Draw Panel by Panel shows what the page shows. */
export function panelHeightForFrame(w: number, h: number) {
  return Math.round(Math.max(PANEL_HEIGHT_MIN, Math.min(PANEL_HEIGHT_MAX, (PANEL_WIDTH * h) / w)));
}

// ---------------------------------------------------------------- presets

const MM_PER_IN = 25.4;
const PAGE_LAYOUT_IDS = PAGE_LAYOUTS.map((l) => l.id);

function paged(id: string, label: string, page: PrintTemplate, reading: ReadingDirection, format: 'pdf' | 'png', destination: string): OutputProfile {
  return { version: 1, presetId: id, label, format: 'paged', reading, page, export: { kind: 'print', format, destination } };
}
function vertical(id: string, label: string, width: number, maxSliceHeight: number, destination: string, maxFileBytes?: number): OutputProfile {
  return { version: 1, presetId: id, label, format: 'vertical', reading: 'ltr', page: null, export: { kind: 'strips', width, maxSliceHeight, destination, ...(maxFileBytes ? { maxFileBytes } : {}) } };
}
/** A page described in pixels (digital pages): mm at the given PPI, no bleed or crop marks. */
function pxPage(w: number, h: number, ppi = 300): PrintTemplate {
  return { pageW: (w / ppi) * MM_PER_IN, pageH: (h / ppi) * MM_PER_IN, margin: 8, gutter: 3, bleed: 0, ppi, cropMarks: false };
}
const px = (mm: number, ppi: number) => Math.round((mm / MM_PER_IN) * ppi).toLocaleString('en');
const sheet = (t: PrintTemplate) => {
  const slug = t.cropMarks ? 6 : 0;
  return `${px(t.pageW + 2 * (t.bleed + slug), t.ppi)} × ${px(t.pageH + 2 * (t.bleed + slug), t.ppi)} px`;
};

function mangaPrint(id: string, size: string, w: number, h: number): Preset {
  const page: PrintTemplate = { pageW: w, pageH: h, margin: Math.round(w * 0.066), gutter: 4, bleed: 3, ppi: 600, cropMarks: true };
  return {
    id,
    family: 'Manga',
    name: `Manga print (${size})`,
    trim: `${size} ${w} × ${h} mm trim, 3 mm bleed per side, crop marks`,
    drawing: 'Panels drawn at 2,400 px across; pages render at 600 PPI for monochrome (300 PPI for colour: change it in Publish)',
    export: `PDF or PNG pages at 600 PPI · ${sheet(page)} with bleed and slug`,
    density: 3,
    output: paged(id, `Manga print · ${size}, right-to-left`, page, 'rtl', 'pdf', 'Print (PDF with trim and bleed boxes)'),
    layouts: PAGE_LAYOUT_IDS,
  };
}

function manuscript(id: string, size: string, w: number, h: number): Preset {
  const page: PrintTemplate = { pageW: w, pageH: h, margin: 20, gutter: 5, bleed: 3, ppi: 600, cropMarks: true };
  return {
    id,
    family: 'Manga',
    name: `Manga manuscript (${size})`,
    trim: `${size} ${w} × ${h} mm manuscript canvas; enter the publisher's trim and guides in Publish → Print pages`,
    drawing: '600 PPI monochrome manuscript',
    export: `PDF or PNG pages · ${sheet(page)}`,
    density: 3,
    output: paged(id, `Manga manuscript · ${size}, right-to-left`, page, 'rtl', 'pdf', 'Manuscript (PDF or PNG)'),
    layouts: PAGE_LAYOUT_IDS,
  };
}

function western(id: string, name: string, page: PrintTemplate, trim: string): Preset {
  return {
    id,
    family: 'Western / custom',
    name,
    trim,
    drawing: 'Panels drawn at 1,600 px across; pages render at 300 PPI (colour)',
    export: `PDF or PNG pages at 300 PPI · ${sheet(page)} with bleed and slug`,
    density: 2,
    output: paged(id, `${name}, left-to-right`, page, 'ltr', 'pdf', 'Print (PDF with trim and bleed boxes)'),
    layouts: PAGE_LAYOUT_IDS,
  };
}

const MANHUA_PAGE = pxPage(1600, 2400);

export const PRESETS: Preset[] = [
  mangaPrint('manga-b5', 'JIS B5', 182, 257),
  mangaPrint('manga-a5', 'A5', 148, 210),
  mangaPrint('manga-b6', 'JIS B6', 128, 182),
  manuscript('manga-manuscript-b4', 'JIS B4', 257, 364),
  manuscript('manga-manuscript-a4', 'A4', 210, 297),
  {
    id: 'vertical-webtoon',
    family: 'Manhwa / webtoon',
    name: 'Vertical episode (WEBTOON CANVAS)',
    trim: 'No trim: continuous vertical scroll',
    drawing: '1,600 px-wide master',
    export: 'WEBTOON CANVAS: 800 px wide, slices up to 1,280 px high, cut between panels',
    density: 2,
    output: vertical('vertical-webtoon', 'Vertical episode · WEBTOON CANVAS', 800, 1280, 'WEBTOON CANVAS'),
    layouts: [VERTICAL_LAYOUT.id],
  },
  {
    id: 'vertical-tapas',
    family: 'Manhwa / webtoon',
    name: 'Vertical episode (Tapas)',
    trim: 'No trim: continuous vertical scroll',
    drawing: '1,600 px-wide master',
    export: 'Tapas: 940 px wide, files checked against the 10 MB upload limit (slices up to 4,000 px, a PanelCraft default)',
    density: 2,
    output: vertical('vertical-tapas', 'Vertical episode · Tapas', 940, 4000, 'Tapas', 10_000_000),
    layouts: [VERTICAL_LAYOUT.id],
  },
  {
    id: 'manhua-pages',
    family: 'Manhua',
    name: 'Manhua digital pages',
    trim: '1,600 × 2,400 px pages, no bleed',
    drawing: 'Panels drawn at 1,600 px across',
    export: 'PNG pages at 1,600 × 2,400 px (within Bilibili’s recommended width 800–2,500 px and height under 4,000 px)',
    density: 2,
    output: paged('manhua-pages', 'Manhua · digital pages', MANHUA_PAGE, 'ltr', 'png', 'Bilibili Manga (pages)'),
    layouts: PAGE_LAYOUT_IDS,
  },
  {
    id: 'manhua-vertical',
    family: 'Manhua',
    name: 'Manhua vertical scroll',
    trim: 'No trim: continuous vertical scroll',
    drawing: '1,600 px-wide master',
    export: '1,600 px wide, slices under 4,000 px high (Bilibili slices long strips on upload)',
    density: 2,
    output: vertical('manhua-vertical', 'Manhua · vertical scroll', 1600, 3999, 'Bilibili Manga (vertical)'),
    layouts: [VERTICAL_LAYOUT.id],
  },
  western('us-comic', 'US comic', { pageW: 168.3, pageH: 260.4, margin: 12, gutter: 4, bleed: 3.175, ppi: 300, cropMarks: true }, '6.625 × 10.25 in trim (168.3 × 260.4 mm), 1/8 in bleed'),
  western('a4', 'A4 comic', { pageW: 210, pageH: 297, margin: 14, gutter: 5, bleed: 3, ppi: 300, cropMarks: true }, 'A4 210 × 297 mm trim, 3 mm bleed'),
  western('us-letter', 'US Letter comic', { pageW: 215.9, pageH: 279.4, margin: 14, gutter: 5, bleed: 3.175, ppi: 300, cropMarks: true }, '8.5 × 11 in trim (215.9 × 279.4 mm), 1/8 in bleed'),
  {
    id: 'custom',
    family: 'Western / custom',
    name: 'Custom size',
    trim: 'Your dimensions in mm, inches or pixels',
    drawing: 'Panels drawn at 1,600 px across; pages render at your PPI',
    export: 'PDF or PNG pages at your size and resolution',
    density: 2,
    output: paged('custom', 'Custom page', { pageW: 180, pageH: 260, margin: 12, gutter: 4, bleed: 3, ppi: 300, cropMarks: true }, 'ltr', 'pdf', 'Print (PDF with trim and bleed boxes)'),
    layouts: PAGE_LAYOUT_IDS,
    custom: true,
  },
];

export interface CustomSize {
  width: number;
  height: number;
  unit: 'mm' | 'in' | 'px';
  ppi: number;
  bleed: number;
  reading: ReadingDirection;
}

/** Template for custom dimensions (pixels become mm at the chosen PPI, with no bleed). */
export function customTemplate(c: CustomSize): PrintTemplate {
  const mm = (v: number) => (c.unit === 'mm' ? v : c.unit === 'in' ? v * MM_PER_IN : (v / c.ppi) * MM_PER_IN);
  const w = mm(c.width);
  const h = mm(c.height);
  const ppi = Math.max(72, Math.min(1200, Math.round(c.ppi)));
  const bleed = c.unit === 'px' ? 0 : Math.max(0, Math.min(20, c.bleed));
  return { pageW: Math.max(50, Math.min(1000, w)), pageH: Math.max(50, Math.min(1000, h)), margin: Math.round(Math.min(w, h) * 0.06), gutter: 4, bleed, ppi, cropMarks: c.unit !== 'px' };
}

export const VERTICAL_PANELS: { height: number; gap: number; framing: 'wide' | 'medium' | 'close' }[] = [
  { height: 1200, gap: 120, framing: 'wide' },
  { height: 700, gap: 60, framing: 'medium' },
  { height: 900, gap: 40, framing: 'close' },
  { height: 500, gap: 160, framing: 'wide' },
  { height: 1100, gap: 60, framing: 'medium' },
];

/**
 * Commands that append a page in the given layout: one new panel per frame at the end of the scene,
 * plus the page in the chapter's layout (created if needed). Used by New Comic and “Add page”.
 */
export function addPageCommands(p: Project, sceneId: ID, layoutId: string, template?: PrintTemplate, reading?: ReadingDirection): Command[] {
  const def = PAGE_LAYOUTS.find((l) => l.id === layoutId) ?? PAGE_LAYOUTS[0];
  const scene = p.scenes[sceneId];
  const existing = Object.values(p.printLayouts).find((l) => l.chapterId === scene.chapterId);
  const t = existing?.template ?? template ?? p.output.page;
  if (!t) throw new Error('This comic has no page format.');
  const dir = existing?.reading ?? reading ?? p.output.reading;
  const frames = layoutFrames(def, t, dir);
  const at = scene.beatIds.length;
  const cmds: Command[] = [];
  const slots: PrintSlot[] = frames.map((f, i) => {
    const panelId = newId('panel');
    cmds.push({ type: 'insertBeat', sceneId, index: at + i, height: panelHeightForFrame(f.w, f.h), framing: def.fullBleed ? 'wide' : i === 0 ? 'wide' : 'medium', panelId, beatId: newId('beat'), stage: [] });
    return { ...f, id: newId('slot'), panelId };
  });
  const page = { id: newId('pg'), slots };
  const layout: PrintLayout = existing ? { ...existing, pages: [...existing.pages, page] } : { id: newId('pl'), name: 'Pages', chapterId: scene.chapterId, template: { ...t }, reading: dir, pages: [page] };
  cmds.push({ type: 'upsertPrintLayout', layout });
  return cmds;
}

/** Page layout holding a panel, if any (paged comics place panels by putting them in a page slot). */
export function pageOfPanel(p: Project, panelId: ID): { layout: PrintLayout; page: number } | null {
  for (const layout of Object.values(p.printLayouts)) {
    const page = layout.pages.findIndex((pg) => pg.slots.some((s) => s.panelId === panelId));
    if (page >= 0) return { layout, page };
  }
  return null;
}

/**
 * Put an existing panel that is on no page onto a new splash page at the end of its chapter's layout
 * (the layout is created if the chapter has none). One command, so one undo step.
 */
export function placePanelOnPageCommand(p: Project, sceneId: ID, panelId: ID): Command {
  const scene = p.scenes[sceneId];
  const existing = Object.values(p.printLayouts).find((l) => l.chapterId === scene.chapterId);
  const t = existing?.template ?? p.output.page;
  if (!t) throw new Error('This comic has no page format.');
  const dir = existing?.reading ?? p.output.reading;
  const def = PAGE_LAYOUTS.find((l) => l.id === 'splash')!;
  const [frame] = layoutFrames(def, t, dir);
  const page = { id: newId('pg'), slots: [{ ...frame, id: newId('slot'), panelId }] };
  const layout: PrintLayout = existing
    ? { ...existing, pages: [...existing.pages, page] }
    : { id: newId('pl'), name: 'Pages', chapterId: scene.chapterId, template: { ...t }, reading: dir, pages: [page] };
  return { type: 'upsertPrintLayout', layout };
}

/** A new comic in the preset's format, blank or with a sample layout (`layoutId`). */
export function createFromPreset(presetId: string, layoutId: string | null, opts: { title?: string; custom?: CustomSize } = {}): Project {
  const preset = PRESETS.find((p) => p.id === presetId);
  if (!preset) return createBlankProject(opts.title, LEGACY_OUTPUT);
  let output = structuredClone(preset.output);
  if (preset.custom && opts.custom) output = { ...output, page: customTemplate(opts.custom), reading: opts.custom.reading, label: `Custom page · ${opts.custom.width} × ${opts.custom.height} ${opts.custom.unit}` };
  let p = { ...createBlankProject(opts.title, output), canvas: { density: preset.density } };
  const run = (c: Command) => {
    const r = executeCommand(p, c);
    if (!r.ok) throw new Error(`Preset setup failed: ${r.error}`);
    p = r.project;
  };
  if (output.format === 'paged' && output.page) {
    if (layoutId) run({ type: 'batch', label: 'Sample page', commands: addPageCommands(p, 'sc_1', layoutId) });
    else run({ type: 'upsertPrintLayout', layout: { id: 'pl_1', name: 'Pages', chapterId: 'ch_1', template: { ...output.page }, reading: output.reading, pages: [] } });
  } else if (layoutId) {
    VERTICAL_PANELS.forEach((v, i) => {
      run({ type: 'insertBeat', sceneId: 'sc_1', index: i, height: v.height, framing: v.framing, panelId: `panel_${i + 1}`, beatId: `beat_${i + 1}`, stage: [] });
      run({ type: 'setPanel', panelId: `panel_${i + 1}`, patch: { gap: v.gap } });
    });
  }
  return { ...p, revision: 0 };
}

export const layoutName = (id: string) => (id === VERTICAL_LAYOUT.id ? VERTICAL_LAYOUT.name : (PAGE_LAYOUTS.find((l) => l.id === id)?.name ?? id));
