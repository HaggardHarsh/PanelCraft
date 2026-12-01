import { describe, expect, it } from 'vitest';
import { createBlankProject } from '../assets/blank';
import { executeCommand } from '../domain/commands';
import { validateProject } from '../domain/schema';
import { autoLayout, pageSizePx, slotGeometry } from './print';
import { addPageCommands, createFromPreset, PRESETS } from './presets';

describe('New Comic presets', () => {
  for (const p of PRESETS)
    for (const layout of [null, ...p.layouts])
      it(`${p.id} (${layout ?? 'blank'}) validates, saves its profile and fits frames in the page`, () => {
        const proj = createFromPreset(p.id, layout);
        const v = validateProject(proj);
        expect(v.ok, v.ok ? '' : v.errors.join('; ')).toBe(true);
        expect(proj.output.presetId).toBe(p.id);
        expect(proj.revision).toBe(0);
        if (layout === 'classic' || layout === 'episode-opener') expect(Object.keys(proj.panels).length).toBe(5);
        const pl = Object.values(proj.printLayouts)[0];
        if (pl && layout) {
          const t = pl.template;
          for (const s of pl.pages[0].slots) {
            expect(s.x).toBeGreaterThanOrEqual(-t.bleed - 0.01);
            expect(s.x + s.w).toBeLessThanOrEqual(t.pageW + t.bleed + 0.01);
            expect(s.y + s.h).toBeLessThanOrEqual(t.pageH + t.bleed + 0.01);
          }
        }
      });

  it('custom sizes in pixels give exact page pixels', () => {
    const p = createFromPreset('custom', 'four-grid', { custom: { width: 1600, height: 2400, unit: 'px', ppi: 300, bleed: 3, reading: 'rtl' } });
    const pl = Object.values(p.printLayouts)[0];
    expect(pageSizePx(pl.template)).toMatchObject({ w: 1600, h: 2400 });
    expect(pl.reading).toBe('rtl');
  });

  it('manhua digital pages export at 1600 × 2400 px', () => {
    const pl = Object.values(createFromPreset('manhua-pages', 'six-panel').printLayouts)[0];
    expect(pageSizePx(pl.template)).toMatchObject({ w: 1600, h: 2400 });
    expect(pl.pages[0].slots).toHaveLength(6);
  });

  it('adding a page appends frames as new panels', () => {
    let p = createFromPreset('manga-b5', 'classic');
    const r = executeCommand(p, { type: 'batch', label: 'x', commands: addPageCommands(p, 'sc_1', 'splash') });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    p = r.project;
    const pl = Object.values(p.printLayouts)[0];
    expect(pl.pages).toHaveLength(2);
    expect(pl.pages[1].slots[0]).toMatchObject({ x: -3, y: -3, w: 188, h: 263 });
    expect(Object.keys(p.panels)).toHaveLength(6);
  });

  it('the B5 manga sample is a right-to-left page at the published size', () => {
    const proj = createFromPreset('manga-b5', 'classic');
    const layout = Object.values(proj.printLayouts)[0];
    expect(layout.reading).toBe('rtl');
    // 200 × 275 mm sheet (trim + 3 mm bleed + 6 mm slug per side) at 600 PPI.
    expect(pageSizePx(layout.template)).toMatchObject({ w: 4724, h: 6496 });
    const [first, second] = layout.pages[0].slots;
    expect(first.x).toBeGreaterThan(second.x); // The first frame is on the right.
    // Frames keep the panel aspect, so the page view shows the whole panel.
    for (const s of layout.pages[0].slots) {
      const g = slotGeometry(proj, layout.template, s);
      expect(Math.abs(g.ox) + Math.abs(g.oy)).toBeLessThan(0.02 * g.w);
    }
  });

  it('auto-layout reads rows right to left for right-to-left comics', () => {
    let p = createBlankProject();
    for (let i = 0; i < 2; i++) {
      const r = executeCommand(p, { type: 'insertBeat', sceneId: 'sc_1', index: i, panelId: `pn${i}`, beatId: `bt${i}` });
      if (r.ok) p = r.project;
    }
    const t = { pageW: 182, pageH: 257, margin: 12, gutter: 4, bleed: 3, ppi: 300, cropMarks: true };
    const rtl = autoLayout(p, 'ch_1', t, [2], 'x', 'rtl').pages[0].slots;
    const ltr = autoLayout(p, 'ch_1', t, [2], 'x', 'ltr').pages[0].slots;
    expect(rtl[0].x).toBeGreaterThan(rtl[1].x);
    expect(ltr[0].x).toBeLessThan(ltr[1].x);
  });

  it('v3 projects migrate to v4 with their layouts and a vertical profile', () => {
    const p = createFromPreset('manga-b5', 'classic');
    const { output: _o, ...rest } = p;
    void _o;
    const v3 = { ...rest, schemaVersion: 3, printLayouts: Object.fromEntries(Object.entries(p.printLayouts).map(([k, { reading: _r, ...l }]) => (void _r, [k, l]))) };
    const v = validateProject(v3);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.project.schemaVersion).toBe(4);
    expect(v.project.output.format).toBe('vertical');
    expect(Object.values(v.project.printLayouts)[0].reading).toBe('ltr');
    expect(Object.keys(v.project.panels)).toEqual(Object.keys(p.panels));
  });
});
