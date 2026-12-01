import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { createDemoProject, createEmptyProject, loadBuiltins, type Builtins } from '../assets/builtin';
import { createBlankProject } from '../assets/blank';
import { serializeProject, validateProjectArchive } from '../persistence/archive';
import { buildPack } from '../assets/pack';
import { FIXTURE_METRICS } from '../fixtures/metrics';
import type { PanelRenderLayout } from '../legacy/layout';
import { buildRenderPlan, flattenLayers, type PlanImage } from '../render/plan';
import { decodeTile, encodeTile, isEmptyTile, TILE_BYTES } from '../render/tiles';
import { parseScript, printPreview, printScene, SAMPLE_SCRIPT } from '../script/parse';
import {
  executeCommand,
  previewContinuityEvent,
  previewDeletePanel,
  previewSceneChange,
  replacementPlan,
  scopePanels,
  type Command,
} from './commands';
import { emptyHistory, record, redo, undo } from './history';
import { paintLayer } from './layers';
import { evaluateContinuity, expectedPropHolder, isLookAvailable, lineages, readingOrder, resolveInstance, resolvePanel } from './resolve';
import { validateProject } from './schema';
import type { Project } from './types';

let b: Builtins;
beforeAll(async () => {
  b = await loadBuiltins();
});

function run(p: Project, c: Command): Project {
  const r = executeCommand(p, c);
  if (!r.ok) throw new Error(r.error);
  return r.project;
}
const demo = () => createDemoProject(b);
const panels = (p: Project) => readingOrder(p).map((id) => p.panels[id]);
const mira = (p: Project, i: number) => panels(p)[i].characters.find((c) => c.characterId === 'char_mira')!;
const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../../fixtures/${name}`, import.meta.url), 'utf8'));
const PNG = 'a'.repeat(64);

describe('migration from v1/v2', () => {
  for (const name of ['v1-demo', 'v2-uploaded']) {
    it(`${name} migrates to one chapter and reproduces the legacy layout`, () => {
      const v = validateProject(fixture(`${name}.project.json`));
      if (!v.ok) throw new Error(v.errors.join('\n'));
      const p = v.project;
      expect(p.chapterOrder).toHaveLength(1);
      expect(p.scenes.sc_1.beatIds).toEqual(fixture(`${name}.project.json`).scene.beatIds);
      const oracle: PanelRenderLayout[] = fixture(`${name}.layout.json`);
      const order = readingOrder(p);
      expect(order).toEqual(oracle.map((l) => l.panelId));
      oracle.forEach((legacy, i) => {
        const plan = buildRenderPlan(p, order[i], FIXTURE_METRICS);
        expect(plan.camera.s).toBeCloseTo(legacy.camera.s, 9);
        const imgs = flattenLayers(plan.layers).flatMap((l) => (l.content.t === 'images' ? l.content.items.map((it) => ({ it, l })) : []));
        const find = (key: string): PlanImage | undefined => {
          if (key === 'bg') return imgs.find((x) => x.it.role === 'background')?.it;
          if (key === 'prop') return imgs.find((x) => x.it.role === 'prop')?.it;
          const [inst, part] = key.split(':');
          return imgs.find((x) => x.l.instanceId === inst && (part === 'head' ? x.it.role === 'head' : x.it.role !== 'head'))?.it;
        };
        for (const li of legacy.images) {
          const got = find(li.key);
          expect(got, `${name} panel ${i + 1} ${li.key}`).toBeTruthy();
          expect(got!.asset).toBe(li.asset);
          got!.matrix.forEach((v2, k) => expect(v2).toBeCloseTo(li.matrix[k], 6));
        }
        expect(imgs.filter((x) => x.it.role !== 'image')).toHaveLength(legacy.images.length);
        expect(plan.bubbles.map((x) => [x.x, x.y, x.w, x.h, x.fontSize, x.tailPath, x.bodyPath, x.lines])).toEqual(
          legacy.bubbles.map((x) => [x.x, x.y, x.w, x.h, x.fontSize, x.tailPath, x.bodyPath, x.lines]),
        );
        expect(plan.missing.map((m) => m.instanceId)).toEqual(legacy.missing.map((m) => m.instanceId));
      });
    });
  }
  it('keeps v2 element layers, uploaded figure variants and continuity', () => {
    const v = validateProject(fixture('v2-uploaded.project.json'));
    if (!v.ok) throw new Error(v.errors[0]);
    const p = v.project;
    const third = panels(p)[2];
    expect(third.layers.some((l) => l.kind === 'image' && l.name === 'Crate')).toBe(true);
    expect(Object.values(p.variants).some((x) => x.art.kind === 'figure' && x.look.outfit === 'traveler')).toBe(true);
    expect(resolveInstance(p, mira(p, 0), panels(p)[0].id).artwork.kind).toBe('figure');
  });
  it('rejects a future schema version', () => {
    expect(validateProject({ ...demo(), schemaVersion: 99 }).ok).toBe(false);
  });
});

describe('included artwork', () => {
  it('every SVG tag has unique attributes (well-formed XML)', () => {
    for (const a of buildPack().assets)
      for (const tag of a.svg.match(/<[a-zA-Z][^>]*>/g) ?? []) {
        const names = [...tag.matchAll(/\s([a-zA-Z:-]+)=/g)].map((m) => m[1]);
        expect(new Set(names).size, `${a.key}: ${tag}`).toBe(names.length);
      }
  });
  it('converts the modular cast into 16 approved variants per character', () => {
    const p = createEmptyProject(b);
    for (const id of ['char_mira', 'char_arun']) {
      expect(lineages(p, id)).toHaveLength(16);
      expect(isLookAvailable(p, id, { ...p.characters[id].defaultLook, expression: 'suspicious' })).toBe(true);
      expect(p.characters[id].defaultLineage).toBeTruthy();
    }
  });
});

describe('script', () => {
  it('parses beats, directions, captions, sfx, dialogue and unclassified text', () => {
    const pv = parseScript(`# Chapter 1\n${SAMPLE_SCRIPT}\n\nJust a note\nArun: a: b\nSFX: Bang\nCaption: Later.`);
    expect(pv.beats).toHaveLength(3);
    expect(pv.beats[0].lines[0]).toEqual({ kind: 'direction', text: 'Wide shot. A school rooftop at sunset.' });
    expect(pv.beats[2].lines.map((l) => l.kind)).toEqual(['unclassified', 'dialogue', 'sfx', 'caption']);
  });
  it('proposes extra beats beyond two dialogue lines', () => {
    expect(parseScript('A: 1\nB: 2\nA: 3\r\nB: 4\nA: 5').beats.map((x) => x.lines.length)).toEqual([2, 2, 1]);
  });
  it('parse → print → parse is stable, and a scene prints back to the same beats', () => {
    const a = parseScript(SAMPLE_SCRIPT + '\n\n\nloose line');
    expect(parseScript(printPreview(a))).toEqual(a);
    const p = demo();
    const again = parseScript(printScene(p, 'sc_1'));
    const nonEmpty = p.scenes.sc_1.beatIds.filter((bid) => p.beats[bid].lineIds.length);
    expect(again.beats).toHaveLength(nonEmpty.length);
  });
  it('stages the speakers of each imported beat with lettering layers', () => {
    const p = demo();
    const first = panels(p)[0];
    expect(first.characters.map((c) => c.characterId).sort()).toEqual(['char_arun', 'char_mira']);
    expect(first.layers.filter((l) => l.kind === 'lettering')).toHaveLength(first.bubbles.length);
  });
});

describe('stable identity and editing', () => {
  it('editing dialogue changes only that line', () => {
    const p = demo();
    const panel = panels(p)[0];
    const lineId = panel.bubbles[0].lineId;
    const q = run(p, { type: 'editLineText', lineId, text: 'Changed.' });
    expect(q.panels[panel.id]).toBe(p.panels[panel.id]);
    expect(resolvePanel(q, panel.id).bubbles[0].text).toBe('Changed.');
    expect(q.revision).toBe(p.revision + 1);
  });
  it('duplicate panel gets new IDs for lines, balloons, placements and layers', () => {
    const p = demo();
    const src = panels(p)[0];
    const q = run(p, { type: 'duplicatePanel', panelId: src.id });
    const copy = panels(q)[1];
    expect(copy.id).not.toBe(src.id);
    expect(copy.bubbles[0].lineId).not.toBe(src.bubbles[0].lineId);
    expect(copy.layers.map((l) => l.id)).not.toContain(src.layers[0].id);
    const r = run(q, { type: 'editLineText', lineId: copy.bubbles[0].lineId, text: 'copy' });
    expect(r.lines[src.bubbles[0].lineId].text).toBe(p.lines[src.bubbles[0].lineId].text);
  });
  it('changing expression leaves outfit, pose, dialogue and placement', () => {
    const p = demo();
    const inst = mira(p, 0);
    const pid = panels(p)[0].id;
    const q = run(p, { type: 'setLookOverride', panelId: pid, instanceId: inst.id, field: 'expression', value: 'suspicious' });
    const a = resolveInstance(p, inst, pid);
    const z = resolveInstance(q, mira(q, 0), pid);
    expect(z.look).toEqual({ ...a.look, expression: 'suspicious' });
    expect(q.lines).toBe(p.lines);
  });
  it('splitting a beat moves later lines and their lettering to a new panel', () => {
    const p = demo();
    const first = panels(p)[0];
    const q = run(p, { type: 'splitBeat', beatId: first.beatId, atLine: 2 });
    expect(q.beats[first.beatId].lineIds).toHaveLength(2);
    const next = panels(q)[1];
    expect(next.bubbles.length).toBe(first.bubbles.length - q.panels[first.id].bubbles.length);
  });
  it('panels can move between scenes and chapters', () => {
    let p = demo();
    const pid = panels(p)[0].id;
    p = run(p, { type: 'movePanel', panelId: pid, sceneId: 'sc_2', toIndex: 0 });
    expect(p.scenes.sc_2.beatIds).toContain(p.panels[pid].beatId);
  });
});

describe('selective scene changes', () => {
  it('scene outfit change only affects inheriting panels and preserves overrides equal to the old default', () => {
    let p = demo();
    const p0 = panels(p)[0];
    const p1 = panels(p)[1];
    p = run(p, { type: 'setLookOverride', panelId: p1.id, instanceId: mira(p, 1).id, field: 'outfit', value: 'red coat' });
    const pv = previewSceneChange(p, { sceneId: 'sc_1', characterId: 'char_mira', field: 'outfit', value: 'blue dress' });
    expect(pv.changed).toContain(p0.id);
    expect(pv.preserved.map((x) => x.panelId)).toContain(p1.id);
    const q = run(p, pv.command);
    expect(resolveInstance(q, mira(q, 0), p0.id).look.outfit).toBe('blue dress');
    expect(resolveInstance(q, mira(q, 1), p1.id).look.outfit).toBe('red coat');
    expect(q.lines).toBe(p.lines);
  });
  it('refuses a stale preview and undo keeps it stale', () => {
    const p = demo();
    const pv = previewSceneChange(p, { sceneId: 'sc_1', characterId: 'char_mira', field: 'outfit', value: 'blue dress' });
    const q = run(p, pv.command);
    const u = undo(record(emptyHistory(), p, q, 'scene', undefined, 0), q)!;
    expect(u.project.scenes).toEqual(p.scenes);
    expect(executeCommand(u.project, pv.command).ok).toBe(false);
    expect(redo(u.history, u.project)!.project.scenes.sc_1.defaultLooks).toEqual(q.scenes.sc_1.defaultLooks);
  });
});

describe('character library', () => {
  const asset = (p: Project, hash = PNG) =>
    run(p, { type: 'registerAsset', meta: { hash, role: 'figure', mime: 'image/png', width: 200, height: 400, name: 'Drawn', provenance: 'Drawn in PanelCraft', facing: 'right', anchors: {} } });
  const create = (p: Project) =>
    run(asset(p), {
      type: 'createCharacter',
      character: { id: 'char_kai', name: 'Kai', notes: '', traits: ['round glasses'], swatches: ['#334455'] },
      reference: { view: 'front', name: 'Front', asset: PNG, snapshot: { layers: [paintLayer('ly_src', 'Ink')], bounds: { x: 0, y: 0, w: 100, h: 200 }, density: 2 } },
      variant: { name: 'Default', look: { outfit: 'default', pose: 'standing', expression: 'neutral', view: 'front' }, art: { kind: 'figure', asset: PNG, feet: { x: 100, y: 400 } }, snapshot: null, provenance: { kind: 'drawn' } },
    });

  it('creates a character with an immutable first reference and summons it in a later chapter', () => {
    let p = create(demo());
    expect(p.characters.char_kai.referenceIds).toHaveLength(1);
    p = run(p, { type: 'insertBeat', sceneId: 'sc_2', index: 0, stage: [] });
    const later = p.panels[p.beats[p.scenes.sc_2.beatIds[0]].panelId];
    p = run(p, { type: 'placeCharacter', panelId: later.id, characterId: 'char_kai' });
    const r = resolvePanel(p, later.id);
    expect(r.characters[0].artwork.kind).toBe('figure');
    expect(p.panels[later.id].layers.some((l) => l.kind === 'character')).toBe(true);
  });

  it('new versions never change existing placements; scoped replacement does, and keeps exclusions', () => {
    let p = create(demo());
    const lineage = p.characters.char_kai.defaultLineage!;
    const target = panels(p)[0];
    const other = panels(p)[3];
    p = run(p, { type: 'placeCharacter', panelId: target.id, characterId: 'char_kai', x: 680 });
    p = run(p, { type: 'placeCharacter', panelId: other.id, characterId: 'char_kai', x: 680 });
    const v1 = resolveInstance(p, p.panels[target.id].characters.at(-1)!, target.id).variant!.id;
    // Explicit panel art (e.g. a flashback) on the second placement.
    const flash = run(asset(p, 'b'.repeat(64)), {
      type: 'addVariant',
      variant: { characterId: 'char_kai', name: 'Flashback', look: { outfit: 'school', pose: 'standing', expression: 'neutral', view: 'front' }, art: { kind: 'figure', asset: 'b'.repeat(64), feet: { x: 100, y: 400 } }, snapshot: null, provenance: { kind: 'drawn' }, panelOnly: other.id },
    });
    const flashId = Object.values(flash.variants).find((v) => v.name === 'Flashback')!.id;
    p = run(flash, { type: 'setArtOverride', panelId: other.id, instanceId: flash.panels[other.id].characters.at(-1)!.id, variantId: flashId });
    p = run(asset(p, 'c'.repeat(64)), {
      type: 'addVariant',
      variant: { characterId: 'char_kai', name: 'Default v2', lineageId: lineage, look: { outfit: 'default', pose: 'standing', expression: 'neutral', view: 'front' }, art: { kind: 'figure', asset: 'c'.repeat(64), feet: { x: 100, y: 400 } }, snapshot: null, provenance: { kind: 'ai' } },
      makeDefault: true,
    });
    expect(resolveInstance(p, p.panels[target.id].characters.at(-1)!, target.id).variant!.id).toBe(v1);
    const v2 = Object.values(p.variants).find((v) => v.name === 'Default v2')!.id;
    const scope = scopePanels(p, { kind: 'project' });
    const plan = replacementPlan(p, 'char_kai', lineage, scope);
    expect(plan.changed.map((x) => x.panelId)).toEqual([target.id]);
    expect(plan.excluded.map((x) => x.reason)).toContain('Panel-specific art');
    const q = run(p, { type: 'replaceInLinked', characterId: 'char_kai', lineageId: lineage, variantId: v2, panelIds: scope, baseRevision: p.revision });
    expect(resolveInstance(q, q.panels[target.id].characters.at(-1)!, target.id).variant!.id).toBe(v2);
    expect(resolveInstance(q, q.panels[other.id].characters.at(-1)!, other.id).variant!.id).toBe(flashId);
    const u = undo(record(emptyHistory(), p, q, 'replace', undefined, 0), q)!;
    expect(resolveInstance(u.project, u.project.panels[target.id].characters.at(-1)!, target.id).variant!.id).toBe(v1);
  });

  it('crops the assembled head and body and mirrors asymmetric crops when facing changes', () => {
    const p = demo();
    const panelId = panels(p)[0].id;
    const instanceId = mira(p, 0).id;
    for (const facing of ['left', 'right'] as const) {
      const placed = run(p, { type: 'setInstance', panelId, instanceId, patch: { facing, crop: null } });
      const layerFor = (project: Project) => flattenLayers(buildRenderPlan(project, panelId, FIXTURE_METRICS).layers).find((l) => l.instanceId === instanceId)!;
      const layer = layerFor(placed);
      if (layer.content.t !== 'images' || !layer.bounds) throw new Error('Expected character artwork');
      expect(layer.content.items.map((item) => item.role)).toEqual(['body', 'head']);
      const bounds = layer.bounds;
      const crop = { x: 0.1, y: 0, w: 0.5, h: 0.42 };
      const cropped = layerFor(run(placed, { type: 'setInstance', panelId, instanceId, patch: { crop } }));
      const mirrored = layer.content.items[0].matrix[0] < 0;
      expect(cropped.bounds!.x).toBeCloseTo(bounds.x + bounds.w * (mirrored ? 0.4 : 0.1));
      expect(cropped.bounds!.y).toBeCloseTo(bounds.y);
      expect(cropped.bounds!.w).toBeCloseTo(bounds.w * crop.w);
      expect(cropped.bounds!.h).toBeCloseTo(bounds.h * crop.h);
      expect(cropped.content.t === 'images' && cropped.content.clipRect).toEqual(cropped.bounds);
    }
  });

  it('independent copies are detached paint layers and can be relinked', () => {
    const p = demo();
    const pid = panels(p)[0].id;
    const inst = mira(p, 0);
    const q = run(p, { type: 'detachInstance', panelId: pid, instanceId: inst.id, tiles: { '0,0': 'd'.repeat(64) } });
    expect(resolveInstance(q, mira(q, 0), pid).artwork.kind).toBe('detached');
    const r = run(q, { type: 'reattachInstance', panelId: pid, instanceId: inst.id });
    expect(resolveInstance(r, mira(r, 0), pid).artwork.kind).toBe('modular');
  });
});

describe('layers and raster tiles', () => {
  it('adds, patches, groups and reorders layers in one undo step each', () => {
    let p = demo();
    const pid = panels(p)[0].id;
    p = run(p, { type: 'addLayer', panelId: pid, layer: paintLayer('ly_ink', 'Ink') });
    p = run(p, { type: 'patchTiles', panelId: pid, layerId: 'ly_ink', target: 'pixels', tiles: { '1,2': 'e'.repeat(64) } });
    p = run(p, { type: 'patchTiles', panelId: pid, layerId: 'ly_ink', target: 'mask', tiles: { '1,2': 'f'.repeat(64) } });
    p = run(p, { type: 'groupLayers', panelId: pid, layerIds: ['ly_ink'], groupId: 'ly_grp' });
    const plan = buildRenderPlan(p, pid, FIXTURE_METRICS);
    expect(plan.tiles.sort()).toEqual(['e'.repeat(64), 'f'.repeat(64)]);
    expect(executeCommand(p, { type: 'removeLayer', panelId: pid, layerId: p.panels[pid].layers.find((l) => l.kind === 'character')!.id }).ok).toBe(false);
  });
  it('tile codec round-trips and detects empty tiles', () => {
    const px = new Uint8ClampedArray(TILE_BYTES);
    expect(isEmptyTile(px)).toBe(true);
    px[4 * 300 + 3] = 200;
    px[4 * 300] = 17;
    const back = decodeTile(encodeTile(px));
    expect(back[4 * 300]).toBe(17);
    expect(isEmptyTile(back)).toBe(false);
  });
});

describe('continuity', () => {
  it('flags the demo letter mismatch and resolves it as an intentional handoff', () => {
    const p = demo();
    const prop = evaluateContinuity(p).find((i) => i.kind === 'propHolder')!;
    expect(prop).toBeTruthy();
    const pv = previewContinuityEvent(p, prop.panelId, { kind: 'propHolder', propId: 'prop_1' }, 'char_mira');
    expect(pv.affected.length).toBeGreaterThanOrEqual(1);
    const q = run(p, pv.command);
    expect(evaluateContinuity(q).some((i) => i.kind === 'propHolder')).toBe(false);
    expect(expectedPropHolder(q, 'sc_1', 'prop_1', prop.index - 1)).toBe('char_arun');
    expect(expectedPropHolder(q, 'sc_1', 'prop_1', prop.index + 1)).toBe('char_mira');
  });
  it('hidden props are not contradictions, and continuity is scoped to the scene', () => {
    const p = demo();
    expect(evaluateContinuity(p).filter((i) => i.kind === 'propHolder')).toHaveLength(1);
    expect(evaluateContinuity(p, 'sc_2')).toHaveLength(0);
  });
  it('delete preview lists removed events, downstream panels and artwork', () => {
    let p = demo();
    const prop = evaluateContinuity(p).find((i) => i.kind === 'propHolder')!;
    p = run(p, previewContinuityEvent(p, prop.panelId, { kind: 'propHolder', propId: 'prop_1' }, 'char_mira').command);
    p = run(p, { type: 'addLayer', panelId: prop.panelId, layer: { ...paintLayer('ly_x', 'Shading'), tiles: { '0,0': 'e'.repeat(64) } } as never });
    const dp = previewDeletePanel(p, prop.panelId);
    expect(dp.events).toHaveLength(1);
    expect(dp.downstream.length).toBeGreaterThan(0);
    expect(dp.artwork).toContain('Shading');
  });
});

it('keeps an adapted passage with a duplicated panel moved to another scene and reopened from an archive', async () => {
  const excerpt = 'The sun rose. Jun waited.';
  let p = run(createBlankProject(), {
    type: 'stageStoryboard', sceneId: 'sc_1', excerpt,
    panels: [{ source: 'The sun rose.', setting: 'Hilltop', direction: 'Look east', stage: [], framing: 'wide', lines: [] }],
  });
  const first = p.beats[p.scenes.sc_1.beatIds[0]];
  p = run(p, { type: 'duplicatePanel', panelId: first.panelId });
  const copy = p.beats[p.scenes.sc_1.beatIds[1]];
  p = run(p, { type: 'addScene', chapterId: 'ch_1', title: 'Later', sceneId: 'sc_2' });
  p = run(p, { type: 'movePanel', panelId: copy.panelId, sceneId: 'sc_2', toIndex: 0 });
  const archive = await serializeProject(p, () => undefined);
  const reopened = (await validateProjectArchive(archive)).project;
  expect(reopened.beats[copy.id].adaptation).toEqual(first.adaptation);
  expect(reopened.scenes.sc_2.excerpts?.[first.adaptation!.excerptId]).toBe(excerpt);
});
