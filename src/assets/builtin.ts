import { executeCommand, newId, type Command } from '../domain/commands';
import { migrateLegacy } from '../domain/migrate';
import { readingOrder } from '../domain/resolve';
import type { Project } from '../domain/types';
import type { AssetMeta as LegacyAssetMeta, Character as LegacyCharacter, Project as LegacyProject } from '../legacy/types';
import { sha256Hex } from '../persistence/hash';
import { parseScript, previewToBeats } from '../script/parse';
import { buildPack, PROVENANCE } from './pack';

export interface Builtins {
  byKey: Record<string, LegacyAssetMeta>;
  blobs: Map<string, Blob>;
  characters: ReturnType<typeof buildPack>['characters'];
  background: string;
  prop: string;
}

let cached: Promise<Builtins> | null = null;

export function loadBuiltins(): Promise<Builtins> {
  cached ??= (async () => {
    const pack = buildPack();
    const byKey: Record<string, LegacyAssetMeta> = {};
    const blobs = new Map<string, Blob>();
    for (const a of pack.assets) {
      const bytes = new TextEncoder().encode(a.svg);
      const hash = await sha256Hex(bytes);
      byKey[a.key] = { hash, role: a.role, mime: 'image/svg+xml', width: a.width, height: a.height, name: a.name, provenance: PROVENANCE, facing: a.facing, anchors: a.anchors };
      blobs.set(hash, new Blob([bytes], { type: 'image/svg+xml' }));
    }
    return { byKey, blobs, characters: pack.characters, background: pack.background, prop: pack.prop };
  })();
  return cached;
}

/** A new project with the bundled cast, station location and letter prop. */
export function createEmptyProject(b: Builtins, title = 'Untitled comic'): Project {
  const assets: Record<string, LegacyAssetMeta> = {};
  for (const m of Object.values(b.byKey)) assets[m.hash] = m;
  const characters: Record<string, LegacyCharacter> = {};
  for (const c of b.characters) {
    const id = `char_${c.key}`;
    characters[id] = {
      id,
      name: c.name,
      notes: c.notes,
      defaultLook: { ...c.defaultLook },
      variants: { outfits: [...c.outfits], poses: [...c.poses], expressions: [...c.expressions] },
      art: {
        heads: Object.fromEntries(Object.entries(c.heads).map(([k, v]) => [k, b.byKey[v].hash])),
        bodies: Object.fromEntries(Object.entries(c.bodies).map(([k, v]) => [k, b.byKey[v].hash])),
        complete: {},
      },
    };
  }
  const legacy: LegacyProject & { schemaVersion: 2 } = {
    schemaVersion: 2 as never,
    id: newId('proj'),
    title,
    revision: 0,
    scene: { backgroundAsset: b.byKey[b.background].hash, propAsset: b.byKey[b.prop].hash, propName: 'Letter', beatIds: [], defaultLooks: {}, initialPropHolder: 'char_arun' },
    characters,
    beats: {},
    lines: {},
    panels: {},
    continuity: {},
    assets,
  };
  const p = migrateLegacy(legacy);
  const traits: Record<string, string[]> = {
    char_mira: ['long dark hair', 'buttons her coat when guarded', 'warm brown skin'],
    char_arun: ['short dark hair', 'stubble', 'holds things close when hiding something'],
  };
  return {
    ...p,
    chapters: { ch_1: { ...p.chapters.ch_1, title: 'Chapter 1' } },
    scenes: { sc_1: { ...p.scenes.sc_1, title: 'Platform 2' } },
    locations: { loc_1: { ...p.locations.loc_1, name: 'Abandoned railway station' } },
    characters: Object.fromEntries(Object.entries(p.characters).map(([k, c]) => [k, { ...c, traits: traits[k] ?? [] }])),
  };
}

export const DEMO_SCRIPT = `[Wide shot. An abandoned railway station.]
Mira: You said you never received my letter.
Arun: I was trying to protect you.

[Close-up on the letter.]
Mira: Then why are you holding it?

[Arun holds out the letter.]
Arun: Read it. Then decide.

[Mira reads.]
Mira: This is my father's handwriting.

[The last train never came.]
Arun: He asked me to wait until you were ready.
Mira: I was ready ten years ago.`;

/** The railway-station demonstration, built through ordinary domain commands. */
export function createDemoProject(b: Builtins): Project {
  let p = createEmptyProject(b, 'The Letter at Platform 2');
  const run = (c: Command) => {
    const r = executeCommand(p, c);
    if (!r.ok) throw new Error(`Demo setup failed: ${r.error}`);
    p = r.project;
  };
  run({ type: 'importBeats', sceneId: 'sc_1', beats: previewToBeats(parseScript(DEMO_SCRIPT), { Mira: 'char_mira', Arun: 'char_arun' }), atIndex: 0 });
  // Stage both characters where the script only names one speaker.
  const panels = () => readingOrder(p).map((id) => p.panels[id]);
  for (const i of [1, 2]) {
    for (const who of ['char_mira', 'char_arun'])
      if (!panels()[i].characters.some((c) => c.characterId === who)) run({ type: 'placeCharacter', panelId: panels()[i].id, characterId: who });
    for (const c of panels()[i].characters) run({ type: 'setInstance', panelId: panels()[i].id, instanceId: c.id, patch: { x: c.characterId === 'char_mira' ? 250 : 550, facing: c.characterId === 'char_mira' ? 'right' : 'left' } });
  }
  const inst = (i: number, who: 'mira' | 'arun') => panels()[i].characters.find((c) => c.characterId === `char_${who}`)!;
  const prop = 'prop_1';

  run({ type: 'setProp', panelId: panels()[0].id, propId: prop, patch: { visible: false } });
  run({ type: 'setLookOverride', panelId: panels()[0].id, instanceId: inst(0, 'mira').id, field: 'expression', value: 'concerned' });
  run({ type: 'setPanel', panelId: panels()[1].id, patch: { framing: 'close' } });
  run({ type: 'setLookOverride', panelId: panels()[1].id, instanceId: inst(1, 'mira').id, field: 'expression', value: 'concerned' });
  run({ type: 'setLookOverride', panelId: panels()[1].id, instanceId: inst(1, 'arun').id, field: 'pose', value: 'gesturing' });
  // Panel 3 draws Mira holding the letter, which disagrees with the story until the handoff is recorded.
  run({ type: 'setPanel', panelId: panels()[2].id, patch: { framing: 'medium' } });
  run({ type: 'setLookOverride', panelId: panels()[2].id, instanceId: inst(2, 'mira').id, field: 'pose', value: 'gesturing' });
  run({ type: 'setProp', panelId: panels()[2].id, propId: prop, holder: 'char_mira' });
  run({ type: 'setInstance', panelId: panels()[3].id, instanceId: inst(3, 'mira').id, patch: { x: 400 } });
  run({ type: 'setPanel', panelId: panels()[3].id, patch: { framing: 'close', gap: 96 } });
  run({ type: 'setLookOverride', panelId: panels()[3].id, instanceId: inst(3, 'mira').id, field: 'expression', value: 'surprised' });
  run({ type: 'setLookOverride', panelId: panels()[3].id, instanceId: inst(3, 'mira').id, field: 'pose', value: 'gesturing' });
  run({ type: 'setLookOverride', panelId: panels()[4].id, instanceId: inst(4, 'arun').id, field: 'expression', value: 'concerned' });
  run({ type: 'setProp', panelId: panels()[4].id, propId: prop, patch: { visible: false } });
  run({ type: 'insertBeat', sceneId: 'sc_1', index: 5 });
  run({ type: 'setPanel', panelId: panels()[5].id, patch: { framing: 'medium', height: 480 } });
  run({ type: 'setProp', panelId: panels()[5].id, propId: prop, patch: { visible: false } });
  run({ type: 'setLookOverride', panelId: panels()[5].id, instanceId: inst(5, 'mira').id, field: 'expression', value: 'suspicious' });
  run({ type: 'addLine', beatId: panels()[5].beatId, line: { kind: 'direction', text: 'Silence. A distant whistle.' } });
  // Chapter 2 starts empty so the demo can summon a saved character there.
  run({ type: 'addChapter', title: 'Chapter 2: Ten years later', chapterId: 'ch_2', sceneId: 'sc_2' });
  run({ type: 'updateScene', sceneId: 'sc_2', patch: { title: 'The new line' } });
  run({ type: 'addLine', beatId: panels()[0].beatId, line: { kind: 'caption', text: 'Platform 2. The last stop on a line nobody uses.' }, index: 1 });
  const cap = panels()[0].bubbles.find((x) => x.kind === 'caption')!;
  run({ type: 'setBubble', panelId: panels()[0].id, bubbleId: cap.id, patch: { x: 16, y: 520, width: 440 } });
  run({ type: 'addLine', beatId: panels()[5].beatId, line: { kind: 'sfx', text: 'Whooo' } });
  const sfx = panels()[5].bubbles.find((x) => x.kind === 'sfx')!;
  run({ type: 'setBubble', panelId: panels()[5].id, bubbleId: sfx.id, patch: { x: 470, y: 40, width: 280 } });
  return { ...p, revision: 0 };
}
