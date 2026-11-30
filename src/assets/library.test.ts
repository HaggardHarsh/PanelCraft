import { describe, expect, it } from 'vitest';
import { executeCommand } from '../domain/commands';
import { evaluateContinuity, readingOrder } from '../domain/resolve';
import { validateProject } from '../domain/schema';
import { FIXTURE_METRICS } from '../fixtures/metrics';
import { buildRenderPlan, flattenLayers } from '../render/plan';
import { ART } from './art/backdrops';
import { standInDesign } from './art/cast';
import { createBlankProject } from './blank';
import { buildDemo, DEMOS } from './demos';
import { artAsset, buildCharacter, insertArtCommands } from './library';

/** Every tag has unique attribute names (browsers refuse SVGs that repeat one). */
function wellFormed(svg: string): string | null {
  if (!svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')) return 'missing xmlns';
  for (const m of svg.matchAll(/<([a-zA-Z]+)((?:\s+[a-zA-Z:-]+="[^"]*")*)\s*\/?>/g)) {
    const names = [...m[2].matchAll(/([a-zA-Z:-]+)="/g)].map((x) => x[1]);
    if (new Set(names).size !== names.length) return `duplicate attribute in <${m[1]}${m[2].slice(0, 80)}`;
  }
  const opens = (svg.match(/<g[\s>]/g) ?? []).length;
  const closes = (svg.match(/<\/g>/g) ?? []).length;
  if (opens !== closes) return `unbalanced <g>: ${opens} vs ${closes}`;
  return null;
}

describe('built-in library', () => {
  it('library art is well-formed', () => {
    for (const a of ART) expect(wellFormed(a.svg), a.key).toBeNull();
  });

  it('a stand-in character builds and its art is well-formed', async () => {
    const c = await buildCharacter(standInDesign(0), { name: 'Min', notes: '', traits: [], outfit: 'stand-in' });
    let p = createBlankProject();
    const r = executeCommand(p, { type: 'batch', label: 'Create Min', commands: c.commands });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    p = r.project;
    expect(Object.values(p.variants).filter((v) => v.characterId === c.characterId)).toHaveLength(14);
    for (const blob of c.blobs.values()) expect(wellFormed(await blob.text())).toBeNull();
    expect(validateProject(p).ok).toBe(true);
  });

  it('library art can be inserted into a blank comic in every mode', async () => {
    let p = createBlankProject();
    const ins = executeCommand(p, { type: 'insertBeat', sceneId: 'sc_1', index: 0, panelId: 'panel_a', beatId: 'beat_a' });
    expect(ins.ok).toBe(true);
    if (!ins.ok) return;
    p = ins.project;
    for (const a of ART) {
      const { meta } = await artAsset(a.key);
      const { commands, label } = insertArtCommands(p, a, meta, { sceneId: 'sc_1', panelId: 'panel_a' });
      const r = executeCommand(p, { type: 'batch', label, commands });
      expect(r.ok, a.key).toBe(true);
      if (r.ok) p = r.project;
    }
    expect(validateProject(p).ok).toBe(true);
  });
});

describe('demo comics', () => {
  it('offers several demos', () => {
    expect(DEMOS.length).toBeGreaterThanOrEqual(5);
  });

  for (const info of DEMOS)
    it(`“${info.title}” builds, validates and renders with all art present`, async () => {
      const { project, blobs } = await buildDemo(info.key);
      expect(validateProject(project).ok).toBe(true);
      expect(project.revision).toBe(0);
      const order = readingOrder(project);
      expect(order.length).toBeGreaterThanOrEqual(6);
      for (const id of order) {
        const plan = buildRenderPlan(project, id, FIXTURE_METRICS);
        expect(plan.missing, id).toEqual([]);
        for (const h of plan.assets) expect(blobs.has(h), `${id} needs ${h.slice(0, 8)}`).toBe(true);
        expect(flattenLayers(plan.layers).some((l) => l.content.t === 'missing')).toBe(false);
      }
      for (const blob of blobs.values()) expect(wellFormed(await blob.text())).toBeNull();
      // Every demo is independent: a fresh project ID each time.
      expect((await buildDemo(info.key)).project.id).not.toBe(project.id);
    });

  it('the romance demo keeps one intentional continuity mismatch to resolve', async () => {
    const { project } = await buildDemo('rooftop');
    const issues = evaluateContinuity(project);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ kind: 'propHolder', explicit: 'char_haneul', expected: 'char_jiwoo' });
    for (const other of DEMOS.filter((d) => d.key !== 'rooftop')) expect(evaluateContinuity((await buildDemo(other.key)).project), other.key).toEqual([]);
  });
});

describe('scoped changes', () => {
  const run = (p: ReturnType<typeof createBlankProject>, c: Parameters<typeof executeCommand>[1]) => {
    const r = executeCommand(p, c);
    if (!r.ok) throw new Error(r.error);
    return r.project;
  };
  it('a scene backdrop changes only that scene unless the whole location is chosen', async () => {
    const neon = (await artAsset('neon-alley')).meta;
    const roof = (await artAsset('rooftop-sunset')).meta;
    let p = createBlankProject();
    p = run(p, { type: 'batch', label: 'reg', commands: [{ type: 'registerAsset', meta: neon }, { type: 'registerAsset', meta: roof }] });
    p = run(p, { type: 'setSceneBackdrop', sceneId: 'sc_1', backgroundAsset: neon.hash, scope: 'scene', name: 'Neon alley' });
    p = run(p, { type: 'addScene', chapterId: 'ch_1', title: 'Scene 2', sceneId: 'sc_2' });
    const bg = (q: typeof p, sid: string) => q.locations[q.scenes[sid].locationId!]?.backgroundAsset;
    expect(p.scenes.sc_2.locationId).toBe(p.scenes.sc_1.locationId); // New scenes share the location.
    const scoped = run(p, { type: 'setSceneBackdrop', sceneId: 'sc_2', backgroundAsset: roof.hash, scope: 'scene' });
    expect(bg(scoped, 'sc_2')).toBe(roof.hash);
    expect(bg(scoped, 'sc_1')).toBe(neon.hash);
    expect(scoped.revision).toBe(p.revision + 1);
    const everywhere = run(p, { type: 'setSceneBackdrop', sceneId: 'sc_2', backgroundAsset: roof.hash, scope: 'location' });
    expect(bg(everywhere, 'sc_1')).toBe(roof.hash);
    expect(bg(everywhere, 'sc_2')).toBe(roof.hash);
    expect(validateProject(scoped).ok).toBe(true);
  });

  it('a discarded draft cannot be revived by a late result', () => {
    let p = createBlankProject();
    const draft = { id: 'draft_x', characterId: null, sourceVariantId: null, sourceReferenceIds: [], inputAssets: [], request: { mode: 'generate', prompt: 'x', look: { outfit: 'a', pose: 'b', expression: 'c', view: 'front' }, pose: null, preserveTraits: [], changeTraits: [], maskAsset: null, sourceAsset: null }, provider: null, resultAsset: null, status: 'pending', error: null, target: null, createdAt: 0 } as unknown as import('../domain/types').Draft;
    p = run(p, { type: 'addDraft', draft });
    p = run(p, { type: 'updateDraft', draftId: 'draft_x', patch: { status: 'discarded' } });
    expect(executeCommand(p, { type: 'updateDraft', draftId: 'draft_x', patch: { status: 'ready' } }).ok).toBe(false);
  });
});
