import { creditsText, projectCredits } from '../catalog/client';
import { newId } from '../domain/commands';
import { chapterPanels } from '../domain/resolve';
import { PANEL_WIDTH, type ID, type PrintLayout, type PrintSlot, type PrintTemplate, type Project, type ReadingDirection } from '../domain/types';
import { compositePlan } from '../render/compositor';
import { buildRenderPlan, type RenderPlan } from '../render/plan';
import { metrics, type MainThreadResources } from '../render/service';
import { preflightPlans, ExportError } from '../render/canvasExport';

export const MM_PER_IN = 25.4;
export const mmToPx = (mm: number, ppi: number) => Math.round((mm / MM_PER_IN) * ppi);
const MARK = 6; // crop-mark slug, mm

/** Auto-place a chapter's panels onto pages: rows per page, panels per row, aspect-aware heights. */
export function autoLayout(project: Project, chapterId: ID, template: PrintTemplate, rowPattern: number[], name = 'Print layout', reading: ReadingDirection = project.output.reading): PrintLayout {
  const panels = chapterPanels(project, chapterId);
  const innerW = template.pageW - 2 * template.margin;
  const innerH = template.pageH - 2 * template.margin;
  const pages: PrintLayout['pages'] = [];
  let i = 0;
  let p = 0;
  while (i < panels.length) {
    const rows = rowPattern.length ? rowPattern : [1];
    const rowCounts = rows.map((n, r) => Math.min(n, Math.max(0, panels.length - i - rows.slice(0, r).reduce((a, b) => a + b, 0)))).filter((n) => n > 0);
    // Row heights proportional to the tallest panel aspect in the row.
    let k = i;
    const rowAspects = rowCounts.map((n) => {
      const slice = panels.slice(k, k + n);
      k += n;
      const cellW = (innerW - template.gutter * (n - 1)) / n;
      return Math.max(...slice.map((pp) => (pp.height / PANEL_WIDTH) * cellW));
    });
    const totalH = rowAspects.reduce((a, b) => a + b, 0) + template.gutter * (rowCounts.length - 1);
    const s = Math.min(1, innerH / totalH);
    const slots: PrintSlot[] = [];
    let y = template.margin + (innerH - totalH * s) / 2;
    rowCounts.forEach((n, r) => {
      const h = rowAspects[r] * s;
      const cellW = (innerW - template.gutter * (n - 1)) / n;
      for (let c = 0; c < n; c++) {
        // Right-to-left pages read each row from the right edge.
        const col = reading === 'rtl' ? n - 1 - c : c;
        slots.push({ id: newId('slot'), panelId: panels[i].id, x: template.margin + col * (cellW + template.gutter), y, w: cellW, h, fit: 'cover' });
        i++;
      }
      y += h + template.gutter;
    });
    pages.push({ id: newId('pg'), slots });
    p++;
    if (p > 500) break;
  }
  return { id: newId('pl'), name, chapterId, template: { ...template }, pages, reading };
}

export interface SlotGeometry {
  /** Pixel rect of the slot on the page canvas. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Scale from panel units to page pixels, and offset of the panel inside the slot. */
  scale: number;
  ox: number;
  oy: number;
  /** Native raster pixels per printed inch (paint layers). */
  effectivePpi: number;
}

export function pageSizePx(t: PrintTemplate) {
  const slug = t.cropMarks ? MARK : 0;
  return { w: mmToPx(t.pageW + 2 * (t.bleed + slug), t.ppi), h: mmToPx(t.pageH + 2 * (t.bleed + slug), t.ppi), originMm: t.bleed + slug };
}

export function slotGeometry(project: Project, t: PrintTemplate, slot: PrintSlot): SlotGeometry {
  const { originMm } = pageSizePx(t);
  const panel = project.panels[slot.panelId];
  const x = mmToPx(slot.x + originMm, t.ppi);
  const y = mmToPx(slot.y + originMm, t.ppi);
  const w = mmToPx(slot.w, t.ppi);
  const h = mmToPx(slot.h, t.ppi);
  const ph = panel?.height ?? 600;
  const scale = slot.fit === 'cover' ? Math.max(w / PANEL_WIDTH, h / ph) : Math.min(w / PANEL_WIDTH, h / ph);
  const ox = (w - PANEL_WIDTH * scale) / 2;
  const oy = (h - ph * scale) / 2;
  // Printed inches across the panel's full width.
  const panelInches = (PANEL_WIDTH * scale) / t.ppi;
  return { x, y, w, h, scale, ox, oy, effectivePpi: Math.round((PANEL_WIDTH * project.canvas.density) / panelInches) };
}

export interface PrintIssue {
  page: number;
  level: 'error' | 'warn';
  message: string;
}

export function preflightPrint(project: Project, layout: PrintLayout): PrintIssue[] {
  const out: PrintIssue[] = [];
  layout.pages.forEach((pg, pi) => {
    for (const s of pg.slots) {
      if (!project.panels[s.panelId]) {
        out.push({ page: pi + 1, level: 'error', message: 'A slot refers to a deleted panel.' });
        continue;
      }
      const g = slotGeometry(project, layout.template, s);
      if (g.effectivePpi < 150) out.push({ page: pi + 1, level: 'error', message: `Painted art prints at ${g.effectivePpi} PPI (below 150). Raise the canvas resolution or use a smaller slot.` });
      else if (g.effectivePpi < layout.template.ppi) out.push({ page: pi + 1, level: 'warn', message: `Painted art prints at ${g.effectivePpi} PPI, below the ${layout.template.ppi} PPI target.` });
      const t = layout.template;
      if (s.x < t.margin - 0.01 || s.y < t.margin - 0.01 || s.x + s.w > t.pageW - t.margin + 0.01 || s.y + s.h > t.pageH - t.margin + 0.01) {
        const bleeds = s.x <= 0 || s.y <= 0 || s.x + s.w >= t.pageW || s.y + s.h >= t.pageH;
        out.push({ page: pi + 1, level: bleeds ? 'warn' : 'warn', message: bleeds ? 'A panel bleeds off the trim; keep lettering inside the safe area.' : 'A panel extends outside the margins (safe area).' });
      }
    }
  });
  const plans = layout.pages.flatMap((pg) => pg.slots.filter((s) => project.panels[s.panelId]).map((s) => buildRenderPlan(project, s.panelId, metrics())));
  for (const m of preflightPlans(plans)) out.push({ page: 0, level: 'error', message: m });
  return out;
}

export function drawPageInk(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, t: PrintTemplate, ink: PrintLayout['pages'][number]['ink']) {
  const scale = t.ppi / MM_PER_IN;
  const origin = pageSizePx(t).originMm;
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(origin, origin);
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const stroke of ink ?? []) {
    const [first, ...rest] = stroke.points;
    if (!first) continue;
    ctx.beginPath();
    ctx.moveTo(first.x, first.y);
    for (const p of rest) ctx.lineTo(p.x, p.y);
    ctx.lineTo(stroke.points.at(-1)!.x + 0.001, stroke.points.at(-1)!.y);
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.width;
    ctx.stroke();
  }
  ctx.restore();
}

export function drawCropMarks(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, t: PrintTemplate) {
  const { originMm } = pageSizePx(t);
  const px = (mm: number) => mmToPx(mm, t.ppi);
  const x0 = px(originMm);
  const y0 = px(originMm);
  const x1 = px(originMm + t.pageW);
  const y1 = px(originMm + t.pageH);
  const gap = px(t.bleed + 1);
  const len = px(MARK - 1);
  ctx.save();
  ctx.strokeStyle = '#000';
  ctx.lineWidth = Math.max(1, t.ppi / 300);
  const line = (ax: number, ay: number, bx: number, by: number) => {
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  };
  for (const [x, sx] of [
    [x0, -1],
    [x1, 1],
  ] as const)
    for (const [y, sy] of [
      [y0, -1],
      [y1, 1],
    ] as const) {
      line(x + sx * gap, y, x + sx * (gap + len), y);
      line(x, y + sy * gap, x, y + sy * (gap + len));
    }
  ctx.restore();
}

/** Render one page at template.ppi. Resources must have every slot's blobs loaded. */
export function renderPage(project: Project, layout: PrintLayout, pageIndex: number, res: MainThreadResources, plans: Map<ID, RenderPlan>, scaleDown = 1) {
  const t = { ...layout.template, ppi: Math.max(18, Math.round(layout.template.ppi * scaleDown)) };
  const size = pageSizePx(t);
  const canvas = res.createCanvas(size.w, size.h);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size.w, size.h);
  for (const slot of layout.pages[pageIndex].slots) {
    const plan = plans.get(slot.panelId);
    if (!plan) continue;
    const g = slotGeometry(project, t, slot);
    const pc = res.createCanvas(Math.max(1, Math.round(plan.width * g.scale)), Math.max(1, Math.round(plan.height * g.scale)));
    compositePlan(pc.getContext('2d') as CanvasRenderingContext2D, plan, res, { scale: g.scale, paper: '#ffffff', border: true });
    ctx.save();
    ctx.beginPath();
    ctx.rect(g.x, g.y, g.w, g.h);
    ctx.clip();
    ctx.drawImage(pc, g.x + g.ox, g.y + g.oy);
    ctx.restore();
  }
  drawPageInk(ctx, t, layout.pages[pageIndex].ink);
  if (t.cropMarks) drawCropMarks(ctx, t);
  return canvas;
}

const encode = (c: HTMLCanvasElement | OffscreenCanvas, type: string, q = 0.92): Promise<Blob> =>
  'convertToBlob' in c ? c.convertToBlob({ type, quality: q }) : new Promise((r, j) => (c as HTMLCanvasElement).toBlob((b) => (b ? r(b) : j(new ExportError('Encoding failed.'))), type, q));

export async function loadLayoutPlans(project: Project, layout: PrintLayout, res: MainThreadResources) {
  const plans = new Map<ID, RenderPlan>();
  for (const pg of layout.pages)
    for (const s of pg.slots)
      if (project.panels[s.panelId] && !plans.has(s.panelId)) {
        const plan = buildRenderPlan(project, s.panelId, metrics());
        await res.load(plan);
        plans.set(s.panelId, plan);
      }
  return plans;
}

export async function exportPages(project: Project, layout: PrintLayout, res: MainThreadResources, format: 'png' | 'jpeg', progress: (d: number, t: number) => void, signal?: AbortSignal): Promise<Blob[]> {
  const issues = preflightPrint(project, layout).filter((i) => i.level === 'error' && i.message.includes('clipped'));
  if (issues.length) throw new ExportError(issues.map((i) => i.message).join('; '));
  const plans = await loadLayoutPlans(project, layout, res);
  const out: Blob[] = [];
  for (let i = 0; i < layout.pages.length; i++) {
    if (signal?.aborted) throw new ExportError('Export cancelled.');
    const c = renderPage(project, layout, i, res, plans);
    out.push(await encode(c, format === 'png' ? 'image/png' : 'image/jpeg', 0.95));
    progress(i + 1, layout.pages.length);
    await new Promise((r) => setTimeout(r, 0));
  }
  return out;
}

/** Multi-page RGB PDF with physical page size, TrimBox and BleedBox. Pages are embedded as high-quality JPEG. */
export async function exportPdf(project: Project, layout: PrintLayout, res: MainThreadResources, progress: (d: number, t: number) => void, signal?: AbortSignal): Promise<Blob> {
  const plans = await loadLayoutPlans(project, layout, res);
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setTitle(`${project.title} — ${project.chapters[layout.chapterId]?.title ?? ''}`);
  const credits = projectCredits(project, layout.pages.flatMap(page => page.slots.map(slot => slot.panelId)));
  if (credits.length) doc.setSubject(creditsText(project.title, credits));
  doc.setCreator('PanelCraft Studio');
  doc.setProducer('PanelCraft Studio (pdf-lib)');
  const t = layout.template;
  const { originMm } = pageSizePx(t);
  const pt = (mm: number) => (mm / MM_PER_IN) * 72;
  for (let i = 0; i < layout.pages.length; i++) {
    if (signal?.aborted) throw new ExportError('Export cancelled.');
    const c = renderPage(project, layout, i, res, plans);
    const jpg = await encode(c, 'image/jpeg', 0.95);
    const img = await doc.embedJpg(await jpg.arrayBuffer());
    const W = pt(t.pageW + 2 * originMm);
    const H = pt(t.pageH + 2 * originMm);
    const page = doc.addPage([W, H]);
    page.drawImage(img, { x: 0, y: 0, width: W, height: H });
    page.setBleedBox(pt(originMm - t.bleed), pt(originMm - t.bleed), pt(t.pageW + 2 * t.bleed), pt(t.pageH + 2 * t.bleed));
    page.setTrimBox(pt(originMm), pt(originMm), pt(t.pageW), pt(t.pageH));
    progress(i + 1, layout.pages.length);
    await new Promise((r) => setTimeout(r, 0));
  }
  const bytes = await doc.save();
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}
