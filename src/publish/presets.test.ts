import { describe, expect, it } from 'vitest';
import { createBlankProject } from '../assets/blank';
import { executeCommand } from '../domain/commands';
import { validateProject } from '../domain/schema';
import { autoLayout, pageSizePx, slotGeometry } from './print';
import { createFromPreset, PRESETS } from './presets';

describe('New Comic presets', () => {
  for (const p of PRESETS)
    for (const sample of [false, true])
      it(`${p.id} (${sample ? 'sample' : 'blank'}) validates and saves its output profile`, () => {
        const proj = createFromPreset(p.id, sample);
        expect(validateProject(proj).ok).toBe(true);
        expect(proj.output.presetId).toBe(p.id);
        expect(proj.revision).toBe(0);
        if (sample) expect(Object.keys(proj.panels).length).toBe(5);
      });

  it('the B5 manga sample is a right-to-left page at the published size', () => {
    const proj = createFromPreset('manga-b5', true);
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
    const p = createFromPreset('manga-b5', true);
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
