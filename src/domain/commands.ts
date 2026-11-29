import { produce, type Draft } from 'immer';
import { validateProject } from './schema';
import {
  artworkFor,
  expectedStateDiff,
  panelIndex,
  panelOrder,
  resolveLook,
  resolvePanel,
} from './resolve';
import {
  bodyKey,
  completeKey,
  MAX_PANELS,
  SCENE_HEIGHT,
  type AssetHash,
  type AssetMeta,
  type Bubble,
  type CharacterInstance,
  type ContinuityFact,
  type Facing,
  type Framing,
  type ID,
  type Look,
  type LookField,
  type Panel,
  type Project,
  type ScriptLine,
} from './types';

let idCounter = 0;
export function newId(prefix: string): ID {
  idCounter += 1;
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(16).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36)}${rand}`;
}

export type NewLine = { kind: 'dialogue'; speakerId: ID; text: string } | { kind: 'direction'; text: string };

export type ArtSlot =
  | { kind: 'head'; expression: string }
  | { kind: 'body'; outfit: string; pose: string }
  | { kind: 'complete'; look: Look };

export type Command =
  | { type: 'setTitle'; title: string }
  | { type: 'editLineText'; lineId: ID; text: string }
  | { type: 'setLineSpeaker'; lineId: ID; speakerId: ID }
  | { type: 'setLineKind'; lineId: ID; kind: 'dialogue' | 'direction'; speakerId?: ID }
  | { type: 'addLine'; beatId: ID; line: NewLine; index?: number }
  | { type: 'removeLine'; lineId: ID }
  | { type: 'splitLine'; lineId: ID; at: number }
  | { type: 'importBeats'; beats: NewLine[][]; atIndex: number }
  | { type: 'insertBeat'; index: number }
  | { type: 'duplicatePanel'; panelId: ID }
  | { type: 'deletePanel'; panelId: ID }
  | { type: 'movePanel'; panelId: ID; toIndex: number }
  | { type: 'setPanel'; panelId: ID; patch: Partial<{ framing: Framing; height: number; gap: number }> }
  | {
      type: 'setInstance';
      panelId: ID;
      instanceId: ID;
      patch: Partial<{ x: number; y: number; scale: number; facing: Facing }>;
    }
  | { type: 'setLookOverride'; panelId: ID; instanceId: ID; field: LookField; value: string | undefined }
  | { type: 'addCharacterToPanel'; panelId: ID; characterId: ID }
  | { type: 'removeCharacterFromPanel'; panelId: ID; instanceId: ID }
  | {
      type: 'setProp';
      panelId: ID;
      patch?: Partial<{ visible: boolean; x: number; y: number; scale: number }>;
      /** 'inherit' removes the override. */
      holder?: ID | null | 'inherit';
    }
  | { type: 'setBubble'; panelId: ID; bubbleId: ID; patch: Partial<{ x: number; y: number; width: number }> }
  | { type: 'setSceneDefault'; characterId: ID; field: LookField; value: string; baseRevision: number }
  | { type: 'setScene'; patch: Partial<{ backgroundAsset: AssetHash | null; propAsset: AssetHash | null; initialPropHolder: ID | null; propName: string }> }
  | {
      type: 'addContinuityEvent';
      panelId: ID;
      fact: ContinuityFact;
      value: string | null;
      note: string;
      baseRevision?: number;
    }
  | { type: 'removeContinuityEvent'; eventId: ID }
  | { type: 'registerAsset'; meta: AssetMeta }
  | { type: 'setCharacterArt'; characterId: ID; slot: ArtSlot; asset: AssetHash }
  | { type: 'setCharacterInfo'; characterId: ID; name?: string; notes?: string }
  | { type: 'batch'; label: string; commands: Command[] };

export type CommandResult = { ok: true; project: Project; label: string } | { ok: false; error: string };

class CommandError extends Error {}
const fail = (msg: string): never => {
  throw new CommandError(msg);
};

function panelOf(d: Draft<Project>, panelId: ID): Draft<Panel> {
  return d.panels[panelId] ?? fail('That panel no longer exists.');
}
function instanceOf(panel: Draft<Panel>, instanceId: ID): Draft<CharacterInstance> {
  return panel.characters.find((c) => c.id === instanceId) ?? fail('That character is not in this panel.');
}
function beatOfLine(d: Draft<Project>, lineId: ID) {
  const beat = Object.values(d.beats).find((b) => b.lineIds.includes(lineId));
  return beat ?? fail('That script line no longer exists.');
}

/** Default bubble placement for the n-th dialogue line in a panel. */
function defaultBubble(d: Draft<Project>, panel: Draft<Panel>, lineId: ID, speakerId: ID, n: number): Bubble {
  const inst = panel.characters.find((c) => c.characterId === speakerId);
  const left = inst ? inst.x < 400 : n % 2 === 0;
  void d;
  return { id: newId('bub'), lineId, x: left ? 24 : 416, y: 24 + n * 120, width: 360 };
}

function defaultInstances(d: Draft<Project>): CharacterInstance[] {
  const ids = Object.keys(d.characters);
  return ids.map((characterId, i) => ({
    id: newId('ci'),
    characterId,
    x: ids.length === 1 ? 400 : i === 0 ? 250 : 550,
    y: SCENE_HEIGHT - 30,
    scale: 1,
    facing: (i === 0 ? 'right' : 'left') as Facing,
    overrides: {},
  }));
}

function createBeat(d: Draft<Project>, index: number, lines: NewLine[]): ID {
  if (d.scene.beatIds.length >= MAX_PANELS) fail(`A scene can hold at most ${MAX_PANELS} panels.`);
  const beatId = newId('beat');
  const panelId = newId('panel');
  const panel: Panel = {
    id: panelId,
    beatId,
    framing: 'wide',
    height: 600,
    gap: 40,
    characters: defaultInstances(d),
    prop: { visible: true, x: 400, y: 520, scale: 1 },
    elements: [],
    bubbles: [],
  };
  d.panels[panelId] = panel;
  const lineIds: ID[] = [];
  let n = 0;
  for (const nl of lines) {
    const lid = newId('line');
    d.lines[lid] = { id: lid, ...nl } as ScriptLine;
    lineIds.push(lid);
    if (nl.kind === 'dialogue') {
      d.panels[panelId].bubbles.push(defaultBubble(d, d.panels[panelId], lid, nl.speakerId, n));
      n++;
    }
  }
  d.beats[beatId] = { id: beatId, lineIds, panelId };
  d.scene.beatIds.splice(Math.max(0, Math.min(index, d.scene.beatIds.length)), 0, beatId);
  return panelId;
}

function apply(d: Draft<Project>, cmd: Command): string {
  switch (cmd.type) {
    case 'batch':
      for (const c of cmd.commands) apply(d, c);
      return cmd.label;
    case 'setTitle':
      d.title = cmd.title.trim() || 'Untitled comic';
      return 'Rename project';
    case 'editLineText': {
      const l = d.lines[cmd.lineId] ?? fail('That script line no longer exists.');
      l.text = cmd.text;
      return 'Edit text';
    }
    case 'setLineSpeaker': {
      const l = d.lines[cmd.lineId] ?? fail('That script line no longer exists.');
      if (l.kind !== 'dialogue') fail('Only dialogue lines have a speaker.');
      if (!d.characters[cmd.speakerId]) fail('That speaker is not a character in this scene.');
      (l as Draft<Extract<ScriptLine, { kind: 'dialogue' }>>).speakerId = cmd.speakerId;
      return 'Change speaker';
    }
    case 'setLineKind': {
      const l = d.lines[cmd.lineId] ?? fail('That script line no longer exists.');
      const beat = beatOfLine(d, cmd.lineId);
      const panel = d.panels[beat.panelId];
      if (cmd.kind === l.kind) return 'Change line type';
      if (cmd.kind === 'direction') {
        d.lines[cmd.lineId] = { id: l.id, kind: 'direction', text: l.text };
        panel.bubbles = panel.bubbles.filter((b) => b.lineId !== cmd.lineId);
      } else {
        const speakerId = cmd.speakerId ?? Object.keys(d.characters)[0] ?? fail('Add a character first.');
        d.lines[cmd.lineId] = { id: l.id, kind: 'dialogue', speakerId, text: l.text };
        panel.bubbles.push(defaultBubble(d, panel, l.id, speakerId, panel.bubbles.length));
      }
      return 'Change line type';
    }
    case 'addLine': {
      const beat = d.beats[cmd.beatId] ?? fail('That beat no longer exists.');
      const lid = newId('line');
      d.lines[lid] = { id: lid, ...cmd.line } as ScriptLine;
      const idx = cmd.index ?? beat.lineIds.length;
      beat.lineIds.splice(idx, 0, lid);
      if (cmd.line.kind === 'dialogue') {
        const panel = d.panels[beat.panelId];
        panel.bubbles.push(defaultBubble(d, panel, lid, cmd.line.speakerId, panel.bubbles.length));
      }
      return cmd.line.kind === 'dialogue' ? 'Add dialogue' : 'Add stage direction';
    }
    case 'removeLine': {
      const beat = beatOfLine(d, cmd.lineId);
      beat.lineIds = beat.lineIds.filter((l) => l !== cmd.lineId);
      delete d.lines[cmd.lineId];
      const panel = d.panels[beat.panelId];
      panel.bubbles = panel.bubbles.filter((b) => b.lineId !== cmd.lineId);
      return 'Remove line';
    }
    case 'splitLine': {
      const l = d.lines[cmd.lineId] ?? fail('That script line no longer exists.');
      if (l.kind !== 'dialogue') fail('Only dialogue can be split.');
      const first = l.text.slice(0, cmd.at).trim();
      const second = l.text.slice(cmd.at).trim();
      if (!first || !second) fail('Both parts of a split need text.');
      const beat = beatOfLine(d, cmd.lineId);
      const panel = d.panels[beat.panelId];
      l.text = first;
      const lid = newId('line');
      d.lines[lid] = { id: lid, kind: 'dialogue', speakerId: (l as { speakerId: ID }).speakerId, text: second };
      beat.lineIds.splice(beat.lineIds.indexOf(cmd.lineId) + 1, 0, lid);
      const orig = panel.bubbles.find((b) => b.lineId === cmd.lineId);
      const nb: Bubble = orig
        ? { id: newId('bub'), lineId: lid, x: orig.x, y: orig.y + 110, width: orig.width }
        : defaultBubble(d, panel, lid, (l as { speakerId: ID }).speakerId, panel.bubbles.length);
      panel.bubbles.splice(orig ? panel.bubbles.indexOf(orig) + 1 : panel.bubbles.length, 0, nb);
      return 'Split dialogue';
    }
    case 'importBeats': {
      if (d.scene.beatIds.length + cmd.beats.length > MAX_PANELS)
        fail(`This import would make ${d.scene.beatIds.length + cmd.beats.length} panels; a scene can hold at most ${MAX_PANELS}.`);
      cmd.beats.forEach((lines, i) => createBeat(d, cmd.atIndex + i, lines));
      return `Import ${cmd.beats.length} beat${cmd.beats.length === 1 ? '' : 's'}`;
    }
    case 'insertBeat':
      createBeat(d, cmd.index, []);
      return 'Insert panel';
    case 'duplicatePanel': {
      const src = panelOf(d, cmd.panelId);
      const beat = d.beats[src.beatId];
      if (d.scene.beatIds.length >= MAX_PANELS) fail(`A scene can hold at most ${MAX_PANELS} panels.`);
      const beatId = newId('beat');
      const panelId = newId('panel');
      const lineMap = new Map<ID, ID>();
      const lineIds = beat.lineIds.map((lid) => {
        const nid = newId('line');
        lineMap.set(lid, nid);
        d.lines[nid] = { ...JSON.parse(JSON.stringify(d.lines[lid])), id: nid };
        return nid;
      });
      const copy: Panel = JSON.parse(JSON.stringify(src));
      copy.id = panelId;
      copy.beatId = beatId;
      copy.characters = copy.characters.map((c) => ({ ...c, id: newId('ci') }));
      copy.elements = copy.elements.map((e) => ({ ...e, id: newId('el') }));
      copy.bubbles = copy.bubbles.map((b) => ({ ...b, id: newId('bub'), lineId: lineMap.get(b.lineId)! }));
      d.panels[panelId] = copy;
      d.beats[beatId] = { id: beatId, lineIds, panelId };
      d.scene.beatIds.splice(d.scene.beatIds.indexOf(src.beatId) + 1, 0, beatId);
      return 'Duplicate panel';
    }
    case 'deletePanel': {
      const panel = panelOf(d, cmd.panelId);
      const beat = d.beats[panel.beatId];
      for (const lid of beat.lineIds) delete d.lines[lid];
      for (const e of Object.values(d.continuity)) if (e.panelId === panel.id) delete d.continuity[e.id];
      d.scene.beatIds = d.scene.beatIds.filter((b) => b !== beat.id);
      delete d.beats[beat.id];
      delete d.panels[panel.id];
      return 'Delete panel';
    }
    case 'movePanel': {
      const panel = panelOf(d, cmd.panelId);
      const from = d.scene.beatIds.indexOf(panel.beatId);
      const to = Math.max(0, Math.min(cmd.toIndex, d.scene.beatIds.length - 1));
      if (from === to) fail('The panel is already there.');
      d.scene.beatIds.splice(from, 1);
      d.scene.beatIds.splice(to, 0, panel.beatId);
      return 'Move panel';
    }
    case 'setPanel': {
      const panel = panelOf(d, cmd.panelId);
      Object.assign(panel, cmd.patch);
      return cmd.patch.framing ? 'Change framing' : 'Change panel size';
    }
    case 'setInstance': {
      const inst = instanceOf(panelOf(d, cmd.panelId), cmd.instanceId);
      Object.assign(inst, cmd.patch);
      return cmd.patch.facing ? 'Change facing' : cmd.patch.scale !== undefined ? 'Change scale' : 'Move character';
    }
    case 'setLookOverride': {
      const panel = panelOf(d, cmd.panelId);
      const inst = instanceOf(panel, cmd.instanceId);
      const c = d.characters[inst.characterId];
      if (cmd.value === undefined) {
        delete inst.overrides[cmd.field];
        return `Use scene ${cmd.field}`;
      }
      inst.overrides[cmd.field] = cmd.value;
      const { look } = resolveLook(d as Project, inst as CharacterInstance, panelIndex(d as Project, panel.id));
      const art = artworkFor(c as never, look);
      if (art.kind === 'unavailable') fail(`That combination has no artwork (${art.reason}).`);
      return `Change ${cmd.field}`;
    }
    case 'addCharacterToPanel': {
      const panel = panelOf(d, cmd.panelId);
      if (!d.characters[cmd.characterId]) fail('Unknown character.');
      if (panel.characters.some((c) => c.characterId === cmd.characterId)) fail('That character is already in the panel.');
      const x = panel.characters.length && panel.characters[0].x < 400 ? 550 : 250;
      panel.characters.push({
        id: newId('ci'),
        characterId: cmd.characterId,
        x,
        y: SCENE_HEIGHT - 30,
        scale: 1,
        facing: x < 400 ? 'right' : 'left',
        overrides: {},
      });
      return 'Add character to panel';
    }
    case 'removeCharacterFromPanel': {
      const panel = panelOf(d, cmd.panelId);
      panel.characters = panel.characters.filter((c) => c.id !== cmd.instanceId);
      return 'Remove character from panel';
    }
    case 'setProp': {
      const panel = panelOf(d, cmd.panelId);
      if (cmd.patch) Object.assign(panel.prop, cmd.patch);
      if (cmd.holder === 'inherit') delete panel.prop.holderOverride;
      else if (cmd.holder !== undefined) panel.prop.holderOverride = cmd.holder;
      return cmd.holder !== undefined ? 'Change prop holder' : cmd.patch?.visible !== undefined ? 'Toggle prop' : 'Move prop';
    }
    case 'setBubble': {
      const panel = panelOf(d, cmd.panelId);
      const b = panel.bubbles.find((x) => x.id === cmd.bubbleId) ?? fail('That bubble no longer exists.');
      Object.assign(b, cmd.patch);
      return cmd.patch.width !== undefined ? 'Resize bubble' : 'Move bubble';
    }
    case 'setSceneDefault': {
      if (cmd.baseRevision !== d.revision) fail('STALE');
      const c = d.characters[cmd.characterId] ?? fail('Unknown character.');
      d.scene.defaultLooks[c.id] = { ...d.scene.defaultLooks[c.id], [cmd.field]: cmd.value };
      const problems = unavailablePanels(d as Project, c.id);
      if (problems.length)
        fail(`Missing artwork in panel ${problems.map((x) => x.index + 1).join(', ')}: ${problems[0].reason}`);
      return `Change scene ${cmd.field} for ${c.name}`;
    }
    case 'setScene':
      Object.assign(d.scene, cmd.patch);
      return 'Change scene';
    case 'addContinuityEvent': {
      if (cmd.baseRevision !== undefined && cmd.baseRevision !== d.revision) fail('STALE');
      panelOf(d, cmd.panelId);
      for (const e of Object.values(d.continuity))
        if (e.panelId === cmd.panelId && sameFact(e.fact, cmd.fact)) delete d.continuity[e.id];
      const id = newId('evt');
      d.continuity[id] = { id, panelId: cmd.panelId, fact: cmd.fact, value: cmd.value, note: cmd.note };
      return 'Mark change as intentional';
    }
    case 'removeContinuityEvent':
      if (!d.continuity[cmd.eventId]) fail('That continuity event no longer exists.');
      delete d.continuity[cmd.eventId];
      return 'Remove continuity event';
    case 'registerAsset':
      if (!d.assets[cmd.meta.hash]) d.assets[cmd.meta.hash] = cmd.meta;
      return 'Add artwork';
    case 'setCharacterArt': {
      const c = d.characters[cmd.characterId] ?? fail('Unknown character.');
      if (!d.assets[cmd.asset]) fail('Register the image before assigning it.');
      const addVariant = (list: string[], v: string) => {
        if (!list.includes(v)) list.push(v);
      };
      if (cmd.slot.kind === 'head') {
        c.art.heads[cmd.slot.expression] = cmd.asset;
        addVariant(c.variants.expressions, cmd.slot.expression);
      } else if (cmd.slot.kind === 'body') {
        c.art.bodies[bodyKey(cmd.slot.outfit, cmd.slot.pose)] = cmd.asset;
        addVariant(c.variants.outfits, cmd.slot.outfit);
        addVariant(c.variants.poses, cmd.slot.pose);
      } else {
        c.art.complete[completeKey(cmd.slot.look)] = cmd.asset;
        addVariant(c.variants.outfits, cmd.slot.look.outfit);
        addVariant(c.variants.poses, cmd.slot.look.pose);
        addVariant(c.variants.expressions, cmd.slot.look.expression);
      }
      return `Assign artwork to ${c.name}`;
    }
    case 'setCharacterInfo': {
      const c = d.characters[cmd.characterId] ?? fail('Unknown character.');
      if (cmd.name !== undefined) c.name = cmd.name.trim().slice(0, 60) || c.name;
      if (cmd.notes !== undefined) c.notes = cmd.notes;
      return 'Edit character';
    }
  }
}

function sameFact(a: ContinuityFact, b: ContinuityFact) {
  return a.kind === b.kind && (a.kind !== 'outfit' || a.characterId === (b as typeof a).characterId);
}

export function unavailablePanels(p: Project, characterId?: ID) {
  const out: { panelId: ID; index: number; reason: string }[] = [];
  panelOrder(p).forEach((panel) => {
    const r = resolvePanel(p, panel.id);
    for (const c of r.characters)
      if ((!characterId || c.character.id === characterId) && c.artwork.kind === 'unavailable')
        out.push({ panelId: panel.id, index: r.index, reason: c.artwork.reason });
  });
  return out;
}

/** Execute one command, validating the result. Advances the revision by exactly 1 on success. */
export function executeCommand(project: Project, cmd: Command): CommandResult {
  let label = '';
  let next: Project;
  try {
    next = produce(project, (d) => {
      label = apply(d, cmd);
      d.revision = project.revision + 1;
    });
  } catch (e) {
    if (e instanceof CommandError)
      return {
        ok: false,
        error: e.message === 'STALE' ? 'The document changed since this preview was made. Refresh the preview.' : e.message,
      };
    throw e;
  }
  const v = validateProject(next);
  if (!v.ok) return { ok: false, error: v.errors[0] };
  return { ok: true, project: next, label };
}

// ---------- Previews ----------

export interface ChangePreview {
  baseRevision: number;
  command: Extract<Command, { type: 'setSceneDefault' }>;
  changed: ID[];
  preserved: { panelId: ID; reason: string }[];
  unavailable: { panelId: ID; index: number; reason: string }[];
  /** Resulting document when the change is valid. */
  result?: Project;
}

export function previewSceneChange(
  p: Project,
  change: { characterId: ID; field: LookField; value: string },
): ChangePreview {
  const command = { type: 'setSceneDefault' as const, ...change, baseRevision: p.revision };
  const draft = produce(p, (d) => {
    d.scene.defaultLooks[change.characterId] = { ...d.scene.defaultLooks[change.characterId], [change.field]: change.value };
  });
  const changed: ID[] = [];
  const preserved: { panelId: ID; reason: string }[] = [];
  panelOrder(p).forEach((panel, index) => {
    const inst = panel.characters.find((c) => c.characterId === change.characterId);
    if (!inst) return;
    const before = resolveLook(p, inst, index);
    const after = resolveLook(draft, inst, index);
    if (before.look[change.field] !== after.look[change.field]) changed.push(panel.id);
    else if (before.sources[change.field] === 'override') preserved.push({ panelId: panel.id, reason: 'Panel override' });
    else if (before.sources[change.field] === 'continuity')
      preserved.push({ panelId: panel.id, reason: 'Later intentional outfit change' });
    else preserved.push({ panelId: panel.id, reason: 'Already uses this value' });
  });
  const unavailable = unavailablePanels(draft, change.characterId);
  const res = unavailable.length ? undefined : executeCommand(p, command);
  return {
    baseRevision: p.revision,
    command,
    changed,
    preserved,
    unavailable,
    result: res && res.ok ? res.project : undefined,
  };
}

export interface DeletePreview {
  panelId: ID;
  lines: ScriptLine[];
  events: Project['continuity'][string][];
  downstream: ID[];
}

export function previewDeletePanel(p: Project, panelId: ID): DeletePreview {
  const panel = p.panels[panelId];
  const beat = p.beats[panel.beatId];
  const res = executeCommand(p, { type: 'deletePanel', panelId });
  return {
    panelId,
    lines: beat.lineIds.map((l) => p.lines[l]),
    events: Object.values(p.continuity).filter((e) => e.panelId === panelId),
    downstream: res.ok ? expectedStateDiff(p, res.project) : [],
  };
}

export interface ContinuityPreview {
  baseRevision: number;
  command: Extract<Command, { type: 'addContinuityEvent' }>;
  affected: ID[];
  result?: Project;
}

export function previewContinuityEvent(
  p: Project,
  panelId: ID,
  fact: ContinuityFact,
  value: string | null,
  note = '',
): ContinuityPreview {
  const command = { type: 'addContinuityEvent' as const, panelId, fact, value, note, baseRevision: p.revision };
  const res = executeCommand(p, command);
  return {
    baseRevision: p.revision,
    command,
    affected: res.ok ? expectedStateDiff(p, res.project) : [],
    result: res.ok ? res.project : undefined,
  };
}
