import { produce } from 'immer';
import { BUILTIN_STYLES, DEFAULT_STYLE_FOR } from './defaults';
import {
  lookKey,
  LOOK_FIELDS,
  type AssetHash,
  type Bubble,
  type Character,
  type CharacterInstance,
  type ContinuityEvent,
  type ID,
  type LetterStyle,
  type Location,
  type Look,
  type LookField,
  type Panel,
  type Point,
  type Project,
  type Prop,
  type PropPlacement,
  type Scene,
  type ScriptLine,
  type VariantVersion,
} from './types';

// ---------- Navigation ----------

export interface PanelLocation {
  chapterId: ID;
  sceneId: ID;
  /** Index within its scene. */
  index: number;
  /** Index in whole-project reading order. */
  global: number;
}

export function readingOrder(p: Project): ID[] {
  const out: ID[] = [];
  for (const cid of p.chapterOrder)
    for (const sid of p.chapters[cid]?.sceneIds ?? []) for (const bid of p.scenes[sid]?.beatIds ?? []) out.push(p.beats[bid].panelId);
  return out;
}

export function scenePanels(p: Project, sceneId: ID): Panel[] {
  return (p.scenes[sceneId]?.beatIds ?? []).map((b) => p.panels[p.beats[b].panelId]);
}

export function chapterPanels(p: Project, chapterId: ID): Panel[] {
  return (p.chapters[chapterId]?.sceneIds ?? []).flatMap((s) => scenePanels(p, s));
}

export function locatePanel(p: Project, panelId: ID): PanelLocation | null {
  const panel = p.panels[panelId];
  if (!panel) return null;
  const beat = p.beats[panel.beatId];
  const scene = p.scenes[beat.sceneId];
  let global = 0;
  for (const cid of p.chapterOrder)
    for (const sid of p.chapters[cid].sceneIds) {
      const s = p.scenes[sid];
      if (sid === scene.id) return { chapterId: scene.chapterId, sceneId: scene.id, index: s.beatIds.indexOf(beat.id), global: global + s.beatIds.indexOf(beat.id) };
      global += s.beatIds.length;
    }
  return null;
}

export function sceneOfPanel(p: Project, panelId: ID): Scene {
  return p.scenes[p.beats[p.panels[panelId].beatId].sceneId];
}

// ---------- Continuity state ----------

function sceneEvents(p: Project, sceneId: ID): (ContinuityEvent & { index: number })[] {
  const scene = p.scenes[sceneId];
  if (!scene) return [];
  const pos = new Map(scene.beatIds.map((b, i) => [p.beats[b].panelId, i]));
  return Object.values(p.continuity)
    .filter((e) => e.sceneId === sceneId && pos.has(e.panelId))
    .map((e) => ({ ...e, index: pos.get(e.panelId)! }))
    .sort((a, b) => a.index - b.index || a.id.localeCompare(b.id));
}

export function outfitEventAt(p: Project, sceneId: ID, characterId: ID, index: number): ContinuityEvent | undefined {
  let found: ContinuityEvent | undefined;
  for (const e of sceneEvents(p, sceneId)) {
    if (e.index > index) break;
    if (e.fact.kind === 'outfit' && e.fact.characterId === characterId) found = e;
  }
  return found;
}

export function propEventAt(p: Project, sceneId: ID, propId: ID, index: number): ContinuityEvent | undefined {
  let found: ContinuityEvent | undefined;
  for (const e of sceneEvents(p, sceneId)) {
    if (e.index > index) break;
    if (e.fact.kind === 'propHolder' && e.fact.propId === propId) found = e;
  }
  return found;
}

export function expectedOutfit(p: Project, sceneId: ID, characterId: ID, index: number): string {
  const e = outfitEventAt(p, sceneId, characterId, index);
  if (e?.value) return e.value;
  return p.scenes[sceneId]?.defaultLooks[characterId]?.outfit ?? p.characters[characterId].defaultLook.outfit;
}

export function expectedPropHolder(p: Project, sceneId: ID, propId: ID, index: number): ID | null {
  const e = propEventAt(p, sceneId, propId, index);
  return e ? e.value : (p.scenes[sceneId]?.initialProps[propId] ?? null);
}

// ---------- Looks and variants ----------

export type LookSource = 'override' | 'continuity' | 'scene' | 'character';

export function resolveLook(p: Project, inst: CharacterInstance, panelId: ID): { look: Look; sources: Record<LookField, LookSource> } {
  const c = p.characters[inst.characterId];
  const loc = locatePanel(p, panelId);
  const sceneId = loc?.sceneId ?? '';
  const sceneDefault = p.scenes[sceneId]?.defaultLooks[c.id] ?? {};
  const look = {} as Look;
  const sources = {} as Record<LookField, LookSource>;
  for (const f of LOOK_FIELDS) {
    // Inheritance is decided by the presence of an override, never by comparing values.
    if (inst.overrides[f] !== undefined) {
      look[f] = inst.overrides[f]!;
      sources[f] = 'override';
      continue;
    }
    if (f === 'outfit' && loc) {
      const e = outfitEventAt(p, sceneId, c.id, loc.index);
      if (e?.value) {
        look[f] = e.value;
        sources[f] = 'continuity';
        continue;
      }
    }
    if (sceneDefault[f] !== undefined) {
      look[f] = sceneDefault[f]!;
      sources[f] = 'scene';
    } else {
      look[f] = c.defaultLook[f] ?? 'front';
      sources[f] = 'character';
    }
  }
  return { look, sources };
}

export interface Lineage {
  lineageId: ID;
  characterId: ID;
  head: VariantVersion;
  versions: VariantVersion[];
}

export function lineages(p: Project, characterId?: ID): Lineage[] {
  const map = new Map<ID, VariantVersion[]>();
  for (const v of Object.values(p.variants)) {
    if (characterId && v.characterId !== characterId) continue;
    const list = map.get(v.lineageId) ?? [];
    list.push(v);
    map.set(v.lineageId, list);
  }
  return [...map.entries()].map(([lineageId, versions]) => {
    versions.sort((a, b) => a.version - b.version);
    return { lineageId, characterId: versions[0].characterId, head: versions[versions.length - 1], versions };
  });
}

export function lineageHead(p: Project, lineageId: ID): VariantVersion | undefined {
  let head: VariantVersion | undefined;
  for (const v of Object.values(p.variants)) if (v.lineageId === lineageId && (!head || v.version > head.version)) head = v;
  return head;
}

/** Library lineage whose look matches exactly. Panel-only lineages are never matched by look. */
export function findLineage(p: Project, characterId: ID, look: Look): ID | null {
  const key = lookKey(look);
  let best: VariantVersion | null = null;
  for (const v of Object.values(p.variants)) {
    if (v.characterId !== characterId || v.panelOnly || lookKey(v.look) !== key) continue;
    if (!best || v.lineageId < best.lineageId) best = v;
  }
  return best?.lineageId ?? null;
}

export type CharacterArtwork =
  | { kind: 'modular'; head: AssetHash; body: AssetHash }
  | { kind: 'figure'; asset: AssetHash; feet: Point; hand?: Point; neck?: Point }
  | { kind: 'detached'; layerId: ID }
  | { kind: 'unavailable'; reason: string };

/** The most recently pinned version whose look matches `look`. Pins are authoritative over look matching. */
export function pinnedFor(p: Project, inst: CharacterInstance, look: Look): VariantVersion | null {
  const key = lookKey(look);
  const entries = Object.entries(inst.pins);
  for (let i = entries.length - 1; i >= 0; i--) {
    const v = p.variants[entries[i][1]];
    if (v && v.characterId === inst.characterId && !v.panelOnly && lookKey(v.look) === key) return v;
  }
  return null;
}

export interface ResolvedInstance {
  instance: CharacterInstance;
  character: Character;
  look: Look;
  sources: Record<LookField, LookSource>;
  variant: VariantVersion | null;
  variantSource: 'override' | 'pinned' | 'head' | null;
  artwork: CharacterArtwork;
}

export function lookLabel(l: Look): string {
  return [l.outfit, l.pose, l.expression, l.view !== 'front' ? l.view : null].filter(Boolean).join(', ');
}

export function resolveInstance(p: Project, inst: CharacterInstance, panelId: ID): ResolvedInstance {
  const character = p.characters[inst.characterId];
  const { look, sources } = resolveLook(p, inst, panelId);
  let variant: VariantVersion | null = null;
  let variantSource: ResolvedInstance['variantSource'] = null;
  if (inst.artOverride && p.variants[inst.artOverride]) {
    variant = p.variants[inst.artOverride];
    variantSource = 'override';
  } else {
    const pinned = pinnedFor(p, inst, look);
    if (pinned) {
      variant = pinned;
      variantSource = 'pinned';
    } else {
      const lin = findLineage(p, inst.characterId, look);
      if (lin) {
        variant = lineageHead(p, lin) ?? null;
        variantSource = 'head';
      }
    }
  }
  let artwork: CharacterArtwork;
  if (inst.detachedLayerId) artwork = { kind: 'detached', layerId: inst.detachedLayerId };
  else if (variant) artwork = variant.art.kind === 'modular' ? { ...variant.art } : { ...variant.art };
  else artwork = { kind: 'unavailable', reason: `${character.name} has no approved art for “${lookLabel(look)}”.` };
  return { instance: inst, character, look, sources, variant, variantSource, artwork };
}

export function isLookAvailable(p: Project, characterId: ID, look: Look): boolean {
  return findLineage(p, characterId, look) !== null;
}

/** Options for each look field given the other fields, from the character's library. */
export function lookOptions(p: Project, characterId: ID): Record<LookField, string[]> {
  const out: Record<LookField, Set<string>> = { outfit: new Set(), pose: new Set(), expression: new Set(), view: new Set() };
  for (const v of Object.values(p.variants))
    if (v.characterId === characterId && !v.panelOnly) for (const f of LOOK_FIELDS) out[f].add(v.look[f]);
  return { outfit: [...out.outfit], pose: [...out.pose], expression: [...out.expression], view: [...out.view] };
}

/** Pin each placement to the version it currently shows, so new versions never change existing placements. */
export function normalizePins(p: Project): Project {
  const todo: { panelId: ID; idx: number; lineage: ID; version: ID }[] = [];
  for (const panel of Object.values(p.panels))
    panel.characters.forEach((inst, idx) => {
      if (inst.artOverride || !p.characters[inst.characterId]) return;
      const r = resolveInstance(p, inst, panel.id);
      if (r.variantSource === 'head' && r.variant) todo.push({ panelId: panel.id, idx, lineage: r.variant.lineageId, version: r.variant.id });
    });
  if (!todo.length) return p;
  return produce(p, (d) => {
    for (const t of todo) d.panels[t.panelId].characters[t.idx].pins[t.lineage] = t.version;
  });
}

// ---------- Panels ----------

export interface ResolvedProp {
  propId: ID;
  prop: Prop;
  placement: PropPlacement;
  holder: ID | null;
  holderSource: 'override' | 'story';
  /** Visible, has art, and the holder (if any) is on screen. */
  drawn: boolean;
}

export interface ResolvedBubble {
  bubble: Bubble;
  line: ScriptLine;
  text: string;
  speakerId: ID | null;
  style: LetterStyle;
  /** Legacy (v1/v2) balloons keep their original auto-fit lettering sizes. */
  legacyFit: boolean;
}

export interface ResolvedPanel {
  panel: Panel;
  scene: Scene;
  location: Location | null;
  index: number;
  global: number;
  characters: ResolvedInstance[];
  props: ResolvedProp[];
  bubbles: ResolvedBubble[];
}

export function resolvePanel(p: Project, panelId: ID): ResolvedPanel {
  const panel = p.panels[panelId];
  const loc = locatePanel(p, panelId)!;
  const scene = p.scenes[loc.sceneId];
  const characters = panel.characters.map((inst) => resolveInstance(p, inst, panelId));
  const props = Object.entries(panel.props).map(([propId, placement]): ResolvedProp => {
    const prop = p.props[propId];
    const override = placement.holderOverride;
    const holder = override !== undefined ? override : expectedPropHolder(p, loc.sceneId, propId, loc.index);
    const onScreen = holder === null || panel.characters.some((c) => c.characterId === holder && !c.detachedLayerId);
    return { propId, prop, placement, holder, holderSource: override !== undefined ? 'override' : 'story', drawn: placement.visible && !!prop?.asset && onScreen };
  });
  const bubbles = panel.bubbles.map((bubble): ResolvedBubble => {
    const line = p.lines[bubble.lineId];
    const style = (bubble.styleId && p.styles[bubble.styleId]) || p.styles[DEFAULT_STYLE_FOR[bubble.kind]] || BUILTIN_STYLES[DEFAULT_STYLE_FOR[bubble.kind]];
    return { bubble, line, text: line.text, speakerId: line.kind === 'dialogue' ? line.speakerId : null, style, legacyFit: bubble.styleId === null && bubble.kind === 'speech' };
  });
  return {
    panel,
    scene,
    location: scene.locationId ? p.locations[scene.locationId] ?? null : null,
    index: loc.index,
    global: loc.global,
    characters,
    props,
    bubbles,
  };
}

// ---------- Continuity issues ----------

export type ContinuityIssue =
  | { id: string; kind: 'outfit'; sceneId: ID; panelId: ID; index: number; characterId: ID; explicit: string; expected: string }
  | { id: string; kind: 'propHolder'; sceneId: ID; panelId: ID; index: number; propId: ID; explicit: ID | null; expected: ID | null };

export function evaluateContinuity(p: Project, sceneId?: ID): ContinuityIssue[] {
  const issues: ContinuityIssue[] = [];
  const scenes = sceneId ? [sceneId] : Object.keys(p.scenes);
  for (const sid of scenes)
    scenePanels(p, sid).forEach((panel, index) => {
      for (const inst of panel.characters) {
        const o = inst.overrides.outfit;
        if (o === undefined || inst.detachedLayerId) continue;
        const expected = expectedOutfit(p, sid, inst.characterId, index);
        if (o !== expected)
          issues.push({ id: `outfit:${panel.id}:${inst.characterId}`, kind: 'outfit', sceneId: sid, panelId: panel.id, index, characterId: inst.characterId, explicit: o, expected });
      }
      for (const [propId, pl] of Object.entries(panel.props)) {
        const h = pl.holderOverride;
        // Hidden art is never a contradiction.
        if (h === undefined || !pl.visible) continue;
        const expected = expectedPropHolder(p, sid, propId, index);
        if (h !== expected) issues.push({ id: `prop:${panel.id}:${propId}`, kind: 'propHolder', sceneId: sid, panelId: panel.id, index, propId, explicit: h, expected });
      }
    });
  return issues;
}

/** Panels whose expected story state differs between two documents. */
export function expectedStateDiff(before: Project, after: Project): ID[] {
  const changed: ID[] = [];
  for (const sid of Object.keys(after.scenes))
    scenePanels(after, sid).forEach((panel, index) => {
      const bl = locatePanel(before, panel.id);
      if (!bl) return;
      let diff = false;
      for (const propId of Object.keys(after.props))
        if (expectedPropHolder(before, bl.sceneId, propId, bl.index) !== expectedPropHolder(after, sid, propId, index)) diff = true;
      for (const cid of Object.keys(after.characters))
        if (before.characters[cid] && expectedOutfit(before, bl.sceneId, cid, bl.index) !== expectedOutfit(after, sid, cid, index)) diff = true;
      if (diff) changed.push(panel.id);
    });
  return changed;
}

/** Stable fingerprint of a placement, used to detect stale AI targets. */
export function instanceFingerprint(inst: CharacterInstance): string {
  const s = JSON.stringify([inst.characterId, inst.overrides, inst.artOverride, inst.pins, inst.detachedLayerId, inst.crop]);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(16);
}
