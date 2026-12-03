import { describe, expect, it } from 'vitest';
import { createFromPreset } from '../publish/presets';
import { executeCommand } from './commands';

describe('panels in page-based comics', () => {
  it('puts imported script panels on pages in the same command (one undo step)', () => {
    const p = createFromPreset('us-comic', null);
    const before = p.revision;
    const r = executeCommand(p, {
      type: 'importBeats',
      sceneId: 'sc_1',
      atIndex: 0,
      beats: [[{ kind: 'caption', text: 'Midnight.' }], [{ kind: 'sfx', text: 'KRAK' }], [{ kind: 'caption', text: 'Later.' }], [{ kind: 'caption', text: 'Dawn.' }]],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.project.revision).toBe(before + 1);
    const layout = Object.values(r.project.printLayouts).find((l) => l.chapterId === 'ch_1')!;
    const onPages = layout.pages.flatMap((pg) => pg.slots.map((s) => s.panelId));
    const panels = r.project.scenes.sc_1.beatIds.map((b) => r.project.beats[b].panelId);
    expect(new Set(onPages)).toEqual(new Set(panels));
    expect(layout.pages.map((pg) => pg.slots.length)).toEqual([3, 1]);
  });

  it('placeLoosePanels pages panels added outside any page, and refuses when there are none', () => {
    let p = createFromPreset('us-comic', null);
    for (const index of [0, 1]) {
      const r = executeCommand(p, { type: 'insertBeat', sceneId: 'sc_1', index });
      if (!r.ok) throw Error(r.error);
      p = r.project;
    }
    const r = executeCommand(p, { type: 'placeLoosePanels', chapterId: 'ch_1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.values(r.project.printLayouts)[0].pages).toHaveLength(1);
    expect(executeCommand(r.project, { type: 'placeLoosePanels', chapterId: 'ch_1' }).ok).toBe(false);
  });
});
