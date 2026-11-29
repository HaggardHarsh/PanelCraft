import { executeCommand, newId, type Command } from '../domain/commands';
import { panelOrder } from '../domain/resolve';
import { SCHEMA_VERSION, type AssetMeta, type Character, type Project } from '../domain/types';
import { sha256Hex } from '../persistence/hash';
import { SAMPLE_SCRIPT, parseScript, previewToBeats } from '../script/parse';
import { buildPack, PROVENANCE } from './pack';

export interface Builtins {
  /** pack key -> metadata */
  byKey: Record<string, AssetMeta>;
  blobs: Map<string, Blob>;
  characters: ReturnType<typeof buildPack>['characters'];
  background: string;
  prop: string;
}

let cached: Promise<Builtins> | null = null;

export function loadBuiltins(): Promise<Builtins> {
  cached ??= (async () => {
    const pack = buildPack();
    const byKey: Record<string, AssetMeta> = {};
    const blobs = new Map<string, Blob>();
    for (const a of pack.assets) {
      const bytes = new TextEncoder().encode(a.svg);
      const hash = await sha256Hex(bytes);
      byKey[a.key] = {
        hash,
        role: a.role,
        mime: 'image/svg+xml',
        width: a.width,
        height: a.height,
        name: a.name,
        provenance: PROVENANCE,
        facing: a.facing,
        anchors: a.anchors,
      };
      blobs.set(hash, new Blob([bytes], { type: 'image/svg+xml' }));
    }
    return { byKey, blobs, characters: pack.characters, background: pack.background, prop: pack.prop };
  })();
  return cached;
}

export function createEmptyProject(b: Builtins, title = 'Untitled comic'): Project {
  const assets: Record<string, AssetMeta> = {};
  for (const m of Object.values(b.byKey)) assets[m.hash] = m;
  const characters: Record<string, Character> = {};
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
  return {
    schemaVersion: SCHEMA_VERSION,
    id: newId('proj'),
    title,
    revision: 0,
    scene: {
      backgroundAsset: b.byKey[b.background].hash,
      propAsset: b.byKey[b.prop].hash,
      propName: 'Letter',
      beatIds: [],
      defaultLooks: {},
      initialPropHolder: 'char_arun',
    },
    characters,
    beats: {},
    lines: {},
    panels: {},
    continuity: {},
    assets,
  };
}

const DEMO_SCRIPT = `${SAMPLE_SCRIPT}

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
  const preview = parseScript(DEMO_SCRIPT);
  run({ type: 'importBeats', beats: previewToBeats(preview, { Mira: 'char_mira', Arun: 'char_arun' }), atIndex: 0 });
  const panels = () => panelOrder(p);
  const inst = (i: number, who: 'mira' | 'arun') => panels()[i].characters.find((c) => c.characterId === `char_${who}`)!;
  run({ type: 'setScene', patch: { initialPropHolder: 'char_arun' } });

  // Panel 1: wide establishing shot. Letter is hidden in Arun's pocket.
  run({ type: 'setProp', panelId: panels()[0].id, patch: { visible: false } });
  run({ type: 'setLookOverride', panelId: panels()[0].id, instanceId: inst(0, 'mira').id, field: 'expression', value: 'concerned' });
  // Panel 2: close-up on the letter, Arun holding it.
  run({ type: 'setPanel', panelId: panels()[1].id, patch: { framing: 'close' } });
  run({ type: 'setLookOverride', panelId: panels()[1].id, instanceId: inst(1, 'mira').id, field: 'expression', value: 'concerned' });
  run({ type: 'setLookOverride', panelId: panels()[1].id, instanceId: inst(1, 'arun').id, field: 'pose', value: 'gesturing' });
  // Panel 3: Arun holds it out; Mira is drawn holding it, which disagrees with the story (handoff not recorded).
  run({ type: 'setPanel', panelId: panels()[2].id, patch: { framing: 'medium' } });
  run({ type: 'setLookOverride', panelId: panels()[2].id, instanceId: inst(2, 'mira').id, field: 'pose', value: 'gesturing' });
  run({ type: 'setProp', panelId: panels()[2].id, holder: 'char_mira' });
  // Panel 4: Mira alone, surprised.
  run({ type: 'removeCharacterFromPanel', panelId: panels()[3].id, instanceId: inst(3, 'arun').id });
  run({ type: 'setInstance', panelId: panels()[3].id, instanceId: inst(3, 'mira').id, patch: { x: 400 } });
  run({ type: 'setPanel', panelId: panels()[3].id, patch: { framing: 'close', gap: 96 } });
  run({ type: 'setLookOverride', panelId: panels()[3].id, instanceId: inst(3, 'mira').id, field: 'expression', value: 'surprised' });
  run({ type: 'setLookOverride', panelId: panels()[3].id, instanceId: inst(3, 'mira').id, field: 'pose', value: 'gesturing' });
  // Panel 5: wide closing exchange.
  run({ type: 'setLookOverride', panelId: panels()[4].id, instanceId: inst(4, 'arun').id, field: 'expression', value: 'concerned' });
  run({ type: 'setProp', panelId: panels()[4].id, patch: { visible: false } });
  // Panel 6: a silent reaction beat.
  run({ type: 'insertBeat', index: 5 });
  run({ type: 'setPanel', panelId: panels()[5].id, patch: { framing: 'medium', height: 480 } });
  run({ type: 'setProp', panelId: panels()[5].id, patch: { visible: false } });
  run({ type: 'setLookOverride', panelId: panels()[5].id, instanceId: inst(5, 'mira').id, field: 'expression', value: 'suspicious' });
  run({ type: 'addLine', beatId: panels()[5].beatId, line: { kind: 'direction', text: 'Silence. A distant whistle.' } });
  return { ...p, revision: 0 };
}
