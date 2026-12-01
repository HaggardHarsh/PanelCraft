import type { Project as LegacyProject } from '../legacy/types';
import { BUILTIN_STYLES } from './defaults';
import { normalizePins } from './resolve';
import {
  type OutputProfile,
  layerBase,
  SCHEMA_VERSION,
  type AssetMeta,
  type AssetRole,
  type Character,
  type CharacterInstance,
  type ContinuityEvent,
  type Layer,
  type Panel,
  type Project,
  type VariantVersion,
} from './types';

const ROLE: Record<string, AssetRole> = {
  background: 'background',
  prop: 'prop',
  head: 'head',
  body: 'body',
  complete: 'figure',
  element: 'image',
};

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'x';

/** Upgrade a v1 or v2 single-scene project to schema v3 (one chapter, one scene). Pure. */
export function migrateLegacy(input: LegacyProject & { schemaVersion: 1 | 2 }): Project {
  const old: LegacyProject = structuredClone(input);
  if ((input.schemaVersion as number) === 1)
    for (const p of Object.values(old.panels)) (p as { elements?: unknown[] }).elements ??= [];

  const chapterId = 'ch_1';
  const sceneId = 'sc_1';
  const locationId = 'loc_1';
  const propId = 'prop_1';

  const assets: Record<string, AssetMeta> = {};
  for (const [h, a] of Object.entries(old.assets))
    assets[h] = { ...a, role: ROLE[a.role] ?? 'image', mime: a.mime as AssetMeta['mime'] };

  const variants: Record<string, VariantVersion> = {};
  const characters: Record<string, Character> = {};
  const lineageFor = new Map<string, string>();
  let n = 0;
  for (const c of Object.values(old.characters)) {
    for (const outfit of c.variants.outfits)
      for (const pose of c.variants.poses)
        for (const expression of c.variants.expressions) {
          const key = `${outfit}/${pose}/${expression}`;
          const complete = c.art.complete[key];
          const head = c.art.heads[expression];
          const body = c.art.bodies[`${outfit}/${pose}`];
          if (!complete && !(head && body)) continue;
          n++;
          const lineageId = `lin_${slug(c.id)}_${slug(key)}_${n}`;
          const id = `var_${slug(c.id)}_${slug(key)}_${n}_1`;
          const artAsset = complete ? old.assets[complete] : old.assets[body];
          const builtin = artAsset?.provenance.startsWith('Original PanelCraft');
          variants[id] = {
            id,
            characterId: c.id,
            lineageId,
            version: 1,
            name: `${outfit}, ${pose}, ${expression}`,
            look: { outfit, pose, expression, view: 'front' },
            art: complete
              ? {
                  kind: 'figure',
                  asset: complete,
                  feet: old.assets[complete].anchors.feet ?? { x: old.assets[complete].width / 2, y: old.assets[complete].height },
                  ...(old.assets[complete].anchors.hand ? { hand: old.assets[complete].anchors.hand } : {}),
                }
              : { kind: 'modular', head, body },
            snapshot: null,
            provenance: { kind: builtin ? 'builtin' : 'migrated', note: 'Converted from a v1/v2 character slot' },
            panelOnly: null,
            supersedes: null,
            createdAt: 0,
          };
          lineageFor.set(`${c.id}|${key}`, lineageId);
        }
    const dk = `${c.defaultLook.outfit}/${c.defaultLook.pose}/${c.defaultLook.expression}`;
    characters[c.id] = {
      id: c.id,
      name: c.name,
      notes: c.notes,
      traits: [],
      swatches: [],
      defaultLook: { ...c.defaultLook, view: 'front' },
      defaultLineage: lineageFor.get(`${c.id}|${dk}`) ?? null,
      referenceIds: [],
      createdAt: 0,
    };
  }

  const panels: Record<string, Panel> = {};
  for (const op of Object.values(old.panels)) {
    const instances: CharacterInstance[] = op.characters.map((ci) => ({
      id: ci.id,
      characterId: ci.characterId,
      x: ci.x,
      y: ci.y,
      scale: ci.scale,
      facing: ci.facing,
      crop: null,
      overrides: { ...ci.overrides },
      artOverride: null,
      pins: {},
      detachedLayerId: null,
    }));
    const elements = (op as { elements?: LegacyElement[] }).elements ?? [];
    const imageLayer = (e: LegacyElement): Layer => ({
      ...layerBase(`ly_${e.id}`, e.name),
      visible: !e.hidden,
      locked: e.locked,
      opacity: e.opacity,
      kind: 'image',
      asset: e.asset,
      space: 'scene',
      x: e.x,
      y: e.y,
      scale: e.scale,
      rotation: e.rotation,
      flipX: e.flipX,
    });
    // Same paint order the v1/v2 renderer used: background, characters by feet height, prop, balloons.
    const byY = [...op.characters].map((c, i) => ({ c, i })).sort((a, b) => a.c.y - b.c.y || a.i - b.i);
    const layers: Layer[] = [
      { ...layerBase(`ly_bg_${op.id}`, 'Background'), kind: 'background' },
      ...elements.filter((e) => !e.front).map(imageLayer),
      ...byY.map(({ c }): Layer => ({ ...layerBase(`ly_${c.id}`, old.characters[c.characterId]?.name ?? 'Character'), kind: 'character', instanceId: c.id })),
      { ...layerBase(`ly_prop_${op.id}`, old.scene.propName || 'Prop'), kind: 'prop', propId },
      ...elements.filter((e) => e.front).map(imageLayer),
      ...op.bubbles.map((b, i): Layer => ({ ...layerBase(`ly_${b.id}`, `Balloon ${i + 1}`), kind: 'lettering', bubbleId: b.id })),
    ];
    panels[op.id] = {
      id: op.id,
      beatId: op.beatId,
      framing: op.framing,
      height: op.height,
      gap: op.gap,
      characters: instances,
      props: { [propId]: { ...op.prop } },
      bubbles: op.bubbles.map((b) => ({ ...b, kind: 'speech', styleId: null, tail: null, rotation: 0 })),
      layers,
    };
  }

  const continuity: Record<string, ContinuityEvent> = {};
  for (const e of Object.values(old.continuity))
    continuity[e.id] = {
      id: e.id,
      sceneId,
      panelId: e.panelId,
      fact: e.fact.kind === 'outfit' ? { kind: 'outfit', characterId: e.fact.characterId } : { kind: 'propHolder', propId },
      value: e.value,
      note: e.note,
    };

  const project: Project = {
    schemaVersion: SCHEMA_VERSION,
    id: old.id,
    title: old.title,
    revision: old.revision,
    canvas: { density: 2 },
    chapterOrder: [chapterId],
    chapters: { [chapterId]: { id: chapterId, title: 'Chapter 1', sceneIds: [sceneId] } },
    scenes: {
      [sceneId]: {
        id: sceneId,
        chapterId,
        title: 'Scene 1',
        locationId,
        beatIds: [...old.scene.beatIds],
        defaultLooks: structuredClone(old.scene.defaultLooks),
        initialProps: { [propId]: old.scene.initialPropHolder },
      },
    },
    beats: Object.fromEntries(Object.values(old.beats).map((b) => [b.id, { ...b, sceneId }])),
    lines: structuredClone(old.lines),
    panels,
    characters,
    references: {},
    variants,
    drafts: {},
    props: { [propId]: { id: propId, name: old.scene.propName || 'Prop', asset: old.scene.propAsset } },
    locations: { [locationId]: { id: locationId, name: 'Location', backgroundAsset: old.scene.backgroundAsset } },
    continuity,
    styles: structuredClone(BUILTIN_STYLES),
    printLayouts: {},
    output: structuredClone(LEGACY_OUTPUT),
    assets,
  };
  return normalizePins(project);
}

interface LegacyElement {
  id: string;
  asset: string;
  name: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  flipX: boolean;
  opacity: number;
  hidden: boolean;
  locked: boolean;
  front: boolean;
}

/** Profile given to projects made before output profiles existed: a vertical webtoon, as before. */
export const LEGACY_OUTPUT: OutputProfile = {
  version: 1,
  presetId: 'vertical-webtoon',
  label: 'Vertical webtoon (WEBTOON CANVAS, 800 px)',
  format: 'vertical',
  reading: 'ltr',
  page: null,
  export: { kind: 'strips', width: 800, maxSliceHeight: 1280, destination: 'WEBTOON CANVAS' },
};

/** v3 → v4: add the output profile and print-layout reading direction. Never mutates the input. */
export function upgradeToV4<T>(doc: T): T {
  const d = doc as unknown as Record<string, unknown> & { printLayouts?: Record<string, Record<string, unknown>> };
  const layouts = Object.fromEntries(Object.entries(d.printLayouts ?? {}).map(([k, l]) => [k, { reading: 'ltr', ...l }]));
  return { ...d, schemaVersion: SCHEMA_VERSION, output: d.output ?? structuredClone(LEGACY_OUTPUT), printLayouts: layouts } as unknown as T;
}
