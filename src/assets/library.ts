// Built-in art library: turns generated SVG art into content-addressed assets and the commands that
// use them (characters, backdrops, panel effects, overlays, props). Everything goes through commands.
import { newId, type Command } from '../domain/commands';
import { artInsertIndex, findLayer, panelImageLayer } from '../domain/layers';
import { layerBase, SCENE_HEIGHT, SCENE_WIDTH, type AssetMeta, type BlendMode, type ID, type Layer, type Look, type Project } from '../domain/types';
import { sha256Hex } from '../persistence/hash';
import { ART, artByKey, type ArtPiece } from './art/backdrops';
import { BODY_FEET, BODY_H, BODY_NECK, BODY_W, bodySvg, EXPRESSIONS, HEAD_H, HEAD_NECK, HEAD_W, headSvg, POSES, referenceSvg, type CharacterDesign } from './art/characters';

export const LIBRARY_PROVENANCE = 'Original PanelCraft artwork (bundled, CC0)';
const enc = new TextEncoder();

export interface BuiltAsset {
  meta: AssetMeta;
  blob: Blob;
}

export async function svgAsset(svg: string, role: AssetMeta['role'], name: string, width: number, height: number, anchors: AssetMeta['anchors'] = {}, facing?: AssetMeta['facing']): Promise<BuiltAsset> {
  const bytes = enc.encode(svg);
  const hash = await sha256Hex(bytes);
  return { meta: { hash, role, mime: 'image/svg+xml', width, height, name, provenance: LIBRARY_PROVENANCE, anchors, ...(facing ? { facing } : {}) }, blob: new Blob([bytes], { type: 'image/svg+xml' }) };
}

const cache = new Map<string, Promise<BuiltAsset>>();
/** Asset for one library piece (cached per session). */
export function artAsset(key: string): Promise<BuiltAsset> {
  let p = cache.get(key);
  if (!p) {
    const a = artByKey(key);
    if (!a) return Promise.reject(new Error(`Unknown library art “${key}”.`));
    const role: AssetMeta['role'] = a.kind === 'backdrop' ? 'background' : a.kind === 'prop' ? 'prop' : 'image';
    p = svgAsset(a.svg, role, a.name, a.width, a.height, a.hand ? { hand: a.hand } : {});
    cache.set(key, p);
  }
  return p;
}

export const libraryPieces = (kind?: ArtPiece['kind']) => ART.filter((a) => !kind || a.kind === kind);

// ---------------------------------------------------------------- characters

export const lookName = (l: Pick<Look, 'pose' | 'expression'>) => `${l.pose[0].toUpperCase()}${l.pose.slice(1)} · ${l.expression}`;

export interface CharacterBuild {
  blobs: Map<string, Blob>;
  commands: Command[];
  characterId: ID;
}

/**
 * Generate a full modular character (7 expressions × 2 poses) and the commands that create it:
 * register art, create the character with a reference sheet, then one library variant per look.
 */
export async function buildCharacter(design: CharacterDesign, opts: { id?: ID; name: string; notes: string; traits: string[]; outfit: string }): Promise<CharacterBuild> {
  const characterId = opts.id ?? newId('char');
  const tag = characterId.replace(/[^a-z0-9]/gi, '');
  const blobs = new Map<string, Blob>();
  const metas: AssetMeta[] = [];
  const add = (b: BuiltAsset) => {
    blobs.set(b.meta.hash, b.blob);
    metas.push(b.meta);
    return b.meta.hash;
  };
  const heads: Record<string, string> = {};
  for (const e of EXPRESSIONS) heads[e] = add(await svgAsset(headSvg(design, e, `${tag}h${e}`), 'head', `${opts.name} — ${e}`, HEAD_W, HEAD_H, { neck: HEAD_NECK }, 'right'));
  const bodies: Record<string, string> = {};
  for (const p of POSES) {
    const b = bodySvg(design, p, `${tag}b${p}`);
    bodies[p] = add(await svgAsset(b.svg, 'body', `${opts.name} — ${opts.outfit}, ${p}`, BODY_W, BODY_H, { feet: BODY_FEET, neck: BODY_NECK, hand: b.hand }, 'right'));
  }
  const ref = referenceSvg(design, `${tag}r`);
  const refHash = add(await svgAsset(ref.svg, 'reference', `${opts.name} — reference sheet`, ref.width, ref.height));
  const look = (pose: string, expression: string): Look => ({ outfit: opts.outfit, pose, expression, view: 'front' });
  const variant = (pose: string, expression: string) => ({
    name: lookName({ pose, expression }),
    look: look(pose, expression),
    art: { kind: 'modular' as const, head: heads[expression], body: bodies[pose] },
    snapshot: null,
    provenance: { kind: 'builtin' as const, note: LIBRARY_PROVENANCE },
  });
  const swatches = [design.skin, design.hair, design.eyes, design.outfit.main, design.outfit.second, design.outfit.trim];
  const commands: Command[] = [
    ...metas.map((meta): Command => ({ type: 'registerAsset', meta })),
    {
      type: 'createCharacter',
      character: { id: characterId, name: opts.name, notes: opts.notes, traits: opts.traits, swatches },
      reference: { view: 'front', name: 'Reference sheet', asset: refHash, snapshot: null },
      variant: variant('standing', 'neutral'),
    },
  ];
  for (const p of POSES) for (const e of EXPRESSIONS) if (!(p === 'standing' && e === 'neutral')) commands.push({ type: 'addVariant', variant: { characterId, ...variant(p, e) } });
  return { blobs, commands, characterId };
}

// ---------------------------------------------------------------- inserting library art

export type InsertMode = 'image-layer' | 'scene-backdrop' | 'panel-background' | 'overlay' | 'prop' | 'creature';

export function defaultMode(a: ArtPiece): InsertMode {
  return a.kind === 'backdrop' ? 'scene-backdrop' : a.kind === 'effect' ? 'panel-background' : a.kind === 'overlay' ? 'overlay' : a.kind === 'prop' ? 'prop' : 'creature';
}

/** Commands that place library art. The caller registers the asset blob in the session store first. */
export function insertArtCommands(project: Project, a: ArtPiece, meta: AssetMeta, target: { sceneId: ID; panelId: ID | null }, mode: InsertMode = defaultMode(a), opts: { layerId?: ID; blend?: BlendMode; opacity?: number; propId?: ID; holder?: ID | null; scope?: 'scene' | 'location' } = {}): { label: string; commands: Command[] } {
  const reg: Command[] = project.assets[meta.hash] ? [] : [{ type: 'registerAsset', meta }];
  const scene = project.scenes[target.sceneId];
  if (a.kind === 'backdrop' && mode === 'panel-background' && target.panelId)
    return { label: `Panel backdrop: ${a.name}`, commands: [...reg, { type: 'setPanelBackdrop', panelId: target.panelId, asset: meta.hash }] };
  if (mode === 'scene-backdrop')
    return { label: `Backdrop: ${a.name}`, commands: [...reg, { type: 'setSceneBackdrop', sceneId: scene.id, backgroundAsset: meta.hash, scope: opts.scope ?? 'scene', name: scene.locationId ? undefined : a.name }] };
  if (mode === 'prop') {
    const propId = opts.propId ?? newId('prop');
    const cmds: Command[] = [...reg, { type: 'addProp', id: propId, name: a.name, asset: meta.hash }];
    if (target.panelId) {
      const panel = project.panels[target.panelId];
      const holder = opts.holder !== undefined ? opts.holder : (panel.characters[0]?.characterId ?? null);
      cmds.push({ type: 'setInitialProp', sceneId: scene.id, propId, holder }, { type: 'placeProp', panelId: target.panelId, propId });
    } else cmds.push({ type: 'setInitialProp', sceneId: scene.id, propId, holder: null });
    return { label: `Add ${a.name}`, commands: cmds };
  }
  if (!target.panelId) throw new Error('Select a panel first.');
  const panel = project.panels[target.panelId];
  const layerId = opts.layerId ?? newId('ly');
  let layer: Layer;
  let index: number;
  if (mode === 'image-layer') {
    layer = panelImageLayer(layerId, meta, panel.height);
    index = artInsertIndex(panel.layers);
  } else if (mode === 'creature') {
    const s = Math.min(1, (SCENE_HEIGHT * 0.8) / meta.height);
    layer = { ...layerBase(layerId, a.name), kind: 'image', asset: meta.hash, space: 'scene', x: SCENE_WIDTH / 2, y: SCENE_HEIGHT - 30 - (meta.height * s) / 2, scale: s, rotation: 0, flipX: false };
    const bg = panel.layers.findIndex((l) => l.kind === 'background');
    index = bg + 1;
  } else {
    const scale = Math.max(800 / meta.width, panel.height / meta.height);
    layer = { ...layerBase(layerId, a.name), kind: 'image', asset: meta.hash, space: 'panel', x: 400, y: panel.height / 2, scale, rotation: 0, flipX: false };
    if (mode === 'panel-background') {
      const bg = panel.layers.findIndex((l) => l.kind === 'background');
      index = bg + 1;
    } else {
      index = artInsertIndex(panel.layers);
      layer = { ...layer, blend: opts.blend ?? a.blend ?? 'normal', opacity: opts.opacity ?? 1 };
    }
  }
  if (findLayer(panel.layers, layerId)) throw new Error('That layer already exists.');
  return { label: `${mode === 'image-layer' ? 'Image layer' : mode === 'overlay' ? 'Overlay' : mode === 'creature' ? 'Add' : 'Panel background'}: ${a.name}`, commands: [...reg, { type: 'addLayer', panelId: panel.id, layer, index }] };
}
