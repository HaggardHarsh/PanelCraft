import { produce, type Draft as ImmerDraft } from 'immer';
import { DEFAULT_STYLE_FOR } from './defaults';
import { artInsertIndex, clone, cloneLayers, containsLayer, findLayer, findLayerWhere } from './layers';
import { validateProject } from './schema';
import {
  expectedStateDiff,
  instanceFingerprint,
  lineageHead,
  locatePanel,
  normalizePins,
  resolveInstance,
  resolveLook,
  scenePanels,
} from './resolve';
import {
  layerBase,
  LOOK_FIELDS,
  MAX_PANELS,
  MAX_PANELS_PER_SCENE,
  MAX_INSTANCES_PER_PANEL,
  PANEL_HEIGHT_MAX,
  PANEL_HEIGHT_MIN,
  PANEL_WIDTH,
  SCENE_HEIGHT,
  type AssetMeta,
  type Bubble,
  type BubbleKind,
  type Character,
  type CharacterInstance,
  type ContinuityFact,
  type Draft,
  type Facing,
  type Framing,
  type ID,
  type Layer,
  type LayerSnapshot,
  type LetterStyle,
  type Look,
  type LookField,
  type Panel,
  type PrintLayout,
  type PageStroke,
  type Project,
  type Rect,
  type ScriptLine,
  type Tiles,
  type VariantArt,
  type VariantVersion,
} from './types';

let idCounter = 0;
export function newId(prefix: string): ID {
  idCounter += 1;
  const rand = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(16).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36)}${rand}`;
}

export type NewLine = { kind: 'dialogue'; speakerId: ID; text: string } | { kind: 'direction' | 'caption' | 'sfx'; text: string };

export type LayerPatch = Partial<{
  name: string;
  visible: boolean;
  locked: boolean;
  alphaLock: boolean;
  opacity: number;
  blend: Layer['blend'];
  clip: boolean;
  mask: Layer['mask'];
  effects: Layer['effects'];
  collapsed: boolean;
  crop: Rect | null;
  // image
  x: number;
  y: number;
  scale: number;
  rotation: number;
  flipX: boolean;
  // shape / adjustment
  shape: Extract<Layer, { kind: 'shape' }>['shape'];
  adjust: Extract<Layer, { kind: 'adjustment' }>['adjust'];
}>;

export interface NewVariant {
  characterId: ID;
  name: string;
  look: Look;
  art: VariantArt;
  snapshot: LayerSnapshot | null;
  provenance: VariantVersion['provenance'];
  /** Add a version to an existing lineage; omit for a new lineage. */
  lineageId?: ID;
  panelOnly?: ID | null;
  id?: ID;
}

export type Command =
  | { type: 'batch'; label: string; commands: Command[] }
  | { type: 'setTitle'; title: string }
  | { type: 'setCanvas'; density: number }
  // Story
  | { type: 'addChapter'; title: string; index?: number; chapterId?: ID; sceneId?: ID }
  | { type: 'renameChapter'; chapterId: ID; title: string }
  | { type: 'moveChapter'; chapterId: ID; toIndex: number }
  | { type: 'deleteChapter'; chapterId: ID }
  | { type: 'addScene'; chapterId: ID; title: string; index?: number; sceneId?: ID; locationId?: ID | null }
  | { type: 'updateScene'; sceneId: ID; patch: Partial<{ title: string; locationId: ID | null }> }
  | { type: 'moveScene'; sceneId: ID; chapterId: ID; toIndex: number }
  | { type: 'deleteScene'; sceneId: ID }
  | { type: 'setSceneDefault'; sceneId: ID; characterId: ID; field: LookField; value: string; baseRevision: number }
  | { type: 'setInitialProp'; sceneId: ID; propId: ID; holder: ID | null | 'untracked' }
  | { type: 'editLineText'; lineId: ID; text: string }
  | { type: 'setLineSpeaker'; lineId: ID; speakerId: ID }
  | { type: 'setLineKind'; lineId: ID; kind: ScriptLine['kind']; speakerId?: ID }
  | { type: 'addLine'; beatId: ID; line: NewLine; index?: number; place?: Partial<Pick<Bubble, 'x' | 'y' | 'width'>> }
  | { type: 'removeLine'; lineId: ID }
  | { type: 'splitLine'; lineId: ID; at: number }
  | { type: 'stageStoryboard'; sceneId: ID; excerpt: string; panels: { source: string; setting: string; direction: string; stage: ID[]; framing: Framing; lines: NewLine[] }[] }
  | { type: 'reviseArtwork'; panelId: ID; layerId: ID; asset: string }
  | { type: 'placeLoosePanels'; chapterId: ID }
  | { type: 'importBeats'; sceneId: ID; beats: NewLine[][]; atIndex: number }
  | { type: 'insertBeat'; sceneId: ID; index: number; framing?: Framing; height?: number; stage?: ID[]; panelId?: ID; beatId?: ID }
  | { type: 'splitBeat'; beatId: ID; atLine: number }
  | { type: 'duplicatePanel'; panelId: ID }
  | { type: 'deletePanel'; panelId: ID }
  | { type: 'movePanel'; panelId: ID; toIndex: number; sceneId?: ID }
  // Panel staging
  | { type: 'setPanel'; panelId: ID; patch: Partial<{ framing: Framing; height: number; gap: number }> }
  | { type: 'setInstance'; panelId: ID; instanceId: ID; patch: Partial<{ x: number; y: number; scale: number; facing: Facing; crop: Rect | null }> }
  | { type: 'setLookOverride'; panelId: ID; instanceId: ID; field: LookField; value: string | undefined }
  | { type: 'setArtOverride'; panelId: ID; instanceId: ID; variantId: ID | null }
  /** Set several look fields at once (validated once). `undefined` values remove overrides. */
  | { type: 'setLook'; panelId: ID; instanceId: ID; look: Partial<Record<LookField, string | undefined>>; pin?: ID }
  /** Make this version the one shown whenever the placement's look matches it. */
  | { type: 'pinVariant'; panelId: ID; instanceId: ID; variantId: ID }
  | { type: 'placeCharacter'; panelId: ID; characterId: ID; variantId?: ID; x?: number; y?: number; scale?: number; instanceId?: ID }
  | { type: 'removeCharacterFromPanel'; panelId: ID; instanceId: ID }
  | { type: 'detachInstance'; panelId: ID; instanceId: ID; tiles: Tiles; layerId?: ID }
  | { type: 'reattachInstance'; panelId: ID; instanceId: ID }
  | { type: 'setProp'; panelId: ID; propId: ID; patch?: Partial<{ visible: boolean; x: number; y: number; scale: number }>; holder?: ID | null | 'inherit' }
  | { type: 'placeProp'; panelId: ID; propId: ID }
  | { type: 'removePropFromPanel'; panelId: ID; propId: ID }
  | { type: 'setBubble'; panelId: ID; bubbleId: ID; patch: Partial<Pick<Bubble, 'x' | 'y' | 'width' | 'kind' | 'styleId' | 'tail' | 'rotation'>> }
  | { type: 'letterLine'; panelId: ID; lineId: ID; kind?: BubbleKind }
  // Layers
  | { type: 'addLayer'; panelId: ID; layer: Layer; parentId?: ID | null; index?: number }
  | { type: 'updateLayer'; panelId: ID; layerId: ID; patch: LayerPatch }
  | { type: 'removeLayer'; panelId: ID; layerId: ID }
  | { type: 'moveLayer'; panelId: ID; layerId: ID; parentId: ID | null; index: number }
  | { type: 'groupLayers'; panelId: ID; layerIds: ID[]; groupId?: ID; name?: string }
  | { type: 'ungroupLayer'; panelId: ID; layerId: ID }
  | { type: 'duplicateLayer'; panelId: ID; layerId: ID }
  /** Commit raster edits: `null` removes a tile. */
  | { type: 'patchTiles'; panelId: ID; layerId: ID; target: 'pixels' | 'mask'; tiles: Record<string, string | null> }
  | { type: 'pasteLayers'; panelId: ID; layers: Layer[]; index?: number }
  // Library and assets
  | { type: 'registerAsset'; meta: AssetMeta }
  | { type: 'createCharacter'; character: Pick<Character, 'name' | 'notes' | 'traits' | 'swatches'> & { id?: ID }; reference: { view: string; name: string; asset: string; snapshot: LayerSnapshot | null }; variant?: Omit<NewVariant, 'characterId'> }
  | { type: 'updateCharacter'; characterId: ID; patch: Partial<Pick<Character, 'name' | 'notes' | 'traits' | 'swatches' | 'defaultLook' | 'defaultLineage'>> }
  | { type: 'addReference'; characterId: ID; view: string; name: string; asset: string; snapshot: LayerSnapshot | null; supersedes?: ID | null; id?: ID }
  | { type: 'addVariant'; variant: NewVariant; makeDefault?: boolean }
  | { type: 'replaceInLinked'; characterId: ID; lineageId: ID; variantId: ID; panelIds: ID[]; baseRevision: number }
  | { type: 'addDraft'; draft: Draft }
  | { type: 'updateDraft'; draftId: ID; patch: Partial<Pick<Draft, 'status' | 'resultAsset' | 'candidates' | 'error' | 'provider' | 'target'>> }
  | { type: 'removeDraft'; draftId: ID }
  | { type: 'addProp'; name: string; asset: string | null; id?: ID }
  | { type: 'updateProp'; propId: ID; patch: Partial<{ name: string; asset: string | null }> }
  | { type: 'addLocation'; name: string; backgroundAsset: string | null; id?: ID }
  | { type: 'updateLocation'; locationId: ID; patch: Partial<{ name: string; backgroundAsset: string | null }> }
  | { type: 'setPanelBackdrop'; panelId: ID; asset: string | null }
  /**
   * Change a scene's backdrop. 'scene' never changes other scenes: a location shared with other scenes
   * is split off into a copy for this scene. 'location' changes every scene at the scene's location.
   */
  | { type: 'setSceneBackdrop'; sceneId: ID; backgroundAsset: string | null; scope: 'scene' | 'location'; newLocationId?: ID; name?: string }
  | { type: 'upsertStyle'; style: LetterStyle }
  // Continuity
  | { type: 'addContinuityEvent'; panelId: ID; fact: ContinuityFact; value: string | null; note: string; baseRevision?: number }
  | { type: 'removeContinuityEvent'; eventId: ID }
  // Publishing
  | { type: 'drawPageInk'; layoutId: ID; pageId: ID; stroke: PageStroke }
  | { type: 'upsertPrintLayout'; layout: PrintLayout }
  | { type: 'removePrintLayout'; layoutId: ID };

export type CommandResult = { ok: true; project: Project; label: string } | { ok: false; error: string };

class CommandError extends Error {}
const fail = (msg: string): never => {
  throw new CommandError(msg);
};
type D = ImmerDraft<Project>;

const panelOf = (d: D, id: ID) => d.panels[id] ?? fail('That panel no longer exists.');
const instanceOf = (panel: ImmerDraft<Panel>, id: ID) => panel.characters.find((c) => c.id === id) ?? fail('That character is not in this panel.');
const beatOfLine = (d: D, lineId: ID) => Object.values(d.beats).find((b) => b.lineIds.includes(lineId)) ?? fail('That script line no longer exists.');
const sceneOf = (d: D, id: ID) => d.scenes[id] ?? fail('That scene no longer exists.');
const layerIn = (panel: ImmerDraft<Panel>, id: ID) => findLayer(panel.layers as Layer[], id) ?? fail('That layer no longer exists.');

function bubbleKindFor(line: NewLine | ScriptLine): BubbleKind | null {
  if (line.kind === 'dialogue') return 'speech';
  if (line.kind === 'caption') return 'caption';
  if (line.kind === 'sfx') return 'sfx';
  return null;
}

function makeBubble(panel: ImmerDraft<Panel>, lineId: ID, line: NewLine | ScriptLine, n: number): Bubble | null {
  const kind = bubbleKindFor(line);
  if (!kind) return null;
  if (kind === 'caption') return { id: newId('bub'), lineId, kind, styleId: DEFAULT_STYLE_FOR.caption, x: 16, y: 16, width: 320, tail: null, rotation: 0 };
  if (kind === 'sfx') return { id: newId('bub'), lineId, kind, styleId: DEFAULT_STYLE_FOR.sfx, x: 260, y: 200, width: 300, tail: null, rotation: -8 };
  const speakerId = line.kind === 'dialogue' ? line.speakerId : '';
  const inst = panel.characters.find((c) => c.characterId === speakerId);
  const left = inst ? inst.x < 400 : n % 2 === 0;
  return { id: newId('bub'), lineId, kind, styleId: DEFAULT_STYLE_FOR.speech, x: left ? 24 : 416, y: 24 + n * 120, width: 360, tail: null, rotation: 0 };
}

function letteringLayer(b: Bubble, n: number): Layer {
  return { ...layerBase(newId('ly'), b.kind === 'caption' ? 'Caption' : b.kind === 'sfx' ? 'Sound effect' : `Balloon ${n}`), kind: 'lettering', bubbleId: b.id };
}

function addBubble(panel: ImmerDraft<Panel>, lineId: ID, line: NewLine | ScriptLine) {
  const n = panel.bubbles.filter((b) => b.kind !== 'caption' && b.kind !== 'sfx').length;
  const b = makeBubble(panel, lineId, line, n);
  if (!b) return;
  panel.bubbles.push(b);
  panel.layers.push(letteringLayer(b, panel.bubbles.length) as ImmerDraft<Layer>);
}

/**
 * Paged comics show and print panels only through page frames. Put every panel of a chapter that is
 * on no page onto new pages (up to three stacked frames per page) at the end of the chapter's layout.
 * `fitHeights` sets new panels' heights to their frame's shape (used right after staging).
 */
function pageLoosePanels(d: D, chapterId: ID, fitHeights: boolean): number {
  const page = d.output.page;
  if (d.output.format !== 'paged' || !page) return 0;
  const placed = new Set(Object.values(d.printLayouts).flatMap((l) => l.pages.flatMap((pg) => pg.slots.map((s) => s.panelId))));
  const chapter = d.chapters[chapterId];
  if (!chapter) return 0;
  const loose = chapter.sceneIds.flatMap((sid) => d.scenes[sid].beatIds.map((b) => d.beats[b].panelId)).filter((id) => !placed.has(id));
  if (!loose.length) return 0;
  let layout = Object.values(d.printLayouts).find((l) => l.chapterId === chapterId);
  if (!layout) {
    const id = newId('pl');
    d.printLayouts[id] = { id, name: 'Pages', chapterId, template: { ...page }, reading: d.output.reading, pages: [] };
    layout = d.printLayouts[id];
  }
  const t = layout.template;
  const r2 = (v: number) => Math.round(v * 100) / 100;
  for (let i = 0; i < loose.length; i += 3) {
    const chunk = loose.slice(i, i + 3);
    const innerW = t.pageW - 2 * t.margin;
    const h = (t.pageH - 2 * t.margin - t.gutter * (chunk.length - 1)) / chunk.length;
    layout.pages.push({
      id: newId('pg'),
      slots: chunk.map((panelId, k) => ({ id: newId('slot'), panelId, x: r2(t.margin), y: r2(t.margin + k * (h + t.gutter)), w: r2(innerW), h: r2(h), fit: 'cover' as const })),
    });
    if (fitHeights) for (const pid of chunk) d.panels[pid].height = Math.round(Math.max(PANEL_HEIGHT_MIN, Math.min(PANEL_HEIGHT_MAX, (PANEL_WIDTH * h) / innerW)));
  }
  return loose.length;
}

function dropBubbleForLine(panel: ImmerDraft<Panel>, lineId: ID) {
  const b = panel.bubbles.find((x) => x.lineId === lineId);
  if (!b) return;
  panel.bubbles = panel.bubbles.filter((x) => x.id !== b.id);
  removeLayerWhere(panel, (l) => l.kind === 'lettering' && l.bubbleId === b.id);
}

function removeLayerWhere(panel: ImmerDraft<Panel>, pred: (l: Layer) => boolean) {
  const strip = (ls: ImmerDraft<Layer>[]): ImmerDraft<Layer>[] =>
    ls.filter((l) => !pred(l as Layer)).map((l) => (l.kind === 'group' ? { ...l, children: strip(l.children) } : l)) as ImmerDraft<Layer>[];
  panel.layers = strip(panel.layers);
}

function characterLayer(d: D, inst: CharacterInstance): Layer {
  return { ...layerBase(newId('ly'), d.characters[inst.characterId]?.name ?? 'Character'), kind: 'character', instanceId: inst.id };
}

function newInstance(characterId: ID, x: number, facing: Facing): CharacterInstance {
  return { id: newId('ci'), characterId, x, y: SCENE_HEIGHT - 30, scale: 1, facing, crop: null, overrides: {}, artOverride: null, pins: {}, detachedLayerId: null };
}

function stageInstances(ids: ID[]): CharacterInstance[] {
  return ids.map((cid, i) => {
    const x = ids.length === 1 ? 400 : ids.length === 2 ? (i === 0 ? 250 : 550) : Math.round((800 * (i + 1)) / (ids.length + 1));
    return newInstance(cid, x, x < 400 ? 'right' : 'left');
  });
}

function countPanels(d: D) {
  return Object.keys(d.panels).length;
}

function createBeat(d: D, sceneId: ID, index: number, lines: NewLine[], stage: ID[], opts: { framing?: Framing; height?: number; panelId?: ID; beatId?: ID } = {}): ID {
  const scene = sceneOf(d, sceneId);
  if (scene.beatIds.length >= MAX_PANELS_PER_SCENE) fail(`A scene can hold at most ${MAX_PANELS_PER_SCENE} panels. Add another scene.`);
  if (countPanels(d) >= MAX_PANELS) fail(`A project can hold at most ${MAX_PANELS} panels.`);
  const beatId = opts.beatId ?? newId('beat');
  const panelId = opts.panelId ?? newId('panel');
  if (d.beats[beatId] || d.panels[panelId]) fail('That panel already exists.');
  const instances = stageInstances(stage.filter((c) => d.characters[c]));
  const props = Object.keys(scene.initialProps).filter((pid) => d.props[pid]);
  const panel: Panel = {
    id: panelId,
    beatId,
    framing: opts.framing ?? 'wide',
    height: opts.height ?? 600,
    gap: 40,
    characters: instances,
    props: Object.fromEntries(props.map((pid) => [pid, { visible: true, x: 400, y: 520, scale: 1 }])),
    bubbles: [],
    layers: [],
  };
  panel.layers = [
    { ...layerBase(newId('ly'), 'Background'), kind: 'background' },
    ...instances.map((i) => characterLayer(d, i)),
    ...props.map((pid): Layer => ({ ...layerBase(newId('ly'), d.props[pid].name), kind: 'prop', propId: pid })),
  ];
  d.panels[panelId] = panel as ImmerDraft<Panel>;
  const lineIds: ID[] = [];
  for (const nl of lines) {
    const lid = newId('line');
    d.lines[lid] = { id: lid, ...nl } as ScriptLine;
    lineIds.push(lid);
    addBubble(d.panels[panelId], lid, nl);
  }
  d.beats[beatId] = { id: beatId, sceneId, lineIds, panelId };
  scene.beatIds.splice(Math.max(0, Math.min(index, scene.beatIds.length)), 0, beatId);
  return panelId;
}

function deletePanelDraft(d: D, panelId: ID) {
  const panel = panelOf(d, panelId);
  const beat = d.beats[panel.beatId];
  for (const lid of beat.lineIds) delete d.lines[lid];
  for (const e of Object.values(d.continuity)) if (e.panelId === panel.id) delete d.continuity[e.id];
  for (const pl of Object.values(d.printLayouts)) for (const pg of pl.pages) pg.slots = pg.slots.filter((s) => s.panelId !== panelId);
  const scene = d.scenes[beat.sceneId];
  scene.beatIds = scene.beatIds.filter((b) => b !== beat.id);
  delete d.beats[beat.id];
  delete d.panels[panel.id];
}

function deleteSceneDraft(d: D, sceneId: ID) {
  const scene = sceneOf(d, sceneId);
  for (const bid of [...scene.beatIds]) deletePanelDraft(d, d.beats[bid].panelId);
  for (const e of Object.values(d.continuity)) if (e.sceneId === sceneId) delete d.continuity[e.id];
  const ch = d.chapters[scene.chapterId];
  ch.sceneIds = ch.sceneIds.filter((s) => s !== sceneId);
  delete d.scenes[sceneId];
}

function addVariantDraft(d: D, v: NewVariant): ID {
  if (!d.characters[v.characterId]) fail('Unknown character.');
  const lineageId = v.lineageId ?? newId('lin');
  const existing = Object.values(d.variants).filter((x) => x.lineageId === lineageId);
  if (v.lineageId && !existing.length) fail('That variant no longer exists.');
  const head = existing.sort((a, b) => b.version - a.version)[0];
  const id = v.id ?? newId('var');
  d.variants[id] = {
    id,
    characterId: v.characterId,
    lineageId,
    version: head ? head.version + 1 : 1,
    name: v.name.trim() || 'Variant',
    look: { ...v.look },
    art: clone(v.art),
    snapshot: v.snapshot ? clone(v.snapshot) : null,
    provenance: { ...v.provenance },
    panelOnly: v.panelOnly ?? null,
    supersedes: head?.id ?? null,
    createdAt: Date.now(),
  };
  return id;
}

function sameFact(a: ContinuityFact, b: ContinuityFact) {
  if (a.kind !== b.kind) return false;
  return a.kind === 'outfit' ? a.characterId === (b as typeof a).characterId : a.propId === (b as typeof a).propId;
}

function apply(d: D, cmd: Command): string {
  switch (cmd.type) {
    case 'batch':
      for (const c of cmd.commands) apply(d, c);
      return cmd.label;
    case 'setTitle':
      d.title = cmd.title.trim().slice(0, 120) || 'Untitled comic';
      return 'Rename project';
    case 'setCanvas':
      if (Object.values(d.panels).some((p) => p.layers.some((l) => l.kind === 'paint' && Object.keys(l.tiles).length)))
        fail('Raster density cannot change after painting has started.');
      d.canvas.density = cmd.density;
      return 'Change canvas resolution';

    // ---- Story structure ----
    case 'addChapter': {
      const chapterId = cmd.chapterId ?? newId('ch');
      const sceneId = cmd.sceneId ?? newId('sc');
      d.chapters[chapterId] = { id: chapterId, title: cmd.title.trim() || 'Untitled chapter', sceneIds: [sceneId] };
      const prevScene = d.chapterOrder.length ? d.scenes[d.chapters[d.chapterOrder[d.chapterOrder.length - 1]].sceneIds.at(-1)!] : null;
      d.scenes[sceneId] = { id: sceneId, chapterId, title: 'Scene 1', locationId: prevScene?.locationId ?? null, beatIds: [], defaultLooks: {}, initialProps: {} };
      d.chapterOrder.splice(cmd.index ?? d.chapterOrder.length, 0, chapterId);
      return 'Add chapter';
    }
    case 'renameChapter':
      (d.chapters[cmd.chapterId] ?? fail('That chapter no longer exists.')).title = cmd.title.trim() || 'Untitled chapter';
      return 'Rename chapter';
    case 'moveChapter': {
      const from = d.chapterOrder.indexOf(cmd.chapterId);
      if (from < 0) fail('That chapter no longer exists.');
      d.chapterOrder.splice(from, 1);
      d.chapterOrder.splice(Math.max(0, Math.min(cmd.toIndex, d.chapterOrder.length)), 0, cmd.chapterId);
      return 'Move chapter';
    }
    case 'deleteChapter': {
      if (d.chapterOrder.length <= 1) fail('A project needs at least one chapter.');
      const ch = d.chapters[cmd.chapterId] ?? fail('That chapter no longer exists.');
      for (const s of [...ch.sceneIds]) deleteSceneDraft(d, s);
      for (const pl of Object.values(d.printLayouts)) if (pl.chapterId === cmd.chapterId) delete d.printLayouts[pl.id];
      d.chapterOrder = d.chapterOrder.filter((c) => c !== cmd.chapterId);
      delete d.chapters[cmd.chapterId];
      return 'Delete chapter';
    }
    case 'addScene': {
      const ch = d.chapters[cmd.chapterId] ?? fail('That chapter no longer exists.');
      const sceneId = cmd.sceneId ?? newId('sc');
      const prev = ch.sceneIds.length ? d.scenes[ch.sceneIds[ch.sceneIds.length - 1]] : null;
      d.scenes[sceneId] = {
        id: sceneId,
        chapterId: ch.id,
        title: cmd.title.trim() || `Scene ${ch.sceneIds.length + 1}`,
        locationId: cmd.locationId !== undefined ? cmd.locationId : (prev?.locationId ?? null),
        beatIds: [],
        defaultLooks: {},
        initialProps: {},
      };
      ch.sceneIds.splice(cmd.index ?? ch.sceneIds.length, 0, sceneId);
      return 'Add scene';
    }
    case 'updateScene': {
      const s = sceneOf(d, cmd.sceneId);
      if (cmd.patch.title !== undefined) s.title = cmd.patch.title.trim() || s.title;
      if (cmd.patch.locationId !== undefined) s.locationId = cmd.patch.locationId;
      return 'Edit scene';
    }
    case 'moveScene': {
      const s = sceneOf(d, cmd.sceneId);
      const target = d.chapters[cmd.chapterId] ?? fail('That chapter no longer exists.');
      const src = d.chapters[s.chapterId];
      src.sceneIds = src.sceneIds.filter((x) => x !== s.id);
      target.sceneIds.splice(Math.max(0, Math.min(cmd.toIndex, target.sceneIds.length)), 0, s.id);
      s.chapterId = target.id;
      if (!src.sceneIds.length) fail('A chapter needs at least one scene.');
      return 'Move scene';
    }
    case 'deleteScene': {
      const s = sceneOf(d, cmd.sceneId);
      if (d.chapters[s.chapterId].sceneIds.length <= 1) fail('A chapter needs at least one scene. Delete the chapter instead.');
      deleteSceneDraft(d, cmd.sceneId);
      return 'Delete scene';
    }
    case 'setSceneDefault': {
      if (cmd.baseRevision !== d.revision) fail('STALE');
      const s = sceneOf(d, cmd.sceneId);
      const c = d.characters[cmd.characterId] ?? fail('Unknown character.');
      s.defaultLooks[c.id] = { ...s.defaultLooks[c.id], [cmd.field]: cmd.value };
      const bad = unavailableIn(d as Project, cmd.sceneId, c.id);
      if (bad.length) fail(`Missing artwork in panel ${bad.map((x) => x.index + 1).join(', ')}: ${bad[0].reason}`);
      return `Change scene ${cmd.field} for ${c.name}`;
    }
    case 'setInitialProp': {
      const s = sceneOf(d, cmd.sceneId);
      if (!d.props[cmd.propId]) fail('Unknown prop.');
      if (cmd.holder === 'untracked') delete s.initialProps[cmd.propId];
      else s.initialProps[cmd.propId] = cmd.holder;
      return 'Change starting prop holder';
    }

    // ---- Script ----
    case 'editLineText':
      (d.lines[cmd.lineId] ?? fail('That script line no longer exists.')).text = cmd.text;
      return 'Edit text';
    case 'setLineSpeaker': {
      const l = d.lines[cmd.lineId] ?? fail('That script line no longer exists.');
      if (l.kind !== 'dialogue') fail('Only dialogue lines have a speaker.');
      if (!d.characters[cmd.speakerId]) fail('That speaker is not in the cast.');
      (l as { speakerId: ID }).speakerId = cmd.speakerId;
      return 'Change speaker';
    }
    case 'setLineKind': {
      const l = d.lines[cmd.lineId] ?? fail('That script line no longer exists.');
      if (l.kind === cmd.kind) return 'Change line type';
      const panel = d.panels[beatOfLine(d, cmd.lineId).panelId];
      dropBubbleForLine(panel, l.id);
      const next: ScriptLine =
        cmd.kind === 'dialogue'
          ? { id: l.id, kind: 'dialogue', speakerId: cmd.speakerId ?? Object.keys(d.characters)[0] ?? fail('Add a character to the cast first.'), text: l.text }
          : { id: l.id, kind: cmd.kind, text: l.text };
      d.lines[l.id] = next;
      addBubble(panel, l.id, next);
      return 'Change line type';
    }
    case 'addLine': {
      const beat = d.beats[cmd.beatId] ?? fail('That beat no longer exists.');
      if (cmd.line.kind === 'dialogue' && !d.characters[cmd.line.speakerId]) fail('That speaker is not in the cast.');
      const lid = newId('line');
      d.lines[lid] = { id: lid, ...cmd.line } as ScriptLine;
      beat.lineIds.splice(cmd.index ?? beat.lineIds.length, 0, lid);
      addBubble(d.panels[beat.panelId], lid, cmd.line);
      if (cmd.place) {
        const placed = d.panels[beat.panelId].bubbles.find((b) => b.lineId === lid);
        if (placed) Object.assign(placed, cmd.place);
      }
      return cmd.line.kind === 'dialogue' ? 'Add dialogue' : `Add ${cmd.line.kind}`;
    }
    case 'removeLine': {
      const beat = beatOfLine(d, cmd.lineId);
      beat.lineIds = beat.lineIds.filter((l) => l !== cmd.lineId);
      delete d.lines[cmd.lineId];
      dropBubbleForLine(d.panels[beat.panelId], cmd.lineId);
      return 'Remove line';
    }
    case 'splitLine': {
      const l = d.lines[cmd.lineId] ?? fail('That script line no longer exists.');
      if (l.kind === 'direction') fail('Stage directions are not lettered.');
      const first = l.text.slice(0, cmd.at).trim();
      const second = l.text.slice(cmd.at).trim();
      if (!first || !second) fail('Both parts of a split need text.');
      const beat = beatOfLine(d, cmd.lineId);
      const panel = d.panels[beat.panelId];
      l.text = first;
      const lid = newId('line');
      d.lines[lid] = { ...clone(l as ScriptLine), id: lid, text: second } as ScriptLine;
      beat.lineIds.splice(beat.lineIds.indexOf(cmd.lineId) + 1, 0, lid);
      const orig = panel.bubbles.find((b) => b.lineId === cmd.lineId);
      if (orig) {
        const nb: Bubble = { ...clone(orig as Bubble), id: newId('bub'), lineId: lid, y: orig.y + 110, tail: null };
        panel.bubbles.splice(panel.bubbles.indexOf(orig) + 1, 0, nb);
        const at = findLayer(panel.layers as Layer[], (findLayerByBubble(panel.layers as Layer[], orig.id) ?? '') as ID);
        const layer = letteringLayer(nb, panel.bubbles.length);
        if (at) (at.siblings as ImmerDraft<Layer>[]).splice(at.index + 1, 0, layer as ImmerDraft<Layer>);
        else panel.layers.push(layer as ImmerDraft<Layer>);
      }
      return 'Split dialogue';
    }
    case 'reviseArtwork': {
      const { layer } = layerIn(panelOf(d, cmd.panelId), cmd.layerId);
      if (layer.locked || (layer.kind !== 'background' && layer.kind !== 'image') || !d.assets[cmd.asset]) fail('Select editable artwork.');
      else layer.asset = cmd.asset;
      return 'Revise artwork';
    }
    case 'stageStoryboard': {
      const scene = sceneOf(d, cmd.sceneId);
      if (!cmd.excerpt.trim() || cmd.excerpt.length > 20000 || !cmd.panels.length || cmd.panels.length > 48) fail('Supply an excerpt and between 1 and 48 panels.');
      const excerptId = newId('excerpt');
      (scene.excerpts ??= {})[excerptId] = cmd.excerpt;
      for (const panel of cmd.panels) {
        if (!panel.source || !cmd.excerpt.includes(panel.source)) fail('The panel source must come from the excerpt.');
        if ([panel.setting, panel.direction, ...panel.lines.map(l => l.text)].some(text => text.length > 4000)) fail('Shorten the panel text or split this panel before staging.');
        if (panel.stage.some(id => !d.characters[id])) fail('Choose a character from the current cast.');
        if (panel.stage.length > MAX_INSTANCES_PER_PANEL) fail('Split this panel or remove characters to fit the panel cast limit.');
        if (panel.lines.length > 40) fail('Split panels with more than 40 lines.');
        const id = createBeat(d, scene.id, scene.beatIds.length, panel.lines, panel.stage, { framing: panel.framing });
        d.beats[d.panels[id].beatId].adaptation = { excerptId, source: panel.source, setting: panel.setting, direction: panel.direction };
      }
      pageLoosePanels(d, scene.chapterId, true);
      return 'Stage adapted excerpt';
    }
    case 'placeLoosePanels': {
      if (!pageLoosePanels(d, cmd.chapterId, false)) fail('Every panel in this chapter is already on a page.');
      return 'Put panels on pages';
    }
    case 'importBeats': {
      const scene = sceneOf(d, cmd.sceneId);
      if (scene.beatIds.length + cmd.beats.length > MAX_PANELS_PER_SCENE)
        fail(`This import would make ${scene.beatIds.length + cmd.beats.length} panels in one scene; the limit is ${MAX_PANELS_PER_SCENE}. Add another scene.`);
      let prevStage: ID[] = [];
      const before = scene.beatIds[cmd.atIndex - 1];
      if (before) prevStage = d.panels[d.beats[before].panelId].characters.map((c) => c.characterId);
      cmd.beats.forEach((lines, i) => {
        const speakers = [...new Set(lines.flatMap((l) => (l.kind === 'dialogue' ? [l.speakerId] : [])))];
        // Stage the speakers; silent beats keep whoever was on stage.
        const stage = speakers.length ? speakers : prevStage;
        createBeat(d, cmd.sceneId, cmd.atIndex + i, lines, stage);
        if (speakers.length) prevStage = speakers;
      });
      pageLoosePanels(d, scene.chapterId, true);
      return `Import ${cmd.beats.length} beat${cmd.beats.length === 1 ? '' : 's'}`;
    }
    case 'insertBeat': {
      const scene = sceneOf(d, cmd.sceneId);
      const neighbour = scene.beatIds[cmd.index - 1] ?? scene.beatIds[cmd.index];
      const stage = cmd.stage ?? (neighbour ? d.panels[d.beats[neighbour].panelId].characters.map((c) => c.characterId) : []);
      createBeat(d, cmd.sceneId, cmd.index, [], stage, { framing: cmd.framing, height: cmd.height, panelId: cmd.panelId, beatId: cmd.beatId });
      return 'Insert panel';
    }
    case 'splitBeat': {
      const beat = d.beats[cmd.beatId] ?? fail('That beat no longer exists.');
      if (cmd.atLine <= 0 || cmd.atLine >= beat.lineIds.length) fail('Choose a line inside the beat to split at.');
      const scene = d.scenes[beat.sceneId];
      const src = d.panels[beat.panelId];
      const moving = beat.lineIds.slice(cmd.atLine);
      const newPanelId = createBeat(d, scene.id, scene.beatIds.indexOf(beat.id) + 1, [], src.characters.map((c) => c.characterId));
      const target = d.panels[newPanelId];
      const nb = d.beats[target.beatId];
      beat.lineIds = beat.lineIds.slice(0, cmd.atLine);
      nb.lineIds = moving;
      if (beat.adaptation) nb.adaptation = { ...beat.adaptation };
      for (const lid of moving) {
        const b = src.bubbles.find((x) => x.lineId === lid);
        if (b) {
          dropBubbleForLine(src, lid);
          target.bubbles.push(b);
          target.layers.push(letteringLayer(b as Bubble, target.bubbles.length) as ImmerDraft<Layer>);
        }
      }
      return 'Split beat';
    }
    case 'duplicatePanel': {
      const src = panelOf(d, cmd.panelId);
      const beat = d.beats[src.beatId];
      const scene = d.scenes[beat.sceneId];
      if (scene.beatIds.length >= MAX_PANELS_PER_SCENE) fail(`A scene can hold at most ${MAX_PANELS_PER_SCENE} panels.`);
      const beatId = newId('beat');
      const panelId = newId('panel');
      const lineMap = new Map<ID, ID>();
      const lineIds = beat.lineIds.map((lid) => {
        const nid = newId('line');
        lineMap.set(lid, nid);
        d.lines[nid] = { ...clone(d.lines[lid] as ScriptLine), id: nid };
        return nid;
      });
      const copy: Panel = clone(src as Panel);
      copy.id = panelId;
      copy.beatId = beatId;
      const instMap = new Map<ID, ID>();
      const bubMap = new Map<ID, ID>();
      copy.characters = copy.characters.map((c) => {
        const nid = newId('ci');
        instMap.set(c.id, nid);
        return { ...c, id: nid };
      });
      copy.bubbles = copy.bubbles.map((b) => {
        const nid = newId('bub');
        bubMap.set(b.id, nid);
        return { ...b, id: nid, lineId: lineMap.get(b.lineId)! };
      });
      const layerMap = new Map<ID, ID>();
      copy.layers = cloneLayers(copy.layers, (p) => newId(p), (l) => {
        const nid = newId('ly');
        layerMap.set(l.id, nid);
        const r = { ...l, id: nid } as Layer;
        if (r.kind === 'character') r.instanceId = instMap.get(r.instanceId)!;
        if (r.kind === 'lettering') r.bubbleId = bubMap.get(r.bubbleId)!;
        if (r.kind === 'paint' && r.detachedFrom) r.detachedFrom = instMap.get(r.detachedFrom) ?? null;
        return r;
      });
      copy.characters = copy.characters.map((c) => ({ ...c, detachedLayerId: c.detachedLayerId ? (layerMap.get(c.detachedLayerId) ?? null) : null }));
      d.panels[panelId] = copy as ImmerDraft<Panel>;
      d.beats[beatId] = { id: beatId, sceneId: scene.id, lineIds, panelId };
      if (beat.adaptation) d.beats[beatId].adaptation = { ...beat.adaptation };
      scene.beatIds.splice(scene.beatIds.indexOf(src.beatId) + 1, 0, beatId);
      return 'Duplicate panel';
    }
    case 'deletePanel':
      deletePanelDraft(d, cmd.panelId);
      return 'Delete panel';
    case 'movePanel': {
      const panel = panelOf(d, cmd.panelId);
      const beat = d.beats[panel.beatId];
      const from = d.scenes[beat.sceneId];
      const to = sceneOf(d, cmd.sceneId ?? beat.sceneId);
      const fromIdx = from.beatIds.indexOf(beat.id);
      if (to.id === from.id && fromIdx === cmd.toIndex) fail('The panel is already there.');
      if (to.id !== from.id) {
        if (to.beatIds.length >= MAX_PANELS_PER_SCENE) fail(`A scene can hold at most ${MAX_PANELS_PER_SCENE} panels.`);
        if (beat.adaptation) {
          const { excerptId } = beat.adaptation;
          (to.excerpts ??= {})[excerptId] = from.excerpts![excerptId];
        }
        for (const e of Object.values(d.continuity)) if (e.panelId === panel.id) e.sceneId = to.id;
      }
      from.beatIds.splice(fromIdx, 1);
      to.beatIds.splice(Math.max(0, Math.min(cmd.toIndex, to.beatIds.length)), 0, beat.id);
      beat.sceneId = to.id;
      return 'Move panel';
    }

    // ---- Panel staging ----
    case 'setPanel':
      Object.assign(panelOf(d, cmd.panelId), cmd.patch);
      return cmd.patch.framing ? 'Change framing' : 'Change panel size';
    case 'setInstance': {
      const inst = instanceOf(panelOf(d, cmd.panelId), cmd.instanceId);
      Object.assign(inst, cmd.patch);
      return cmd.patch.facing ? 'Flip character' : cmd.patch.scale !== undefined ? 'Scale character' : cmd.patch.crop !== undefined ? 'Crop character' : 'Move character';
    }
    case 'setLookOverride': {
      const panel = panelOf(d, cmd.panelId);
      const inst = instanceOf(panel, cmd.instanceId);
      if (cmd.value === undefined) {
        delete inst.overrides[cmd.field];
        return `Use scene ${cmd.field}`;
      }
      inst.overrides[cmd.field] = cmd.value;
      const r = resolveInstance(d as Project, inst as CharacterInstance, panel.id);
      if (r.artwork.kind === 'unavailable' && !inst.artOverride) fail(r.artwork.reason);
      return `Change ${cmd.field}`;
    }
    case 'setArtOverride': {
      const inst = instanceOf(panelOf(d, cmd.panelId), cmd.instanceId);
      if (cmd.variantId && d.variants[cmd.variantId]?.characterId !== inst.characterId) fail('That art belongs to another character.');
      inst.artOverride = cmd.variantId;
      return cmd.variantId ? 'Use art in this panel' : 'Follow the library';
    }
    case 'setLook': {
      const panel = panelOf(d, cmd.panelId);
      const inst = instanceOf(panel, cmd.instanceId);
      for (const [f, v] of Object.entries(cmd.look) as [LookField, string | undefined][]) {
        if (v === undefined) delete inst.overrides[f];
        else inst.overrides[f] = v;
      }
      inst.artOverride = null;
      if (cmd.pin) {
        const v = d.variants[cmd.pin] ?? fail('That variant no longer exists.');
        if (v.characterId !== inst.characterId) fail('That art belongs to another character.');
        delete inst.pins[v.lineageId];
        inst.pins[v.lineageId] = v.id;
      }
      const r = resolveInstance(d as Project, inst as CharacterInstance, panel.id);
      if (r.artwork.kind === 'unavailable') fail(r.artwork.reason);
      return 'Change look';
    }
    case 'pinVariant': {
      const inst = instanceOf(panelOf(d, cmd.panelId), cmd.instanceId);
      const v = d.variants[cmd.variantId] ?? fail('That variant no longer exists.');
      if (v.characterId !== inst.characterId) fail('That art belongs to another character.');
      delete inst.pins[v.lineageId];
      inst.pins[v.lineageId] = v.id;
      return 'Pin variant';
    }
    case 'placeCharacter': {
      const panel = panelOf(d, cmd.panelId);
      const c = d.characters[cmd.characterId] ?? fail('Unknown character.');
      if (panel.characters.some((x) => x.characterId === c.id)) fail(`${c.name} is already in this panel.`);
      const x = cmd.x ?? (panel.characters.length && panel.characters[0].x < 400 ? 550 : 250);
      const inst = newInstance(c.id, x, x < 400 ? 'right' : 'left');
      if (cmd.instanceId) inst.id = cmd.instanceId;
      if (cmd.y !== undefined) inst.y = cmd.y;
      if (cmd.scale !== undefined) inst.scale = cmd.scale;
      const variantId = cmd.variantId ?? (c.defaultLineage ? lineageHead(d as Project, c.defaultLineage)?.id : undefined);
      panel.characters.push(inst);
      if (variantId) {
        const v = d.variants[variantId] ?? fail('That variant no longer exists.');
        if (v.panelOnly) inst.artOverride = v.id;
        else {
          // Fields that differ from what the panel would inherit become explicit choices.
          const inherited = resolveLook(d as Project, inst, panel.id).look;
          for (const f of LOOK_FIELDS) if (inherited[f] !== v.look[f]) inst.overrides[f] = v.look[f];
          delete inst.pins[v.lineageId];
          inst.pins[v.lineageId] = v.id;
        }
      }
      panel.layers.splice(artInsertIndex(panel.layers as Layer[]), 0, characterLayer(d, inst) as ImmerDraft<Layer>);
      return `Place ${c.name}`;
    }
    case 'removeCharacterFromPanel': {
      const panel = panelOf(d, cmd.panelId);
      const inst = instanceOf(panel, cmd.instanceId);
      panel.characters = panel.characters.filter((c) => c.id !== inst.id);
      removeLayerWhere(panel, (l) => (l.kind === 'character' && l.instanceId === inst.id) || l.id === inst.detachedLayerId);
      return 'Remove character from panel';
    }
    case 'detachInstance': {
      const panel = panelOf(d, cmd.panelId);
      const inst = instanceOf(panel, cmd.instanceId);
      if (inst.detachedLayerId) fail('This placement is already an independent copy.');
      const layerId = cmd.layerId ?? newId('ly');
      const at = findLayer(panel.layers as Layer[], (findLayerByInstance(panel.layers as Layer[], inst.id) ?? '') as ID) ?? fail('Character layer missing.');
      const name = `${d.characters[inst.characterId].name} (independent copy)`;
      (at.siblings as ImmerDraft<Layer>[]).splice(at.index + 1, 0, { ...layerBase(layerId, name), kind: 'paint', tiles: { ...cmd.tiles }, detachedFrom: inst.id } as ImmerDraft<Layer>);
      inst.detachedLayerId = layerId;
      return 'Edit as independent copy';
    }
    case 'reattachInstance': {
      const panel = panelOf(d, cmd.panelId);
      const inst = instanceOf(panel, cmd.instanceId);
      const lid = inst.detachedLayerId ?? fail('This placement is still linked.');
      removeLayerWhere(panel, (l) => l.id === lid);
      inst.detachedLayerId = null;
      return 'Relink to library art';
    }
    case 'setProp': {
      const panel = panelOf(d, cmd.panelId);
      const pl = panel.props[cmd.propId] ?? fail('That prop is not placed in this panel.');
      if (cmd.patch) Object.assign(pl, cmd.patch);
      if (cmd.holder === 'inherit') delete pl.holderOverride;
      else if (cmd.holder !== undefined) pl.holderOverride = cmd.holder;
      return cmd.holder !== undefined ? 'Change prop holder' : cmd.patch?.visible !== undefined ? 'Toggle prop' : 'Move prop';
    }
    case 'placeProp': {
      const panel = panelOf(d, cmd.panelId);
      const prop = d.props[cmd.propId] ?? fail('Unknown prop.');
      if (panel.props[prop.id]) fail(`${prop.name} is already in this panel.`);
      panel.props[prop.id] = { visible: true, x: 400, y: 520, scale: 1 };
      panel.layers.splice(artInsertIndex(panel.layers as Layer[]), 0, { ...layerBase(newId('ly'), prop.name), kind: 'prop', propId: prop.id } as ImmerDraft<Layer>);
      return `Place ${prop.name}`;
    }
    case 'removePropFromPanel': {
      const panel = panelOf(d, cmd.panelId);
      delete panel.props[cmd.propId];
      removeLayerWhere(panel, (l) => l.kind === 'prop' && l.propId === cmd.propId);
      return 'Remove prop from panel';
    }
    case 'setBubble': {
      const panel = panelOf(d, cmd.panelId);
      const b = panel.bubbles.find((x) => x.id === cmd.bubbleId) ?? fail('That balloon no longer exists.');
      if (cmd.patch.kind && cmd.patch.kind !== b.kind) {
        const line = d.lines[b.lineId];
        const dialogueKinds: BubbleKind[] = ['speech', 'thought', 'whisper', 'shout'];
        if (line.kind === 'dialogue' && !dialogueKinds.includes(cmd.patch.kind)) fail('Dialogue is lettered as speech, thought, whisper or shout.');
        if (line.kind !== 'dialogue' && cmd.patch.kind !== line.kind) fail('Change the script line type to change this lettering.');
        if (cmd.patch.styleId === undefined && b.styleId === DEFAULT_STYLE_FOR[b.kind]) b.styleId = DEFAULT_STYLE_FOR[cmd.patch.kind];
        if (b.styleId === null) b.styleId = DEFAULT_STYLE_FOR[cmd.patch.kind];
      }
      Object.assign(b, cmd.patch);
      return cmd.patch.width !== undefined ? 'Resize balloon' : cmd.patch.kind ? 'Change balloon type' : cmd.patch.styleId !== undefined ? 'Change lettering style' : cmd.patch.tail !== undefined ? 'Move tail' : 'Move balloon';
    }
    case 'letterLine': {
      const beat = beatOfLine(d, cmd.lineId);
      if (beat.panelId !== cmd.panelId) fail('That line belongs to another panel.');
      const panel = panelOf(d, cmd.panelId);
      if (panel.bubbles.some((b) => b.lineId === cmd.lineId)) fail('That line is already lettered.');
      addBubble(panel, cmd.lineId, d.lines[cmd.lineId] as ScriptLine);
      return 'Letter line';
    }

    // ---- Layers ----
    case 'addLayer': {
      const panel = panelOf(d, cmd.panelId);
      const kind = cmd.layer.kind;
      if (kind === 'character' || kind === 'lettering' || kind === 'prop' || kind === 'background') fail('Use the cast, script or prop controls to add that layer.');
      let siblings = panel.layers as ImmerDraft<Layer>[];
      if (cmd.parentId) {
        const g = layerIn(panel, cmd.parentId);
        if (g.layer.kind !== 'group') fail('Layers can only be placed inside groups.');
        siblings = (g.layer as Extract<Layer, { kind: 'group' }>).children as ImmerDraft<Layer>[];
      }
      siblings.splice(cmd.index ?? siblings.length, 0, clone(cmd.layer) as ImmerDraft<Layer>);
      return `Add ${kind} layer`;
    }
    case 'updateLayer': {
      const panel = panelOf(d, cmd.panelId);
      const { layer } = layerIn(panel, cmd.layerId);
      const p = cmd.patch;
      const common = ['name', 'visible', 'locked', 'alphaLock', 'opacity', 'blend', 'clip', 'mask', 'effects'] as const;
      for (const k of common) if (p[k] !== undefined) (layer as unknown as Record<string, unknown>)[k] = clone(p[k]);
      if (layer.kind === 'group' && p.collapsed !== undefined) layer.collapsed = p.collapsed;
      if (layer.kind === 'image') for (const k of ['x', 'y', 'scale', 'rotation', 'flipX'] as const) if (p[k] !== undefined) (layer as unknown as Record<string, unknown>)[k] = p[k];
      if (layer.kind === 'background') {
        if (p.scale !== undefined) layer.scale = p.scale;
        if (p.x !== undefined) layer.x = p.x;
        if (p.y !== undefined) layer.y = p.y;
      }
      if ((layer.kind === 'image' || layer.kind === 'background') && p.crop !== undefined) layer.crop = clone(p.crop);
      if (layer.kind === 'shape' && p.shape) layer.shape = clone(p.shape);
      if (layer.kind === 'adjustment' && p.adjust) {
        if (p.adjust.type !== layer.adjust.type) fail('Add a new adjustment layer to change its type.');
        layer.adjust = clone(p.adjust);
      }
      const keys = Object.keys(p);
      return keys.length === 1 ? `Layer ${keys[0] === 'visible' ? 'visibility' : keys[0]}` : 'Edit layer';
    }
    case 'removeLayer': {
      const panel = panelOf(d, cmd.panelId);
      const { layer } = layerIn(panel, cmd.layerId);
      const protectedKinds = (l: Layer): boolean => l.kind === 'character' || l.kind === 'lettering' || l.kind === 'prop' || (l.kind === 'group' && l.children.some(protectedKinds));
      if (protectedKinds(layer as Layer)) fail('Remove characters, balloons and props from the panel or script instead, or move them out of the group first.');
      if (layer.kind === 'paint' && layer.detachedFrom) {
        const inst = panel.characters.find((c) => c.id === (layer as { detachedFrom: ID }).detachedFrom);
        if (inst) inst.detachedLayerId = null;
      }
      removeLayerWhere(panel, (l) => l.id === cmd.layerId);
      return 'Delete layer';
    }
    case 'moveLayer': {
      const panel = panelOf(d, cmd.panelId);
      const loc = layerIn(panel, cmd.layerId);
      if (cmd.parentId && containsLayer(loc.layer as Layer, cmd.parentId)) fail('A group cannot be moved into itself.');
      const moving = clone(loc.layer as Layer);
      (loc.siblings as ImmerDraft<Layer>[]).splice(loc.index, 1);
      let siblings = panel.layers as ImmerDraft<Layer>[];
      if (cmd.parentId) {
        const g = layerIn(panel, cmd.parentId);
        if (g.layer.kind !== 'group') fail('Layers can only be placed inside groups.');
        siblings = (g.layer as Extract<Layer, { kind: 'group' }>).children as ImmerDraft<Layer>[];
      }
      siblings.splice(Math.max(0, Math.min(cmd.index, siblings.length)), 0, moving as ImmerDraft<Layer>);
      return 'Reorder layer';
    }
    case 'groupLayers': {
      const panel = panelOf(d, cmd.panelId);
      if (!cmd.layerIds.length) fail('Select layers to group.');
      const locs = cmd.layerIds.map((id) => layerIn(panel, id));
      const parent = locs[0].siblings;
      if (locs.some((l) => l.siblings !== parent)) fail('Only layers with the same parent can be grouped.');
      const sorted = [...locs].sort((a, b) => a.index - b.index);
      const children = sorted.map((l) => clone(l.layer as Layer));
      const at = sorted[0].index;
      for (const l of [...sorted].reverse()) (parent as ImmerDraft<Layer>[]).splice(l.index, 1);
      (parent as ImmerDraft<Layer>[]).splice(at, 0, { ...layerBase(cmd.groupId ?? newId('ly'), cmd.name ?? 'Group'), kind: 'group', children, collapsed: false } as ImmerDraft<Layer>);
      return 'Group layers';
    }
    case 'ungroupLayer': {
      const panel = panelOf(d, cmd.panelId);
      const loc = layerIn(panel, cmd.layerId);
      if (loc.layer.kind !== 'group') fail('That layer is not a group.');
      const kids = clone((loc.layer as Extract<Layer, { kind: 'group' }>).children);
      (loc.siblings as ImmerDraft<Layer>[]).splice(loc.index, 1, ...(kids as ImmerDraft<Layer>[]));
      return 'Ungroup';
    }
    case 'duplicateLayer': {
      const panel = panelOf(d, cmd.panelId);
      const loc = layerIn(panel, cmd.layerId);
      const refs = (l: Layer): boolean => l.kind === 'character' || l.kind === 'lettering' || l.kind === 'prop' || l.kind === 'background' || (l.kind === 'group' && l.children.some(refs));
      if (refs(loc.layer as Layer)) fail('Characters, balloons, props and the background cannot be duplicated as layers. Duplicate the panel or rasterize a copy.');
      const [copy] = cloneLayers([loc.layer as Layer], (p) => newId(p));
      copy.name = `${copy.name} copy`;
      if (copy.kind === 'paint') copy.detachedFrom = null;
      (loc.siblings as ImmerDraft<Layer>[]).splice(loc.index + 1, 0, copy as ImmerDraft<Layer>);
      return 'Duplicate layer';
    }
    case 'patchTiles': {
      const panel = panelOf(d, cmd.panelId);
      const { layer } = layerIn(panel, cmd.layerId);
      let tiles: Record<string, string>;
      if (cmd.target === 'mask') {
        layer.mask ??= { tiles: {}, fill: 255, enabled: true };
        tiles = layer.mask.tiles;
      } else {
        if (layer.kind !== 'paint') fail('Paint on a paint layer, or rasterize this layer first.');
        tiles = (layer as Extract<Layer, { kind: 'paint' }>).tiles;
      }
      for (const [k, h] of Object.entries(cmd.tiles)) {
        if (h === null) delete tiles[k];
        else tiles[k] = h;
      }
      return cmd.target === 'mask' ? 'Edit mask' : 'Paint';
    }
    case 'pasteLayers': {
      const panel = panelOf(d, cmd.panelId);
      const copies = cloneLayers(cmd.layers, (p) => newId(p));
      const bad = (l: Layer): boolean => l.kind === 'character' || l.kind === 'lettering' || l.kind === 'prop' || l.kind === 'background' || (l.kind === 'group' && l.children.some(bad));
      if (copies.some(bad)) fail('Only paint, image, shape, adjustment and group layers can be pasted.');
      panel.layers.splice(cmd.index ?? artInsertIndex(panel.layers as Layer[]), 0, ...(copies as ImmerDraft<Layer>[]));
      return 'Paste layers';
    }

    // ---- Library ----
    case 'registerAsset':
      if (!d.assets[cmd.meta.hash]) d.assets[cmd.meta.hash] = clone(cmd.meta);
      return 'Add artwork';
    case 'createCharacter': {
      const id = cmd.character.id ?? newId('char');
      if (d.characters[id]) fail('That character already exists.');
      if (!d.assets[cmd.reference.asset]) fail('Register the reference image first.');
      const refId = newId('ref');
      d.references[refId] = { id: refId, characterId: id, view: cmd.reference.view, name: cmd.reference.name, asset: cmd.reference.asset, snapshot: cmd.reference.snapshot ? clone(cmd.reference.snapshot) : null, supersedes: null, createdAt: Date.now() };
      const look: Look = cmd.variant?.look ?? { outfit: 'default', pose: 'standing', expression: 'neutral', view: cmd.reference.view };
      d.characters[id] = {
        id,
        name: cmd.character.name.trim().slice(0, 80) || 'New character',
        notes: cmd.character.notes,
        traits: [...cmd.character.traits],
        swatches: [...cmd.character.swatches],
        defaultLook: { ...look },
        defaultLineage: null,
        referenceIds: [refId],
        createdAt: Date.now(),
      };
      if (cmd.variant) {
        const vid = addVariantDraft(d, { ...cmd.variant, characterId: id });
        d.characters[id].defaultLineage = d.variants[vid].lineageId;
      }
      return `Create ${d.characters[id].name}`;
    }
    case 'updateCharacter': {
      const c = d.characters[cmd.characterId] ?? fail('Unknown character.');
      const p = cmd.patch;
      if (p.name !== undefined) c.name = p.name.trim().slice(0, 80) || c.name;
      if (p.notes !== undefined) c.notes = p.notes;
      if (p.traits) c.traits = p.traits.map((t) => t.trim()).filter(Boolean);
      if (p.swatches) c.swatches = [...p.swatches];
      if (p.defaultLook) c.defaultLook = { ...p.defaultLook };
      if (p.defaultLineage !== undefined) c.defaultLineage = p.defaultLineage;
      return 'Edit character sheet';
    }
    case 'addReference': {
      const c = d.characters[cmd.characterId] ?? fail('Unknown character.');
      if (!d.assets[cmd.asset]) fail('Register the reference image first.');
      const id = cmd.id ?? newId('ref');
      d.references[id] = { id, characterId: c.id, view: cmd.view, name: cmd.name, asset: cmd.asset, snapshot: cmd.snapshot ? clone(cmd.snapshot) : null, supersedes: cmd.supersedes ?? null, createdAt: Date.now() };
      if (cmd.supersedes) {
        const i = c.referenceIds.indexOf(cmd.supersedes);
        if (i >= 0) c.referenceIds[i] = id;
        else c.referenceIds.push(id);
      } else c.referenceIds.push(id);
      return cmd.supersedes ? 'New reference version' : 'Add reference';
    }
    case 'addVariant': {
      const vid = addVariantDraft(d, cmd.variant);
      if (cmd.makeDefault) d.characters[cmd.variant.characterId].defaultLineage = d.variants[vid].lineageId;
      return cmd.variant.lineageId ? 'New variant version' : 'Save variant to library';
    }
    case 'replaceInLinked': {
      if (cmd.baseRevision !== d.revision) fail('STALE');
      const v = d.variants[cmd.variantId] ?? fail('That variant no longer exists.');
      if (v.lineageId !== cmd.lineageId || v.characterId !== cmd.characterId) fail('That version belongs to another variant.');
      const plan = replacementPlan(d as Project, cmd.characterId, cmd.lineageId, cmd.panelIds);
      for (const item of plan.changed) {
        const inst = d.panels[item.panelId].characters.find((c) => c.id === item.instanceId)!;
        delete inst.pins[cmd.lineageId];
        inst.pins[cmd.lineageId] = cmd.variantId;
      }
      return `Replace in ${plan.changed.length} panel${plan.changed.length === 1 ? '' : 's'}`;
    }
    case 'addDraft':
      d.drafts[cmd.draft.id] = clone(cmd.draft);
      return 'Add draft';
    case 'updateDraft': {
      const dr = d.drafts[cmd.draftId] ?? fail('That draft no longer exists.');
      // Discarding is final: a late job result must not bring the draft back.
      if (dr.status === 'discarded') fail('That draft was discarded.');
      Object.assign(dr, clone(cmd.patch));
      return 'Update draft';
    }
    case 'removeDraft':
      delete d.drafts[cmd.draftId];
      return 'Discard draft';
    case 'addProp': {
      const id = cmd.id ?? newId('prop');
      d.props[id] = { id, name: cmd.name.trim() || 'Prop', asset: cmd.asset };
      return `Add prop ${d.props[id].name}`;
    }
    case 'updateProp': {
      const pr = d.props[cmd.propId] ?? fail('Unknown prop.');
      if (cmd.patch.name !== undefined) pr.name = cmd.patch.name.trim() || pr.name;
      if (cmd.patch.asset !== undefined) pr.asset = cmd.patch.asset;
      return 'Edit prop';
    }
    case 'addLocation': {
      const id = cmd.id ?? newId('loc');
      d.locations[id] = { id, name: cmd.name.trim() || 'Location', backgroundAsset: cmd.backgroundAsset };
      return 'Add location';
    }
    case 'setPanelBackdrop': {
      const panel = panelOf(d, cmd.panelId);
      let bg = findLayerWhere(panel.layers, (l) => l.kind === 'background');
      if (!bg) {
        bg = { ...layerBase(newId('ly'), 'Background'), kind: 'background' };
        panel.layers.unshift(bg);
      }
      if (bg.kind !== 'background') return fail('Select a background layer.');
      if (cmd.asset) bg.asset = cmd.asset;
      else delete bg.asset;
      delete bg.crop;
      delete bg.scale;
      delete bg.x;
      delete bg.y;
      bg.visible = true;
      return 'Change panel background';
    }
    case 'setSceneBackdrop': {
      const scene = sceneOf(d, cmd.sceneId);
      if (cmd.backgroundAsset !== null && !d.assets[cmd.backgroundAsset]) fail('Register the backdrop image first.');
      const loc = scene.locationId ? d.locations[scene.locationId] : null;
      const shared = loc ? Object.values(d.scenes).some((x) => x.id !== scene.id && x.locationId === loc.id) : false;
      if (loc && (cmd.scope === 'location' || !shared)) {
        loc.backgroundAsset = cmd.backgroundAsset;
        return shared ? `Change backdrop of ${loc.name}` : 'Change backdrop';
      }
      const id = cmd.newLocationId ?? newId('loc');
      if (d.locations[id]) fail('That location already exists.');
      const name = (cmd.name?.trim() || (loc ? `${loc.name} (${scene.title})` : scene.title)).slice(0, 120);
      d.locations[id] = { id, name, backgroundAsset: cmd.backgroundAsset };
      scene.locationId = id;
      return 'Change backdrop for this scene';
    }
    case 'updateLocation': {
      const loc = d.locations[cmd.locationId] ?? fail('Unknown location.');
      if (cmd.patch.name !== undefined) loc.name = cmd.patch.name.trim() || loc.name;
      if (cmd.patch.backgroundAsset !== undefined) loc.backgroundAsset = cmd.patch.backgroundAsset;
      return 'Edit location';
    }
    case 'upsertStyle':
      d.styles[cmd.style.id] = clone(cmd.style);
      return 'Save lettering style';

    // ---- Continuity ----
    case 'addContinuityEvent': {
      if (cmd.baseRevision !== undefined && cmd.baseRevision !== d.revision) fail('STALE');
      panelOf(d, cmd.panelId);
      const sceneId = d.beats[d.panels[cmd.panelId].beatId].sceneId;
      for (const e of Object.values(d.continuity)) if (e.panelId === cmd.panelId && sameFact(e.fact, cmd.fact)) delete d.continuity[e.id];
      const id = newId('evt');
      d.continuity[id] = { id, sceneId, panelId: cmd.panelId, fact: clone(cmd.fact), value: cmd.value, note: cmd.note };
      return 'Record intentional change';
    }
    case 'removeContinuityEvent':
      if (!d.continuity[cmd.eventId]) fail('That continuity event no longer exists.');
      delete d.continuity[cmd.eventId];
      return 'Remove continuity event';

    // ---- Publishing ----
    case 'drawPageInk': {
      const page = d.printLayouts[cmd.layoutId]?.pages.find(pg => pg.id === cmd.pageId) ?? fail('That page no longer exists.');
      if ((page.ink?.length ?? 0) >= 10000) fail('This page has reached its ink stroke limit.');
      (page.ink ??= []).push(clone(cmd.stroke));
      return 'Draw page ink';
    }
    case 'upsertPrintLayout':
      d.printLayouts[cmd.layout.id] = clone(cmd.layout);
      return 'Edit print layout';
    case 'removePrintLayout':
      delete d.printLayouts[cmd.layoutId];
      return 'Delete print layout';
  }
}

function findLayerByBubble(layers: Layer[], bubbleId: ID): ID | null {
  for (const l of layers) {
    if (l.kind === 'lettering' && l.bubbleId === bubbleId) return l.id;
    if (l.kind === 'group') {
      const hit = findLayerByBubble(l.children, bubbleId);
      if (hit) return hit;
    }
  }
  return null;
}

export function findLayerByInstance(layers: Layer[], instanceId: ID): ID | null {
  for (const l of layers) {
    if (l.kind === 'character' && l.instanceId === instanceId) return l.id;
    if (l.kind === 'group') {
      const hit = findLayerByInstance(l.children, instanceId);
      if (hit) return hit;
    }
  }
  return null;
}

export function unavailableIn(p: Project, sceneId: ID | null, characterId?: ID) {
  const out: { panelId: ID; index: number; reason: string }[] = [];
  const scenes = sceneId ? [sceneId] : Object.keys(p.scenes);
  for (const sid of scenes)
    scenePanels(p, sid).forEach((panel, index) => {
      for (const inst of panel.characters) {
        if (characterId && inst.characterId !== characterId) continue;
        const r = resolveInstance(p, inst, panel.id);
        if (r.artwork.kind === 'unavailable') out.push({ panelId: panel.id, index, reason: r.artwork.reason });
      }
    });
  return out;
}

/** Execute one command. Validates the result and advances the revision by exactly 1 on success. */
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
      return { ok: false, error: e.message === 'STALE' ? 'The document changed since this preview was made. Refresh the preview.' : e.message };
    throw e;
  }
  next = normalizePins(next);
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
  result?: Project;
}

export function previewSceneChange(p: Project, change: { sceneId: ID; characterId: ID; field: LookField; value: string }): ChangePreview {
  const command = { type: 'setSceneDefault' as const, ...change, baseRevision: p.revision };
  const draft = produce(p, (d) => {
    d.scenes[change.sceneId].defaultLooks[change.characterId] = { ...d.scenes[change.sceneId].defaultLooks[change.characterId], [change.field]: change.value };
  });
  const changed: ID[] = [];
  const preserved: { panelId: ID; reason: string }[] = [];
  for (const panel of scenePanels(p, change.sceneId)) {
    const inst = panel.characters.find((c) => c.characterId === change.characterId);
    if (!inst) continue;
    const before = resolveLook(p, inst, panel.id);
    const after = resolveLook(draft, inst, panel.id);
    if (inst.artOverride) preserved.push({ panelId: panel.id, reason: 'Panel-specific art' });
    else if (inst.detachedLayerId) preserved.push({ panelId: panel.id, reason: 'Independent copy' });
    else if (before.look[change.field] !== after.look[change.field]) changed.push(panel.id);
    else if (before.sources[change.field] === 'override') preserved.push({ panelId: panel.id, reason: 'Panel override' });
    else if (before.sources[change.field] === 'continuity') preserved.push({ panelId: panel.id, reason: 'Intentional story change' });
    else preserved.push({ panelId: panel.id, reason: 'Already uses this value' });
  }
  const unavailable = unavailableIn(draft, change.sceneId, change.characterId);
  const res = unavailable.length ? undefined : executeCommand(p, command);
  return { baseRevision: p.revision, command, changed, preserved, unavailable, result: res && res.ok ? res.project : undefined };
}

export interface DeletePreview {
  panelId: ID;
  lines: ScriptLine[];
  events: Project['continuity'][string][];
  downstream: ID[];
  /** Painted, image and shape layers that will be lost. */
  artwork: string[];
}

export function previewDeletePanel(p: Project, panelId: ID): DeletePreview {
  const panel = p.panels[panelId];
  const beat = p.beats[panel.beatId];
  const res = executeCommand(p, { type: 'deletePanel', panelId });
  const artwork: string[] = [];
  const walk = (ls: Layer[]) =>
    ls.forEach((l) => {
      if ((l.kind === 'paint' && Object.keys(l.tiles).length) || l.kind === 'image' || l.kind === 'shape') artwork.push(l.name);
      if (l.kind === 'group') walk(l.children);
    });
  walk(panel.layers);
  return {
    panelId,
    lines: beat.lineIds.map((l) => p.lines[l]),
    events: Object.values(p.continuity).filter((e) => e.panelId === panelId),
    downstream: res.ok ? expectedStateDiff(p, res.project) : [],
    artwork,
  };
}

export interface ContinuityPreview {
  baseRevision: number;
  command: Extract<Command, { type: 'addContinuityEvent' }>;
  affected: ID[];
  result?: Project;
}

export function previewContinuityEvent(p: Project, panelId: ID, fact: ContinuityFact, value: string | null, note = ''): ContinuityPreview {
  const command = { type: 'addContinuityEvent' as const, panelId, fact, value, note, baseRevision: p.revision };
  const res = executeCommand(p, command);
  return { baseRevision: p.revision, command, affected: res.ok ? expectedStateDiff(p, res.project) : [], result: res.ok ? res.project : undefined };
}

export interface ReplacementItem {
  panelId: ID;
  instanceId: ID;
  /** The panel has paint near this placement that may no longer line up. */
  paintWarning: boolean;
}

export interface ReplacementPlan {
  changed: ReplacementItem[];
  excluded: { panelId: ID; instanceId: ID; reason: string }[];
}

/** Which placements a scoped replacement of `lineageId` would change, and which it keeps. */
export function replacementPlan(p: Project, characterId: ID, lineageId: ID, panelIds: ID[]): ReplacementPlan {
  const changed: ReplacementItem[] = [];
  const excluded: ReplacementPlan['excluded'] = [];
  for (const pid of panelIds) {
    const panel = p.panels[pid];
    if (!panel) continue;
    for (const inst of panel.characters) {
      if (inst.characterId !== characterId) continue;
      if (inst.detachedLayerId) {
        excluded.push({ panelId: pid, instanceId: inst.id, reason: 'Independent copy' });
        continue;
      }
      if (inst.artOverride) {
        excluded.push({ panelId: pid, instanceId: inst.id, reason: 'Panel-specific art' });
        continue;
      }
      const shown = resolveInstance(p, inst, pid).variant;
      if (shown?.lineageId !== lineageId) {
        excluded.push({ panelId: pid, instanceId: inst.id, reason: 'Shows a different look (override or story change)' });
        continue;
      }
      const hasPaint = panel.layers.some(function paints(l: Layer): boolean {
        return (l.kind === 'paint' && !l.detachedFrom && Object.keys(l.tiles).length > 0) || (l.kind === 'group' && l.children.some(paints));
      });
      changed.push({ panelId: pid, instanceId: inst.id, paintWarning: hasPaint });
    }
  }
  return { changed, excluded };
}

export function scopePanels(p: Project, scope: { kind: 'panels'; panelIds: ID[] } | { kind: 'scene'; sceneId: ID } | { kind: 'chapter'; chapterId: ID } | { kind: 'project' }): ID[] {
  if (scope.kind === 'panels') return scope.panelIds;
  if (scope.kind === 'scene') return scenePanels(p, scope.sceneId).map((x) => x.id);
  if (scope.kind === 'chapter') return (p.chapters[scope.chapterId]?.sceneIds ?? []).flatMap((s) => scenePanels(p, s).map((x) => x.id));
  return p.chapterOrder.flatMap((c) => p.chapters[c].sceneIds.flatMap((s) => scenePanels(p, s).map((x) => x.id)));
}

/** Whether a draft's target placement still matches what it was requested for. */
export function draftTargetValid(p: Project, draft: Draft): boolean {
  if (!draft.target) return false;
  const panel = p.panels[draft.target.panelId];
  const inst = panel?.characters.find((c) => c.id === draft.target!.instanceId);
  return !!inst && inst.characterId === draft.characterId && instanceFingerprint(inst) === draft.target.fingerprint;
}

export function firstSceneId(p: Project): ID {
  return p.chapters[p.chapterOrder[0]].sceneIds[0];
}

export function locate(p: Project, panelId: ID) {
  return locatePanel(p, panelId);
}
