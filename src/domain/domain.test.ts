import { describe, expect, it, beforeAll } from 'vitest';
import { createDemoProject, createEmptyProject, loadBuiltins, type Builtins } from '../assets/builtin';
import { executeCommand, previewContinuityEvent, previewDeletePanel, previewSceneChange, type Command } from './commands';
import { record, undo, redo, emptyHistory } from './history';
import { evaluateContinuity, expectedPropHolder, isLookAvailable, panelOrder, resolvePanel } from './resolve';
import { buildPack } from '../assets/pack';
import type { Project } from './types';
import { parseScript, printPreview, printScript, SAMPLE_SCRIPT } from '../script/parse';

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
const mira = (p: Project, i: number) => panelOrder(p)[i].characters.find((c) => c.characterId === 'char_mira')!;

describe('included artwork', () => {
  it('every SVG tag has unique attributes (well-formed XML)', () => {
    for (const a of buildPack().assets)
      for (const tag of a.svg.match(/<[a-zA-Z][^>]*>/g) ?? []) {
        const names = [...tag.matchAll(/\s([a-zA-Z:-]+)=/g)].map((m) => m[1]);
        expect(new Set(names).size, `${a.key}: ${tag}`).toBe(names.length);
      }
  });
  it('provides 8 heads and 8 bodies, all 16 looks per character available', () => {
    const p = createEmptyProject(b);
    for (const c of Object.values(p.characters)) {
      expect(Object.keys(c.art.heads)).toHaveLength(4);
      expect(Object.keys(c.art.bodies)).toHaveLength(4);
      for (const outfit of c.variants.outfits)
        for (const pose of c.variants.poses)
          for (const expression of c.variants.expressions) expect(isLookAvailable(c, { outfit, pose, expression })).toBe(true);
    }
  });
});

describe('script import', () => {
  it('parses beats, directions, dialogue and unclassified text', () => {
    const pv = parseScript(`${SAMPLE_SCRIPT}\n\nJust a note\nArun: a: b`);
    expect(pv.beats).toHaveLength(3);
    expect(pv.beats[0].lines[0]).toEqual({ kind: 'direction', text: 'Wide shot. An abandoned railway station.' });
    expect(pv.beats[2].lines[0].kind).toBe('unclassified');
    expect(pv.beats[2].lines[1]).toEqual({ kind: 'dialogue', speaker: 'Arun', text: 'a: b' });
  });
  it('proposes extra beats beyond two dialogue lines', () => {
    const pv = parseScript('A: 1\nB: 2\nA: 3\r\nB: 4\nA: 5');
    expect(pv.beats.map((x) => x.lines.length)).toEqual([2, 2, 1]);
  });
  it('parse → print → parse is stable', () => {
    const a = parseScript(SAMPLE_SCRIPT + '\n\n\nloose line');
    expect(parseScript(printPreview(a))).toEqual(a);
  });
  it('prints the demo script readably', () => {
    expect(printScript(demo())).toContain('Mira: You said you never received my letter.');
  });
});

describe('stable identity and editing', () => {
  it('editing dialogue changes only that line', () => {
    const p = demo();
    const panel = panelOrder(p)[0];
    const lineId = panel.bubbles[0].lineId;
    const q = run(p, { type: 'editLineText', lineId, text: 'Changed.' });
    expect(q.lines[lineId].text).toBe('Changed.');
    expect(q.panels[panel.id]).toBe(p.panels[panel.id]);
    expect(resolvePanel(q, panel.id).bubbles[0].text).toBe('Changed.');
    expect(q.revision).toBe(p.revision + 1);
  });
  it('duplicate panel gets new IDs and stays independent', () => {
    const p = demo();
    const src = panelOrder(p)[0];
    const q = run(p, { type: 'duplicatePanel', panelId: src.id });
    const copy = panelOrder(q)[1];
    expect(copy.id).not.toBe(src.id);
    expect(copy.bubbles[0].lineId).not.toBe(src.bubbles[0].lineId);
    const r = run(q, { type: 'editLineText', lineId: copy.bubbles[0].lineId, text: 'copy' });
    expect(r.lines[src.bubbles[0].lineId].text).toBe(p.lines[src.bubbles[0].lineId].text);
  });
  it('rejects more than 24 panels', () => {
    let p = createEmptyProject(b);
    for (let i = 0; i < 24; i++) p = run(p, { type: 'insertBeat', index: i });
    const r = executeCommand(p, { type: 'insertBeat', index: 0 });
    expect(r.ok).toBe(false);
  });
  it('changing expression leaves outfit, pose, dialogue and placement', () => {
    const p = demo();
    const inst = mira(p, 0);
    const q = run(p, { type: 'setLookOverride', panelId: panelOrder(p)[0].id, instanceId: inst.id, field: 'expression', value: 'suspicious' });
    const a = resolvePanel(p, panelOrder(p)[0].id).characters.find((c) => c.instance.id === inst.id)!;
    const z = resolvePanel(q, panelOrder(q)[0].id).characters.find((c) => c.instance.id === inst.id)!;
    expect(z.look).toEqual({ ...a.look, expression: 'suspicious' });
    expect(z.instance.x).toBe(a.instance.x);
    expect(q.lines).toBe(p.lines);
  });
});

describe('selective scene changes', () => {
  it('scene outfit change only affects inheriting panels and preserves overrides equal to the old default', () => {
    let p = demo();
    const p0 = panelOrder(p)[0];
    const p1 = panelOrder(p)[1];
    // Explicit override equal to the current default is still an override.
    p = run(p, { type: 'setLookOverride', panelId: p1.id, instanceId: mira(p, 1).id, field: 'outfit', value: 'red coat' });
    const pv = previewSceneChange(p, { characterId: 'char_mira', field: 'outfit', value: 'blue dress' });
    expect(pv.changed).toContain(p0.id);
    expect(pv.preserved.map((x) => x.panelId)).toContain(p1.id);
    const q = run(p, pv.command);
    expect(resolvePanel(q, p0.id).characters.find((c) => c.character.id === 'char_mira')!.look.outfit).toBe('blue dress');
    expect(resolvePanel(q, p1.id).characters.find((c) => c.character.id === 'char_mira')!.look.outfit).toBe('red coat');
    expect(q.lines).toBe(p.lines);
    expect(q.scene.beatIds).toBe(p.scene.beatIds);
  });
  it('refuses a stale preview', () => {
    const p = demo();
    const pv = previewSceneChange(p, { characterId: 'char_mira', field: 'outfit', value: 'blue dress' });
    const q = run(p, { type: 'setTitle', title: 'x' });
    expect(executeCommand(q, pv.command).ok).toBe(false);
  });
  it('undo restores the whole scene update and advances the revision', () => {
    const p = demo();
    const pv = previewSceneChange(p, { characterId: 'char_mira', field: 'outfit', value: 'blue dress' });
    const q = run(p, pv.command);
    const h = record(emptyHistory(), p, q, 'scene', undefined, 0);
    const u = undo(h, q)!;
    expect(u.project.scene).toEqual(p.scene);
    expect(u.project.revision).toBe(q.revision + 1);
    expect(executeCommand(u.project, pv.command).ok).toBe(false);
    const r = redo(u.history, u.project)!;
    expect(r.project.scene.defaultLooks).toEqual(q.scene.defaultLooks);
  });
  it('rejects an outfit with missing artwork, identifying panels', () => {
    let p = demo();
    // Register an outfit that only has a standing body: gesturing panels lack artwork.
    const hash = b.byKey['mira-body-blue_dress-standing'].hash;
    p = run(p, { type: 'setCharacterArt', characterId: 'char_mira', slot: { kind: 'body', outfit: 'cape', pose: 'standing' }, asset: hash });
    const pv = previewSceneChange(p, { characterId: 'char_mira', field: 'outfit', value: 'cape' });
    expect(pv.unavailable.length).toBeGreaterThan(0);
    expect(executeCommand(p, pv.command).ok).toBe(false);
  });
});

describe('continuity', () => {
  it('flags the demo letter mismatch and resolves it as an intentional handoff', () => {
    const p = demo();
    const issues = evaluateContinuity(p);
    const prop = issues.find((i) => i.kind === 'propHolder')!;
    expect(prop).toBeTruthy();
    const pv = previewContinuityEvent(p, prop.panelId, { kind: 'propHolder' }, 'char_mira');
    expect(pv.affected.length).toBeGreaterThanOrEqual(1);
    const q = run(p, pv.command);
    expect(evaluateContinuity(q).some((i) => i.kind === 'propHolder')).toBe(false);
    const idx = prop.index;
    expect(expectedPropHolder(q, idx - 1)).toBe('char_arun');
    expect(expectedPropHolder(q, idx + 1)).toBe('char_mira');
    // Panel after the handoff now draws the letter in Mira's hand.
    expect(resolvePanel(q, panelOrder(q)[idx + 1].id).propDrawn).toBe(true);
  });
  it('hidden prop and off-screen holder are not contradictions', () => {
    const p = demo();
    const issues = evaluateContinuity(p).filter((i) => i.kind === 'propHolder');
    expect(issues).toHaveLength(1);
    const lone = panelOrder(p)[3];
    expect(resolvePanel(p, lone.id).propDrawn).toBe(false);
  });
  it('reordering recomputes continuity', () => {
    let p = demo();
    const prop = evaluateContinuity(p).find((i) => i.kind === 'propHolder')!;
    p = run(p, previewContinuityEvent(p, prop.panelId, { kind: 'propHolder' }, 'char_mira').command);
    const p1 = panelOrder(p)[1];
    // Move the close-up (Arun holding) after the handoff: now a mismatch only if explicit; it inherits, so it follows Mira.
    p = run(p, { type: 'movePanel', panelId: p1.id, toIndex: 4 });
    expect(resolvePanel(p, p1.id).propHolder).toBe('char_mira');
  });
  it('delete preview lists removed event and downstream panels', () => {
    let p = demo();
    const prop = evaluateContinuity(p).find((i) => i.kind === 'propHolder')!;
    p = run(p, previewContinuityEvent(p, prop.panelId, { kind: 'propHolder' }, 'char_mira').command);
    const dp = previewDeletePanel(p, prop.panelId);
    expect(dp.events).toHaveLength(1);
    expect(dp.downstream.length).toBeGreaterThan(0);
  });
});
