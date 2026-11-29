import { z } from 'zod';
import {
  GAP_MAX,
  GAP_MIN,
  MAX_CHARACTERS,
  MAX_PANELS,
  PANEL_HEIGHT_MAX,
  PANEL_HEIGHT_MIN,
  POSITION_MAX,
  POSITION_MIN,
  SCALE_MAX,
  SCALE_MIN,
  SCHEMA_VERSION,
  type Project,
} from './types';

const id = z.string().min(1).max(100);
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const name = z.string().min(1).max(60);
const coord = z.number().finite().min(POSITION_MIN).max(POSITION_MAX);
const point = z.object({ x: z.number().finite(), y: z.number().finite() });
const look = z.object({ outfit: name, pose: name, expression: name });

const assetMeta = z.object({
  hash,
  role: z.enum(['background', 'prop', 'head', 'body', 'complete', 'element']),
  mime: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']),
  width: z.number().int().min(1).max(4096),
  height: z.number().int().min(1).max(4096),
  name: z.string().max(200),
  provenance: z.string().max(500),
  facing: z.enum(['left', 'right']).optional(),
  anchors: z.object({ feet: point.optional(), neck: point.optional(), hand: point.optional() }),
});

const character = z.object({
  id,
  name,
  notes: z.string().max(2000),
  defaultLook: look,
  variants: z.object({
    outfits: z.array(name).min(1),
    poses: z.array(name).min(1),
    expressions: z.array(name).min(1),
  }),
  art: z.object({
    heads: z.record(z.string(), hash),
    bodies: z.record(z.string(), hash),
    complete: z.record(z.string(), hash),
  }),
});

const scriptLine = z.discriminatedUnion('kind', [
  z.object({ id, kind: z.literal('dialogue'), speakerId: id, text: z.string().max(2000) }),
  z.object({ id, kind: z.literal('direction'), text: z.string().max(2000) }),
]);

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
        overrides: look.partial(),
      }),
    )
    .max(MAX_CHARACTERS),
  prop: z.object({
    visible: z.boolean(),
    holderOverride: id.nullable().optional(),
    x: coord,
    y: coord,
    scale: z.number().min(SCALE_MIN).max(SCALE_MAX),
  }),
  elements: z
    .array(
      z.object({
        id,
        asset: hash,
        name: z.string().max(120),
        x: coord,
        y: coord,
        scale: z.number().min(0.02).max(10),
        rotation: z.number().min(-360).max(360),
        flipX: z.boolean(),
        opacity: z.number().min(0).max(1),
        hidden: z.boolean(),
        locked: z.boolean(),
        front: z.boolean(),
      }),
    )
    .max(64),
  bubbles: z.array(
    z.object({ id, lineId: id, x: z.number().finite(), y: z.number().finite(), width: z.number().min(80).max(800) }),
  ),
});

const continuityEvent = z.object({
  id,
  panelId: id,
  fact: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('outfit'), characterId: id }),
    z.object({ kind: z.literal('propHolder') }),
  ]),
  value: z.string().nullable(),
  note: z.string().max(1000),
});

export const projectSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id,
  title: z.string().min(1).max(120),
  revision: z.number().int().min(0),
  scene: z.object({
    backgroundAsset: hash.nullable(),
    propAsset: hash.nullable(),
    propName: z.string().min(1).max(60),
    beatIds: z.array(id).max(MAX_PANELS),
    defaultLooks: z.record(z.string(), look.partial()),
    initialPropHolder: id.nullable(),
  }),
  characters: z.record(z.string(), character),
  beats: z.record(z.string(), z.object({ id, lineIds: z.array(id), panelId: id })),
  lines: z.record(z.string(), scriptLine),
  panels: z.record(z.string(), panel),
  continuity: z.record(z.string(), continuityEvent),
  assets: z.record(z.string(), assetMeta),
});

/** Referential and capacity checks the schema cannot express. Returns a list of problems. */
export function checkReferences(p: Project): string[] {
  const errs: string[] = [];
  const chars = Object.keys(p.characters);
  if (chars.length > MAX_CHARACTERS) errs.push(`A scene supports at most ${MAX_CHARACTERS} characters.`);
  if (p.scene.beatIds.length > MAX_PANELS) errs.push(`A scene supports at most ${MAX_PANELS} panels.`);
  if (new Set(p.scene.beatIds).size !== p.scene.beatIds.length) errs.push('Beat order contains duplicates.');

  const allIds = new Set<string>();
  const unique = (kind: string, ids: string[]) => {
    for (const i of ids) {
      if (allIds.has(i)) errs.push(`ID ${i} (${kind}) is not unique.`);
      allIds.add(i);
    }
  };
  unique('character', chars);
  unique('beat', Object.keys(p.beats));
  unique('line', Object.keys(p.lines));
  unique('panel', Object.keys(p.panels));
  unique('continuity event', Object.keys(p.continuity));

  const asset = (h: string | null | undefined, where: string) => {
    if (h && !p.assets[h]) errs.push(`${where} references missing asset ${h.slice(0, 10)}…`);
  };
  asset(p.scene.backgroundAsset, 'Scene background');
  asset(p.scene.propAsset, 'Scene prop');
  for (const [k, a] of Object.entries(p.assets)) if (k !== a.hash) errs.push(`Asset key ${k} does not match its hash.`);

  for (const [k, c] of Object.entries(p.characters)) {
    if (k !== c.id) errs.push(`Character key ${k} does not match its ID.`);
    for (const h of [...Object.values(c.art.heads), ...Object.values(c.art.bodies), ...Object.values(c.art.complete)])
      asset(h, `Character ${c.name}`);
  }
  for (const cid of Object.keys(p.scene.defaultLooks))
    if (!p.characters[cid]) errs.push(`Scene default look references missing character ${cid}.`);
  if (p.scene.initialPropHolder && !p.characters[p.scene.initialPropHolder])
    errs.push('Initial prop holder is not a character in the scene.');

  const linesUsed = new Map<string, string>();
  const panelsUsed = new Set<string>();
  for (const bid of p.scene.beatIds) {
    const b = p.beats[bid];
    if (!b) {
      errs.push(`Beat order references missing beat ${bid}.`);
      continue;
    }
    if (b.id !== bid) errs.push(`Beat key ${bid} does not match its ID.`);
    for (const lid of b.lineIds) {
      const l = p.lines[lid];
      if (!l) errs.push(`Beat ${bid} references missing line ${lid}.`);
      else if (l.kind === 'dialogue' && !p.characters[l.speakerId]) errs.push(`Line ${lid} has an unknown speaker.`);
      if (linesUsed.has(lid)) errs.push(`Line ${lid} belongs to more than one beat.`);
      linesUsed.set(lid, bid);
    }
    const panel = p.panels[b.panelId];
    if (!panel) errs.push(`Beat ${bid} references missing panel ${b.panelId}.`);
    else {
      if (panel.beatId !== bid) errs.push(`Panel ${panel.id} does not point back to beat ${bid}.`);
      panelsUsed.add(panel.id);
      const seen = new Set<string>();
      for (const ci of panel.characters) {
        if (!p.characters[ci.characterId]) errs.push(`Panel ${panel.id} places a missing character.`);
        if (seen.has(ci.characterId)) errs.push(`Panel ${panel.id} places a character twice.`);
        seen.add(ci.characterId);
        unique('character instance', [ci.id]);
      }
      if (panel.prop.holderOverride && !p.characters[panel.prop.holderOverride])
        errs.push(`Panel ${panel.id} prop holder is not a character.`);
      for (const el of panel.elements) {
        unique('element', [el.id]);
        asset(el.asset, `Element “${el.name}”`);
      }
      for (const bb of panel.bubbles) {
        unique('bubble', [bb.id]);
        const l = p.lines[bb.lineId];
        if (!l || l.kind !== 'dialogue') errs.push(`Bubble ${bb.id} must reference a dialogue line.`);
        else if (linesUsed.get(bb.lineId) !== bid) errs.push(`Bubble ${bb.id} references a line from another beat.`);
      }
    }
  }
  if (Object.keys(p.beats).length !== p.scene.beatIds.length) errs.push('Some beats are not in the scene order.');
  if (Object.keys(p.panels).length !== panelsUsed.size) errs.push('Some panels are not attached to a beat.');
  if (Object.keys(p.lines).length !== linesUsed.size) errs.push('Some script lines are not attached to a beat.');

  for (const e of Object.values(p.continuity)) {
    if (!p.panels[e.panelId]) errs.push(`Continuity event ${e.id} is anchored to a missing panel.`);
    if (e.fact.kind === 'outfit' && !p.characters[e.fact.characterId])
      errs.push(`Continuity event ${e.id} references a missing character.`);
    if (e.fact.kind === 'propHolder' && e.value !== null && !p.characters[e.value])
      errs.push(`Continuity event ${e.id} names an unknown prop holder.`);
  }
  return errs;
}

export type ValidationResult = { ok: true; project: Project } | { ok: false; errors: string[] };

/** Upgrade older documents in memory. Never mutates the input. */
export function migrate(data: unknown): unknown {
  if (!data || typeof data !== 'object') return data;
  const d = data as { schemaVersion?: number; panels?: Record<string, Record<string, unknown>> };
  if (d.schemaVersion === 1) {
    const panels = Object.fromEntries(Object.entries(d.panels ?? {}).map(([k, p]) => [k, { elements: [], ...p }]));
    return { ...d, schemaVersion: 2, panels };
  }
  return data;
}

export function validateProject(data: unknown): ValidationResult {
  const parsed = projectSchema.safeParse(migrate(data));
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.slice(0, 10).map((i) => `${i.path.join('.') || 'project'}: ${i.message}`),
    };
  }
  const project = parsed.data as Project;
  const errors = checkReferences(project);
  return errors.length ? { ok: false, errors } : { ok: true, project };
}
