import { z } from 'zod';

// The app's Content-Security-Policy forbids eval; tell zod not to probe for it (no console error).
z.config({ jitless: true });
import {
  GAP_MAX,
  GAP_MIN,
  MAX_CHARACTERS,
  MAX_INSTANCES_PER_PANEL,
  MAX_PANELS,
  MAX_PANELS_PER_SCENE,
  PANEL_HEIGHT_MAX,
  PANEL_HEIGHT_MIN,
  POSITION_MAX,
  POSITION_MIN,
  SCALE_MAX,
  SCALE_MIN,
  SCHEMA_VERSION,
  type Layer,
  type Project,
} from './types';
import { migrateLegacy, upgradeToV4 } from './migrate';

const id = z.string().min(1).max(120);
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const name = z.string().min(1).max(80);
const label = z.string().max(200);
const coord = z.number().finite().min(POSITION_MIN).max(POSITION_MAX);
const num = z.number().finite();
const point = z.object({ x: num, y: num });
const rect = z.object({ x: num, y: num, w: num, h: num });
const color = z.string().regex(/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/);
const look = z.object({ outfit: name, pose: name, expression: name, view: name });
const tiles = z.record(z.string().regex(/^-?\d+,-?\d+$/), hash);

const assetMeta = z.object({
  hash,
  role: z.enum(['background', 'prop', 'head', 'body', 'figure', 'image', 'reference', 'draft', 'mask', 'thumbnail']),
  mime: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']),
  width: z.number().int().min(1).max(8192),
  height: z.number().int().min(1).max(8192),
  name: label,
  provenance: z.string().max(500),
  facing: z.enum(['left', 'right']).optional(),
  anchors: z.object({ feet: point.optional(), neck: point.optional(), hand: point.optional() }),
  license: z
    .object({
      catalogEntryId: z.string().max(120),
      catalogVersion: z.string().max(60),
      sourceId: z.string().max(120),
      title: z.string().max(400),
      creator: z.string().max(400),
      creatorUrl: z.string().max(2000).nullable(),
      sourceUrl: z.string().max(2000),
      license: z.enum(['CC0-1.0', 'CC-BY-3.0', 'CC-BY-4.0', 'CC-BY-SA-3.0', 'CC-BY-SA-4.0', 'public-domain']),
      licenseUrl: z.string().max(2000),
      attributionText: z.string().max(2000).nullable(),
      modifications: z.string().max(2000),
    })
    .optional(),
});

const printTemplate = z.object({
  pageW: z.number().min(50).max(1000),
  pageH: z.number().min(50).max(1000),
  margin: z.number().min(0).max(100),
  gutter: z.number().min(0).max(50),
  bleed: z.number().min(0).max(20),
  ppi: z.number().int().min(72).max(1200),
  cropMarks: z.boolean(),
});

const effects = z.object({
  stroke: z.object({ enabled: z.boolean(), size: z.number().min(0).max(64), color }).nullable(),
  shadow: z
    .object({ enabled: z.boolean(), dx: num, dy: num, blur: z.number().min(0).max(128), color, opacity: z.number().min(0).max(1) })
    .nullable(),
  blur: z.object({ enabled: z.boolean(), radius: z.number().min(0).max(128) }).nullable(),
});

const layerBase = {
  id,
  name: label,
  visible: z.boolean(),
  locked: z.boolean(),
  alphaLock: z.boolean(),
  opacity: z.number().min(0).max(1),
  blend: z.enum([
    'normal',
    'multiply',
    'screen',
    'overlay',
    'darken',
    'lighten',
    'color-dodge',
    'color-burn',
    'hard-light',
    'soft-light',
    'difference',
    'exclusion',
    'hue',
    'saturation',
    'color',
    'luminosity',
  ]),
  clip: z.boolean(),
  mask: z.object({ tiles, fill: z.union([z.literal(0), z.literal(255)]), enabled: z.boolean() }).nullable(),
  effects,
};

const adjustment = z.discriminatedUnion('type', [
  z.object({ type: z.literal('brightnessContrast'), brightness: z.number().min(-100).max(100), contrast: z.number().min(-100).max(100) }),
  z.object({
    type: z.literal('levels'),
    inBlack: z.number().min(0).max(255),
    inWhite: z.number().min(0).max(255),
    gamma: z.number().min(0.1).max(9.99),
    outBlack: z.number().min(0).max(255),
    outWhite: z.number().min(0).max(255),
  }),
  z.object({ type: z.literal('curves'), points: z.array(z.tuple([z.number().min(0).max(255), z.number().min(0).max(255)])).min(2).max(16) }),
  z.object({
    type: z.literal('hueSaturation'),
    hue: z.number().min(-180).max(180),
    saturation: z.number().min(-100).max(100),
    lightness: z.number().min(-100).max(100),
  }),
]);

const shape = z.object({
  type: z.enum(['rect', 'ellipse', 'line', 'polygon']),
  points: z.array(point).min(2).max(256),
  fill: color.nullable(),
  stroke: color.nullable(),
  strokeWidth: z.number().min(0).max(200),
  radius: z.number().min(0).max(400),
});

const artCrop = z.object({
  x: num.min(0).max(1), y: num.min(0).max(1),
  w: num.positive().max(1), h: num.positive().max(1),
}).refine((r) => r.x + r.w <= 1.000001 && r.y + r.h <= 1.000001).nullable().optional();

const layer: z.ZodType<Layer> = z.lazy(() =>
  z.discriminatedUnion('kind', [
    z.object({ ...layerBase, kind: z.literal('background'), asset: hash.optional(), scale: num.min(0.01).max(20).optional(), x: num.optional(), y: num.optional(), crop: artCrop }),
    z.object({ ...layerBase, kind: z.literal('character'), instanceId: id }),
    z.object({ ...layerBase, kind: z.literal('prop'), propId: id }),
    z.object({ ...layerBase, kind: z.literal('lettering'), bubbleId: id }),
    z.object({ ...layerBase, kind: z.literal('paint'), tiles, detachedFrom: id.nullable() }),
    z.object({
      ...layerBase,
      kind: z.literal('image'),
      asset: hash,
      space: z.enum(['scene', 'panel']),
      x: coord,
      y: coord,
      scale: z.number().min(0.01).max(20),
      rotation: z.number().min(-360).max(360),
      flipX: z.boolean(),
      crop: artCrop,
    }),
    z.object({ ...layerBase, kind: z.literal('shape'), shape }),
    z.object({ ...layerBase, kind: z.literal('adjustment'), adjust: adjustment }),
    z.object({ ...layerBase, kind: z.literal('group'), children: z.array(layer).max(400), collapsed: z.boolean() }),
  ]),
) as z.ZodType<Layer>;

const snapshot = z.object({ layers: z.array(layer).max(400), bounds: rect, density: z.number().min(0.25).max(10.24) }).nullable();
const provenance = z.object({
  kind: z.enum(['builtin', 'drawn', 'uploaded', 'ai', 'painted-over', 'migrated']),
  note: z.string().max(500).optional(),
  jobId: z.string().max(120).optional(),
  model: z.string().max(120).optional(),
  sourceIds: z.array(id).max(32).optional(),
});
const poseGuide = z.object({
  preset: z.string().max(40),
  view: z.string().max(40),
  framing: z.enum(['wide', 'medium', 'close']),
  joints: z.record(z.string(), point),
});

const panel = z.object({
  id,
  beatId: id,
  framing: z.enum(['wide', 'medium', 'close']),
  height: z.number().int().min(PANEL_HEIGHT_MIN).max(PANEL_HEIGHT_MAX),
  gap: z.number().int().min(GAP_MIN).max(GAP_MAX),
  characters: z
    .array(
      z.object({
        id,
        characterId: id,
        x: coord,
        y: coord,
        scale: z.number().min(SCALE_MIN).max(SCALE_MAX),
        facing: z.enum(['left', 'right']),
        crop: rect.nullable(),
        overrides: look.partial(),
        artOverride: id.nullable(),
        pins: z.record(z.string(), id),
        detachedLayerId: id.nullable(),
      }),
    )
    .max(MAX_INSTANCES_PER_PANEL),
  props: z.record(
    z.string(),
    z.object({ visible: z.boolean(), holderOverride: id.nullable().optional(), x: coord, y: coord, scale: z.number().min(SCALE_MIN).max(SCALE_MAX) }),
  ),
  bubbles: z
    .array(
      z.object({
        id,
        lineId: id,
        kind: z.enum(['speech', 'thought', 'whisper', 'shout', 'caption', 'sfx']),
        styleId: id.nullable(),
        x: num,
        y: num,
        width: z.number().min(60).max(800),
        tail: point.nullable(),
        rotation: z.number().min(-180).max(180),
      }),
    )
    .max(40),
  layers: z.array(layer).max(400),
});

export const projectSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id,
  title: z.string().min(1).max(120),
  revision: z.number().int().min(0),
  canvas: z.object({ density: z.number().min(0.25).max(10.24) }),
  output: z.object({
    version: z.literal(1),
    presetId: z.string().min(1).max(80),
    label: z.string().max(200),
    format: z.enum(['paged', 'vertical']),
    reading: z.enum(['ltr', 'rtl']),
    page: printTemplate.nullable(),
    export: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('strips'), width: z.number().int().min(200).max(4000), maxSliceHeight: z.number().int().min(400).max(60000), maxFileBytes: z.number().int().min(1000).optional(), destination: z.string().max(120) }),
      z.object({ kind: z.literal('print'), format: z.enum(['pdf', 'png']), destination: z.string().max(120) }),
    ]),
  }),
  chapterOrder: z.array(id).max(200),
  chapters: z.record(z.string(), z.object({ id, title: z.string().min(1).max(120), sceneIds: z.array(id).max(100) })),
  scenes: z.record(
    z.string(),
    z.object({
      id,
      chapterId: id,
      title: z.string().min(1).max(120),
      locationId: id.nullable(),
      excerpts: z.record(id, z.string().max(20000)).optional(),
      beatIds: z.array(id).max(MAX_PANELS_PER_SCENE),
      defaultLooks: z.record(z.string(), look.partial()),
      initialProps: z.record(z.string(), id.nullable()),
    }),
  ),
  beats: z.record(z.string(), z.object({ id, sceneId: id, lineIds: z.array(id).max(40), panelId: id, adaptation: z.object({ excerptId: id, source: z.string().max(20000), setting: z.string().max(4000), direction: z.string().max(4000) }).optional() })),
  lines: z.record(
    z.string(),
    z.discriminatedUnion('kind', [
      z.object({ id, kind: z.literal('dialogue'), speakerId: id, text: z.string().max(4000) }),
      z.object({ id, kind: z.enum(['direction', 'caption', 'sfx']), text: z.string().max(4000) }),
    ]),
  ),
  panels: z.record(z.string(), panel),
  characters: z.record(
    z.string(),
    z.object({
      id,
      name,
      notes: z.string().max(4000),
      traits: z.array(z.string().min(1).max(200)).max(40),
      swatches: z.array(color).max(24),
      defaultLook: look,
      defaultLineage: id.nullable(),
      referenceIds: z.array(id).max(64),
      createdAt: num,
    }),
  ),
  references: z.record(
    z.string(),
    z.object({ id, characterId: id, view: name, name: label, asset: hash, snapshot, supersedes: id.nullable(), createdAt: num }),
  ),
  variants: z.record(
    z.string(),
    z.object({
      id,
      characterId: id,
      lineageId: id,
      version: z.number().int().min(1),
      name: label,
      look,
      art: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('modular'), head: hash, body: hash }),
        z.object({ kind: z.literal('figure'), asset: hash, feet: point, hand: point.optional(), neck: point.optional(), unit: z.number().min(0.01).max(10).optional() }),
      ]),
      snapshot,
      provenance,
      panelOnly: id.nullable(),
      supersedes: id.nullable(),
      createdAt: num,
    }),
  ),
  drafts: z.record(
    z.string(),
    z.object({
      id,
      characterId: id.nullable(),
      sourceVariantId: id.nullable(),
      sourceReferenceIds: z.array(id).max(16),
      inputAssets: z.array(hash).max(16),
      request: z.object({
        mode: z.enum(['pose', 'feature', 'combine', 'generate']),
        prompt: z.string().max(4000),
        preserveTraits: z.array(z.string().max(200)).max(40),
        changeTraits: z.array(z.string().max(200)).max(40),
        look,
        pose: poseGuide.nullable(),
        maskAsset: hash.nullable(),
        sourceAsset: hash.nullable(),
      }),
      provider: z
        .object({ name: z.string().max(80), model: z.string().max(120), jobId: z.string().max(120), capabilityNote: z.string().max(500).optional() })
        .nullable(),
      resultAsset: hash.nullable(),
      candidates: z.array(hash).max(4).optional(),
      status: z.enum(['pending', 'ready', 'failed', 'discarded']),
      error: z.string().max(1000).nullable(),
      target: z.object({ panelId: id, instanceId: id, fingerprint: z.string().max(200) }).nullable(),
      createdAt: num,
    }),
  ),
  props: z.record(z.string(), z.object({ id, name, asset: hash.nullable() })),
  locations: z.record(z.string(), z.object({ id, name, backgroundAsset: hash.nullable() })),
  continuity: z.record(
    z.string(),
    z.object({
      id,
      sceneId: id,
      panelId: id,
      fact: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('outfit'), characterId: id }),
        z.object({ kind: z.literal('propHolder'), propId: id }),
      ]),
      value: z.string().max(80).nullable(),
      note: z.string().max(1000),
    }),
  ),
  styles: z.record(
    z.string(),
    z.object({
      id,
      name,
      font: z.string().min(1).max(60),
      size: z.number().min(8).max(200),
      weight: z.number().int().min(100).max(900),
      italic: z.boolean(),
      uppercase: z.boolean(),
      color,
      fill: color,
      outline: color,
      radius: z.number().min(0).max(60).optional(),
      border: z.number().min(0).max(12).optional(),
    }),
  ),
  printLayouts: z.record(
    z.string(),
    z.object({
      id,
      name,
      chapterId: id,
      template: printTemplate,
      pages: z
        .array(
          z.object({
            id,
            ink: z.array(z.object({ color: z.string().regex(/^#[0-9a-f]{6}$/i), width: z.number().positive().max(100), points: z.array(point).min(1).max(8192) })).max(10000).optional(),
            slots: z
              .array(z.object({ id, panelId: id, x: num, y: num, w: z.number().positive(), h: z.number().positive(), fit: z.enum(['cover', 'contain']) }))
              .max(24),
          }),
        )
        .max(500),
      reading: z.enum(['ltr', 'rtl']),
    }),
  ),
  assets: z.record(z.string(), assetMeta),
});

export function walkLayers(layers: Layer[], fn: (l: Layer, depth: number, parent: Layer[]) => void, depth = 0) {
  for (const l of layers) {
    fn(l, depth, layers);
    if (l.kind === 'group') walkLayers(l.children, fn, depth + 1);
  }
}

/** Referential and capacity checks the schema cannot express. */
export function checkReferences(p: Project): string[] {
  const errs: string[] = [];
  const err = (m: string) => errs.length < 50 && errs.push(m);
  const ids = new Set<string>();
  const unique = (kind: string, list: string[]) => {
    for (const i of list) {
      if (ids.has(i)) err(`ID ${i} (${kind}) is not unique.`);
      ids.add(i);
    }
  };
  const keyed = (kind: string, map: Record<string, { id: string }>) => {
    for (const [k, v] of Object.entries(map)) if (k !== v.id) err(`${kind} key ${k} does not match its ID.`);
    unique(kind, Object.keys(map));
  };
  keyed('chapter', p.chapters);
  keyed('scene', p.scenes);
  keyed('beat', p.beats);
  keyed('line', p.lines);
  keyed('panel', p.panels);
  keyed('character', p.characters);
  keyed('reference', p.references);
  keyed('variant', p.variants);
  keyed('draft', p.drafts);
  keyed('prop', p.props);
  keyed('location', p.locations);
  keyed('continuity event', p.continuity);
  keyed('style', p.styles);
  keyed('print layout', p.printLayouts);
  for (const [k, a] of Object.entries(p.assets)) if (k !== a.hash) err(`Asset key ${k} does not match its hash.`);
  const asset = (h: string | null | undefined, where: string) => {
    if (h && !p.assets[h]) err(`${where} references missing artwork ${h.slice(0, 10)}…`);
  };

  if (Object.keys(p.characters).length > MAX_CHARACTERS) err(`A project supports at most ${MAX_CHARACTERS} characters.`);
  if (Object.keys(p.panels).length > MAX_PANELS) err(`A project supports at most ${MAX_PANELS} panels.`);

  // Story tree: every chapter, scene, beat, line and panel is reachable exactly once.
  const seenScenes = new Set<string>();
  const seenBeats = new Set<string>();
  const lineBeat = new Map<string, string>();
  if (new Set(p.chapterOrder).size !== p.chapterOrder.length) err('Chapter order contains duplicates.');
  for (const cid of p.chapterOrder) {
    const ch = p.chapters[cid];
    if (!ch) {
      err(`Chapter order references missing chapter ${cid}.`);
      continue;
    }
    for (const sid of ch.sceneIds) {
      const sc = p.scenes[sid];
      if (!sc) err(`Chapter “${ch.title}” references missing scene ${sid}.`);
      else if (sc.chapterId !== cid) err(`Scene “${sc.title}” does not point back to its chapter.`);
      if (seenScenes.has(sid)) err(`Scene ${sid} appears more than once.`);
      seenScenes.add(sid);
      if (!sc) continue;
      if (sc.beatIds.length > MAX_PANELS_PER_SCENE) err(`A scene holds at most ${MAX_PANELS_PER_SCENE} panels.`);
      if (sc.locationId && !p.locations[sc.locationId]) err(`Scene “${sc.title}” references a missing location.`);
      for (const c of Object.keys(sc.defaultLooks)) if (!p.characters[c]) err(`Scene “${sc.title}” has a default look for a missing character.`);
      for (const [prop, holder] of Object.entries(sc.initialProps)) {
        if (!p.props[prop]) err(`Scene “${sc.title}” tracks a missing prop.`);
        if (holder && !p.characters[holder]) err(`Scene “${sc.title}” starts a prop with an unknown holder.`);
      }
      for (const bid of sc.beatIds) {
        const b = p.beats[bid];
        if (!b) {
          err(`Scene “${sc.title}” references missing beat ${bid}.`);
          continue;
        }
        if (seenBeats.has(bid)) err(`Beat ${bid} appears more than once.`);
        seenBeats.add(bid);
        if (b.adaptation && (!b.adaptation.source || !sc.excerpts?.[b.adaptation.excerptId]?.includes(b.adaptation.source)))
          err(`Beat ${bid} references a missing source passage.`);
        if (b.sceneId !== sid) err(`Beat ${bid} does not point back to its scene.`);
        for (const lid of b.lineIds) {
          const l = p.lines[lid];
          if (!l) err(`Beat ${bid} references missing line ${lid}.`);
          else if (l.kind === 'dialogue' && !p.characters[l.speakerId]) err(`Line ${lid} has an unknown speaker.`);
          if (lineBeat.has(lid)) err(`Line ${lid} belongs to more than one beat.`);
          lineBeat.set(lid, bid);
        }
        const panel = p.panels[b.panelId];
        if (!panel) err(`Beat ${bid} references missing panel ${b.panelId}.`);
        else if (panel.beatId !== bid) err(`Panel ${panel.id} does not point back to beat ${bid}.`);
      }
    }
  }
  if (seenScenes.size !== Object.keys(p.scenes).length) err('Some scenes are not in any chapter.');
  if (seenBeats.size !== Object.keys(p.beats).length) err('Some beats are not in any scene.');
  if (lineBeat.size !== Object.keys(p.lines).length) err('Some script lines are not attached to a beat.');
  if (Object.keys(p.panels).length !== seenBeats.size) err('Some panels are not attached to a beat.');

  // Library
  for (const c of Object.values(p.characters)) {
    for (const r of c.referenceIds) if (p.references[r]?.characterId !== c.id) err(`Character “${c.name}” lists a reference that is not its own.`);
    if (c.defaultLineage && !Object.values(p.variants).some((v) => v.lineageId === c.defaultLineage && v.characterId === c.id))
      err(`Character “${c.name}” has a default variant that does not exist.`);
  }
  for (const r of Object.values(p.references)) {
    if (!p.characters[r.characterId]) err(`Reference ${r.id} belongs to a missing character.`);
    asset(r.asset, `Reference “${r.name}”`);
    if (r.supersedes && !p.references[r.supersedes]) err(`Reference ${r.id} supersedes a missing version.`);
  }
  for (const v of Object.values(p.variants)) {
    if (!p.characters[v.characterId]) err(`Variant ${v.id} belongs to a missing character.`);
    if (v.art.kind === 'modular') {
      asset(v.art.head, `Variant “${v.name}”`);
      asset(v.art.body, `Variant “${v.name}”`);
    } else asset(v.art.asset, `Variant “${v.name}”`);
    if (v.supersedes && !p.variants[v.supersedes]) err(`Variant ${v.id} supersedes a missing version.`);
  }
  for (const d of Object.values(p.drafts)) {
    asset(d.resultAsset, 'A draft');
    for (const h of d.candidates ?? []) asset(h, 'A draft option');
    for (const h of d.inputAssets) asset(h, 'A draft input');
  }
  for (const pr of Object.values(p.props)) asset(pr.asset, `Prop “${pr.name}”`);
  for (const loc of Object.values(p.locations)) asset(loc.backgroundAsset, `Location “${loc.name}”`);

  // Panels and layer trees
  for (const panel of Object.values(p.panels)) {
    const beat = p.beats[panel.beatId];
    const where = `Panel ${panel.id}`;
    const layerRefs = { instance: new Map<string, number>(), bubble: new Map<string, number>(), prop: new Map<string, number>() };
    let backgrounds = 0;
    const paintLayers = new Map<string, string | null>();
    walkLayers(panel.layers, (l, depth) => {
      unique('layer', [l.id]);
      if (depth > 8) err(`${where} nests groups too deeply.`);
      if (l.kind === 'background') backgrounds++;
      if (l.kind === 'character') layerRefs.instance.set(l.instanceId, (layerRefs.instance.get(l.instanceId) ?? 0) + 1);
      if (l.kind === 'lettering') layerRefs.bubble.set(l.bubbleId, (layerRefs.bubble.get(l.bubbleId) ?? 0) + 1);
      if (l.kind === 'prop') layerRefs.prop.set(l.propId, (layerRefs.prop.get(l.propId) ?? 0) + 1);
      if (l.kind === 'image' || (l.kind === 'background' && l.asset)) asset(l.asset, `${where} image layer “${l.name}”`);
      if (l.kind === 'paint') paintLayers.set(l.id, l.detachedFrom);
    });
    if (backgrounds > 1) err(`${where} has more than one background layer.`);
    const seenChars = new Set<string>();
    for (const ci of panel.characters) {
      unique('character instance', [ci.id]);
      if (!p.characters[ci.characterId]) err(`${where} places a missing character.`);
      if (seenChars.has(ci.characterId)) err(`${where} places a character twice.`);
      seenChars.add(ci.characterId);
      if (layerRefs.instance.get(ci.id) !== 1) err(`${where}: each placed character needs exactly one layer.`);
      if (ci.artOverride && p.variants[ci.artOverride]?.characterId !== ci.characterId) err(`${where} uses art from another character.`);
      for (const [lin, vid] of Object.entries(ci.pins))
        if (p.variants[vid]?.lineageId !== lin || p.variants[vid]?.characterId !== ci.characterId) err(`${where} pins an invalid variant.`);
      if (ci.detachedLayerId && paintLayers.get(ci.detachedLayerId) !== ci.id) err(`${where} has a broken independent copy.`);
    }
    for (const k of layerRefs.instance.keys()) if (!panel.characters.some((c) => c.id === k)) err(`${where} has a layer for a missing character placement.`);
    for (const [propId] of Object.entries(panel.props)) {
      if (!p.props[propId]) err(`${where} places a missing prop.`);
      if (layerRefs.prop.get(propId) !== 1) err(`${where}: each placed prop needs exactly one layer.`);
    }
    for (const k of layerRefs.prop.keys()) if (!panel.props[k]) err(`${where} has a layer for a missing prop placement.`);
    for (const [k, v] of Object.entries(panel.props)) if (v.holderOverride && !p.characters[v.holderOverride]) err(`${where} prop ${k} has an unknown holder.`);
    const linesWithBubble = new Set<string>();
    for (const bb of panel.bubbles) {
      unique('bubble', [bb.id]);
      if (layerRefs.bubble.get(bb.id) !== 1) err(`${where}: each balloon needs exactly one layer.`);
      if (bb.styleId && !p.styles[bb.styleId]) err(`${where} balloon uses a missing style.`);
      const l = p.lines[bb.lineId];
      if (!l) err(`Balloon ${bb.id} references a missing line.`);
      else {
        if (lineBeat.get(bb.lineId) !== panel.beatId) err(`Balloon ${bb.id} references a line from another beat.`);
        if (l.kind === 'direction') err(`Balloon ${bb.id} letters a stage direction.`);
        if (l.kind === 'dialogue' && (bb.kind === 'caption' || bb.kind === 'sfx')) err(`Balloon ${bb.id} kind does not match a dialogue line.`);
        if (l.kind !== 'dialogue' && bb.kind !== l.kind) err(`Balloon ${bb.id} kind does not match its line.`);
      }
      if (linesWithBubble.has(bb.lineId)) err(`Line ${bb.lineId} is lettered twice.`);
      linesWithBubble.add(bb.lineId);
    }
    for (const k of layerRefs.bubble.keys()) if (!panel.bubbles.some((b) => b.id === k)) err(`${where} has a layer for a missing balloon.`);
    if (!beat) continue;
  }

  for (const e of Object.values(p.continuity)) {
    const sc = p.scenes[e.sceneId];
    const panel = p.panels[e.panelId];
    if (!sc || !panel) err(`Continuity event ${e.id} is anchored to a missing scene or panel.`);
    else if (p.beats[panel.beatId]?.sceneId !== e.sceneId) err(`Continuity event ${e.id} is anchored outside its scene.`);
    if (e.fact.kind === 'outfit' && !p.characters[e.fact.characterId]) err(`Continuity event ${e.id} references a missing character.`);
    if (e.fact.kind === 'propHolder') {
      if (!p.props[e.fact.propId]) err(`Continuity event ${e.id} references a missing prop.`);
      if (e.value !== null && !p.characters[e.value]) err(`Continuity event ${e.id} names an unknown holder.`);
    }
  }
  for (const pl of Object.values(p.printLayouts)) {
    if (!p.chapters[pl.chapterId]) err(`Print layout “${pl.name}” references a missing chapter.`);
    for (const pg of pl.pages)
      for (const s of pg.slots) if (!p.panels[s.panelId]) err(`Print layout “${pl.name}” references a missing panel.`);
  }
  return errs;
}

export type ValidationResult = { ok: true; project: Project } | { ok: false; errors: string[] };

/** Upgrade older documents in memory. Never mutates the input. */
export function migrate(data: unknown): unknown {
  if (!data || typeof data !== 'object') return data;
  const v = (data as { schemaVersion?: number }).schemaVersion;
  if (v === 1 || v === 2) return upgradeToV4(migrateLegacy(data as never));
  if (v === 3) return upgradeToV4(data as Record<string, unknown>);
  return data;
}

export function validateProject(data: unknown): ValidationResult {
  const parsed = projectSchema.safeParse(migrate(data));
  if (!parsed.success)
    return { ok: false, errors: parsed.error.issues.slice(0, 10).map((i) => `${i.path.join('.') || 'project'}: ${i.message}`) };
  const project = parsed.data as Project;
  const errors = checkReferences(project);
  return errors.length ? { ok: false, errors } : { ok: true, project };
}
