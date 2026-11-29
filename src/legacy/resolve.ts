// FROZEN: v1/v2 resolver, kept only as the migration oracle. Do not edit.
import {
  bodyKey,
  completeKey,
  type AssetHash,
  type Character,
  type CharacterInstance,
  type ContinuityEvent,
  type ID,
  type Look,
  type LookField,
  type Panel,
  type Project,
} from './types';

export type LookSource = 'override' | 'continuity' | 'scene' | 'character';

export type CharacterArtwork =
  | { kind: 'modular'; head: AssetHash; body: AssetHash }
  | { kind: 'complete'; asset: AssetHash }
  | { kind: 'unavailable'; reason: string };

export interface ResolvedInstance {
  instance: CharacterInstance;
  character: Character;
  look: Look;
  sources: Record<LookField, LookSource>;
  artwork: CharacterArtwork;
}

export interface ResolvedPanel {
  panel: Panel;
  index: number;
  backgroundAsset: AssetHash | null;
  propAsset: AssetHash | null;
  characters: ResolvedInstance[];
  /** Character ID drawn holding the prop, null when unheld. */
  propHolder: ID | null;
  propHolderSource: 'override' | 'story';
  /** Whether the prop is actually drawn (visible and holder, if any, is on screen). */
  propDrawn: boolean;
  bubbles: { bubble: Panel['bubbles'][number]; text: string; speakerId: ID }[];
}

export function panelOrder(p: Project): Panel[] {
  return p.scene.beatIds.map((b) => p.panels[p.beats[b].panelId]);
}

export function panelIndex(p: Project, panelId: ID): number {
  return p.scene.beatIds.findIndex((b) => p.beats[b].panelId === panelId);
}

/** Events sorted by the reading position of their anchor panel. */
function eventsInOrder(p: Project): (ContinuityEvent & { index: number })[] {
  return Object.values(p.continuity)
    .map((e) => ({ ...e, index: panelIndex(p, e.panelId) }))
    .filter((e) => e.index >= 0)
    .sort((a, b) => a.index - b.index || a.id.localeCompare(b.id));
}

/** Most recent applicable outfit event at or before a panel index. */
export function outfitEventAt(p: Project, characterId: ID, index: number): ContinuityEvent | undefined {
  let found: ContinuityEvent | undefined;
  for (const e of eventsInOrder(p)) {
    if (e.index > index) break;
    if (e.fact.kind === 'outfit' && e.fact.characterId === characterId) found = e;
  }
  return found;
}

export function propEventAt(p: Project, index: number): ContinuityEvent | undefined {
  let found: ContinuityEvent | undefined;
  for (const e of eventsInOrder(p)) {
    if (e.index > index) break;
    if (e.fact.kind === 'propHolder') found = e;
  }
  return found;
}

/** Expected story outfit (ignores panel overrides). */
export function expectedOutfit(p: Project, characterId: ID, index: number): string {
  const e = outfitEventAt(p, characterId, index);
  if (e && e.value) return e.value;
  return p.scene.defaultLooks[characterId]?.outfit ?? p.characters[characterId].defaultLook.outfit;
}

export function expectedPropHolder(p: Project, index: number): ID | null {
  const e = propEventAt(p, index);
  return e ? e.value : p.scene.initialPropHolder;
}

export function resolveLook(
  p: Project,
  inst: CharacterInstance,
  index: number,
): { look: Look; sources: Record<LookField, LookSource> } {
  const c = p.characters[inst.characterId];
  const scene = p.scene.defaultLooks[c.id] ?? {};
  const fields: LookField[] = ['outfit', 'pose', 'expression'];
  const look = {} as Look;
  const sources = {} as Record<LookField, LookSource>;
  for (const f of fields) {
    // Inheritance is decided by presence of an override, never by value comparison.
    if (inst.overrides[f] !== undefined) {
      look[f] = inst.overrides[f]!;
      sources[f] = 'override';
      continue;
    }
    if (f === 'outfit') {
      const e = outfitEventAt(p, c.id, index);
      if (e && e.value) {
        look[f] = e.value;
        sources[f] = 'continuity';
        continue;
      }
    }
    if (scene[f] !== undefined) {
      look[f] = scene[f]!;
      sources[f] = 'scene';
    } else {
      look[f] = c.defaultLook[f];
      sources[f] = 'character';
    }
  }
  return { look, sources };
}

/** Find artwork for a look. Never substitutes another combination. */
export function artworkFor(c: Character, look: Look): CharacterArtwork {
  const complete = c.art.complete[completeKey(look)];
  if (complete) return { kind: 'complete', asset: complete };
  const head = c.art.heads[look.expression];
  const body = c.art.bodies[bodyKey(look.outfit, look.pose)];
  if (head && body) return { kind: 'modular', head, body };
  const missing: string[] = [];
  if (!body) missing.push(`no body for outfit “${look.outfit}” in pose “${look.pose}”`);
  if (!head) missing.push(`no head for expression “${look.expression}”`);
  return { kind: 'unavailable', reason: `${c.name}: ${missing.join(' and ')}` };
}

export function isLookAvailable(c: Character, look: Look): boolean {
  return artworkFor(c, look).kind !== 'unavailable';
}

export function resolvePanel(p: Project, panelId: ID): ResolvedPanel {
  const panel = p.panels[panelId];
  const index = panelIndex(p, panelId);
  const characters = panel.characters.map((inst) => {
    const character = p.characters[inst.characterId];
    const { look, sources } = resolveLook(p, inst, index);
    return { instance: inst, character, look, sources, artwork: artworkFor(character, look) };
  });
  const override = panel.prop.holderOverride;
  const propHolder = override !== undefined ? override : expectedPropHolder(p, index);
  const holderOnScreen = propHolder === null || panel.characters.some((c) => c.characterId === propHolder);
  const bubbles = panel.bubbles.map((bubble) => {
    const line = p.lines[bubble.lineId];
    return {
      bubble,
      text: line.text,
      speakerId: line.kind === 'dialogue' ? line.speakerId : '',
    };
  });
  return {
    panel,
    index,
    backgroundAsset: p.scene.backgroundAsset,
    propAsset: p.scene.propAsset,
    characters,
    propHolder,
    propHolderSource: override !== undefined ? 'override' : 'story',
    propDrawn: panel.prop.visible && !!p.scene.propAsset && holderOnScreen,
    bubbles,
  };
}

// ---------- Continuity ----------

export type ContinuityIssue =
  | {
      id: string;
      kind: 'outfit';
      panelId: ID;
      index: number;
      characterId: ID;
      explicit: string;
      expected: string;
    }
  | {
      id: string;
      kind: 'propHolder';
      panelId: ID;
      index: number;
      explicit: ID | null;
      expected: ID | null;
    };

export function evaluateContinuity(p: Project): ContinuityIssue[] {
  const issues: ContinuityIssue[] = [];
  panelOrder(p).forEach((panel, index) => {
    for (const inst of panel.characters) {
      const o = inst.overrides.outfit;
      if (o === undefined) continue;
      const expected = expectedOutfit(p, inst.characterId, index);
      if (o !== expected)
        issues.push({
          id: `outfit:${panel.id}:${inst.characterId}`,
          kind: 'outfit',
          panelId: panel.id,
          index,
          characterId: inst.characterId,
          explicit: o,
          expected,
        });
    }
    const h = panel.prop.holderOverride;
    // A hidden prop is never a contradiction.
    if (h !== undefined && panel.prop.visible) {
      const expected = expectedPropHolder(p, index);
      if (h !== expected)
        issues.push({ id: `prop:${panel.id}`, kind: 'propHolder', panelId: panel.id, index, explicit: h, expected });
    }
  });
  return issues;
}

/** Panels whose expected value for a fact changes between two documents. */
export function expectedStateDiff(before: Project, after: Project): ID[] {
  const changed: ID[] = [];
  panelOrder(after).forEach((panel, index) => {
    const bi = panelIndex(before, panel.id);
    if (bi < 0) return;
    let diff = expectedPropHolder(before, bi) !== expectedPropHolder(after, index);
    for (const cid of Object.keys(after.characters))
      if (expectedOutfit(before, cid, bi) !== expectedOutfit(after, cid, index)) diff = true;
    if (diff) changed.push(panel.id);
  });
  return changed;
}

export function lookLabel(l: Look): string {
  return `${l.outfit}, ${l.pose}, ${l.expression}`;
}
