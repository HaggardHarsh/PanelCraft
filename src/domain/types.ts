// Canonical PanelCraft Studio document (schema v4). No UI, storage, or AI dependencies.

export type ID = string;
/** SHA-256 hex digest of a blob's bytes. */
export type AssetHash = string;

export const SCHEMA_VERSION = 4 as const;

/** Panel space: 800 units wide, panel.height units tall. */
export const PANEL_WIDTH = 800;
/** Staging space for characters, props and backgrounds; mapped into the panel by the camera. */
export const SCENE_WIDTH = 800;
export const SCENE_HEIGHT = 600;
export const TILE_SIZE = 256;
export const MAX_RASTER_PX = 8192;
export const DEFAULT_DENSITY = 2;

export const MAX_PANELS_PER_SCENE = 60;
export const MAX_PANELS = 1000;
export const MAX_CHARACTERS = 64;
export const MAX_INSTANCES_PER_PANEL = 12;
export const PANEL_HEIGHT_MIN = 400;
export const PANEL_HEIGHT_MAX = 1200;
export const GAP_MIN = 24;
export const GAP_MAX = 160;
export const POSITION_MIN = -400;
export const POSITION_MAX = 1600;
export const SCALE_MIN = 0.1;
export const SCALE_MAX = 4;

export type Framing = 'wide' | 'medium' | 'close';
export type Facing = 'left' | 'right';
export type LookField = 'outfit' | 'pose' | 'expression' | 'view';
export const LOOK_FIELDS: LookField[] = ['outfit', 'pose', 'expression', 'view'];

export interface Look {
  outfit: string;
  pose: string;
  expression: string;
  view: string;
}

export interface Point {
  x: number;
  y: number;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// ---------- Assets ----------

export type AssetRole = 'background' | 'prop' | 'head' | 'body' | 'figure' | 'image' | 'reference' | 'draft' | 'mask' | 'thumbnail';
export type AssetMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/svg+xml';

export interface AssetAnchors {
  feet?: Point;
  neck?: Point;
  hand?: Point;
}

export interface AssetMeta {
  hash: AssetHash;
  role: AssetRole;
  mime: AssetMime;
  width: number;
  height: number;
  name: string;
  provenance: string;
  facing?: Facing;
  anchors: AssetAnchors;
  /** Licence record for catalog artwork, copied into the project so it travels with the art. */
  license?: AssetLicense;
}

export interface AssetLicense {
  catalogEntryId: string;
  catalogVersion: string;
  sourceId: string;
  title: string;
  creator: string;
  creatorUrl: string | null;
  sourceUrl: string;
  license: 'CC0-1.0' | 'CC-BY-3.0' | 'CC-BY-4.0' | 'CC-BY-SA-3.0' | 'CC-BY-SA-4.0' | 'public-domain';
  licenseUrl: string;
  attributionText: string | null;
  modifications: string;
}

// ---------- Story ----------

export interface Chapter {
  id: ID;
  title: string;
  sceneIds: ID[];
}

export interface Location {
  id: ID;
  name: string;
  backgroundAsset: AssetHash | null;
}

export interface Prop {
  id: ID;
  name: string;
  asset: AssetHash | null;
}

export interface Scene {
  excerpts?: Record<ID, string>;
  id: ID;
  chapterId: ID;
  title: string;
  locationId: ID | null;
  beatIds: ID[];
  /** Scene-level default looks per character. */
  defaultLooks: Record<ID, Partial<Look>>;
  /** Expected holder of each tracked prop at the start of the scene. */
  initialProps: Record<ID, ID | null>;
}

export type LineKind = 'dialogue' | 'direction' | 'caption' | 'sfx';
export type ScriptLine =
  | { id: ID; kind: 'dialogue'; speakerId: ID; text: string }
  | { id: ID; kind: 'direction' | 'caption' | 'sfx'; text: string };

export interface Beat {
  adaptation?: { excerptId: ID; source: string; setting: string; direction: string };
  id: ID;
  sceneId: ID;
  lineIds: ID[];
  panelId: ID;
}

// ---------- Characters ----------

export interface Character {
  id: ID;
  name: string;
  notes: string;
  /** Traits to carry forward, e.g. "scar under the left eye". */
  traits: string[];
  swatches: string[];
  defaultLook: Look;
  /** Lineage placed by default from the Cast drawer. */
  defaultLineage: ID | null;
  /** Reference versions in display order (current versions only). */
  referenceIds: ID[];
  createdAt: number;
}

/** Editable copy of drawn source layers, kept alongside a rendered reference or variant. */
export interface LayerSnapshot {
  layers: Layer[];
  /** Panel-unit rectangle the snapshot was cut from. */
  bounds: Rect;
  density: number;
}

export interface ReferenceVersion {
  id: ID;
  characterId: ID;
  view: string;
  name: string;
  asset: AssetHash;
  snapshot: LayerSnapshot | null;
  supersedes: ID | null;
  createdAt: number;
}

export type VariantArt =
  | { kind: 'modular'; head: AssetHash; body: AssetHash }
  | { kind: 'figure'; asset: AssetHash; feet: Point; hand?: Point; neck?: Point; /** Scene units per image pixel, so large art stands at figure height. Absent = 1. */ unit?: number };

export interface Provenance {
  kind: 'builtin' | 'drawn' | 'uploaded' | 'ai' | 'painted-over' | 'migrated';
  note?: string;
  jobId?: string;
  model?: string;
  sourceIds?: ID[];
}

export interface VariantVersion {
  id: ID;
  characterId: ID;
  /** Stable identity of the variant slot across versions. */
  lineageId: ID;
  version: number;
  name: string;
  look: Look;
  art: VariantArt;
  snapshot: LayerSnapshot | null;
  provenance: Provenance;
  /** Panel-specific versions ("Use in this panel") are hidden from the library. */
  panelOnly: ID | null;
  supersedes: ID | null;
  createdAt: number;
}

export type JointName =
  | 'head'
  | 'neck'
  | 'lShoulder'
  | 'rShoulder'
  | 'lElbow'
  | 'rElbow'
  | 'lWrist'
  | 'rWrist'
  | 'lHip'
  | 'rHip'
  | 'lKnee'
  | 'rKnee'
  | 'lAnkle'
  | 'rAnkle';

export interface PoseGuide {
  preset: string;
  view: string;
  framing: Framing;
  /** Normalized 0..1 coordinates in a 1:2 portrait frame. */
  joints: Record<JointName, Point>;
}

export type VariationMode = 'pose' | 'feature' | 'combine' | 'generate';

export interface DraftRequest {
  mode: VariationMode;
  prompt: string;
  preserveTraits: string[];
  changeTraits: string[];
  look: Look;
  pose: PoseGuide | null;
  maskAsset: AssetHash | null;
  /** The image the mask applies to (feature edits). */
  sourceAsset: AssetHash | null;
}

export interface Draft {
  id: ID;
  characterId: ID | null;
  sourceVariantId: ID | null;
  sourceReferenceIds: ID[];
  inputAssets: AssetHash[];
  request: DraftRequest;
  provider: { name: string; model: string; jobId: string; capabilityNote?: string } | null;
  resultAsset: AssetHash | null;
  /** Alternatives from the same request (resultAsset is the chosen one). Absent on older drafts. */
  candidates?: AssetHash[];
  status: 'pending' | 'ready' | 'failed' | 'discarded';
  error: string | null;
  /** Panel placement the draft was requested for, with a fingerprint of its state at request time. */
  target: { panelId: ID; instanceId: ID; fingerprint: string } | null;
  createdAt: number;
}

// ---------- Panels and layers ----------

export interface CharacterInstance {
  id: ID;
  characterId: ID;
  /** Feet position in scene coordinates. */
  x: number;
  y: number;
  scale: number;
  facing: Facing;
  /** Optional crop of the variant art, normalized 0..1. */
  crop: Rect | null;
  overrides: Partial<Look>;
  /** Explicit art choice for this panel; wins over look resolution. */
  artOverride: ID | null;
  /** Version pinned per lineage the first time this placement resolves to it. */
  pins: Record<ID, ID>;
  /** Paint layer that replaced this placement via "Edit as independent copy". */
  detachedLayerId: ID | null;
}

export interface PropPlacement {
  visible: boolean;
  /** undefined: follow the story; null: explicitly unheld. */
  holderOverride?: ID | null;
  x: number;
  y: number;
  scale: number;
}

export type BubbleKind = 'speech' | 'thought' | 'whisper' | 'shout' | 'caption' | 'sfx';

export interface Bubble {
  id: ID;
  lineId: ID;
  kind: BubbleKind;
  styleId: ID | null;
  /** Top-left in panel units. */
  x: number;
  y: number;
  width: number;
  /** Manual tail tip in panel units; null = aim at the speaker. */
  tail: Point | null;
  rotation: number;
}

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'hard-light'
  | 'soft-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';
export const BLEND_MODES: BlendMode[] = [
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
];

export type Tiles = Record<string, AssetHash>;

export interface RasterMask {
  tiles: Tiles;
  /** Alpha of untiled areas: 255 reveals, 0 hides. */
  fill: 0 | 255;
  enabled: boolean;
}

export interface Effects {
  stroke: { enabled: boolean; size: number; color: string } | null;
  shadow: { enabled: boolean; dx: number; dy: number; blur: number; color: string; opacity: number } | null;
  blur: { enabled: boolean; radius: number } | null;
}

export type Adjustment =
  | { type: 'brightnessContrast'; brightness: number; contrast: number }
  | { type: 'levels'; inBlack: number; inWhite: number; gamma: number; outBlack: number; outWhite: number }
  | { type: 'curves'; points: [number, number][] }
  | { type: 'hueSaturation'; hue: number; saturation: number; lightness: number };

export interface ShapeData {
  type: 'rect' | 'ellipse' | 'line' | 'polygon';
  /** Panel units. rect/ellipse: two corners; line: two points; polygon: vertices. */
  points: Point[];
  fill: string | null;
  stroke: string | null;
  strokeWidth: number;
  radius: number;
}

interface LayerBase {
  id: ID;
  name: string;
  visible: boolean;
  locked: boolean;
  alphaLock: boolean;
  opacity: number;
  blend: BlendMode;
  /** Clip to the nearest non-clipping layer below in the same group. */
  clip: boolean;
  mask: RasterMask | null;
  effects: Effects;
}

export type Layer =
  | (LayerBase & { kind: 'background'; asset?: AssetHash; scale?: number; x?: number; y?: number; crop?: Rect | null })
  | (LayerBase & { kind: 'character'; instanceId: ID })
  | (LayerBase & { kind: 'prop'; propId: ID })
  | (LayerBase & { kind: 'lettering'; bubbleId: ID })
  | (LayerBase & { kind: 'paint'; tiles: Tiles; detachedFrom: ID | null })
  | (LayerBase & {
      kind: 'image';
      asset: AssetHash;
      /** 'scene' images move with the camera; 'panel' images are fixed to the panel. */
      space: 'scene' | 'panel';
      x: number;
      y: number;
      scale: number;
      rotation: number;
      flipX: boolean;
      crop?: Rect | null;
    })
  | (LayerBase & { kind: 'shape'; shape: ShapeData })
  | (LayerBase & { kind: 'adjustment'; adjust: Adjustment })
  | (LayerBase & { kind: 'group'; children: Layer[]; collapsed: boolean });

export type LayerKind = Layer['kind'];

export interface Panel {
  id: ID;
  beatId: ID;
  framing: Framing;
  height: number;
  gap: number;
  characters: CharacterInstance[];
  props: Record<ID, PropPlacement>;
  bubbles: Bubble[];
  /** Layer stack, bottom to top. */
  layers: Layer[];
}

// ---------- Continuity, lettering styles, print ----------

export type ContinuityFact = { kind: 'outfit'; characterId: ID } | { kind: 'propHolder'; propId: ID };

export interface ContinuityEvent {
  id: ID;
  sceneId: ID;
  /** Applies immediately before this panel, until superseded within the scene. */
  panelId: ID;
  fact: ContinuityFact;
  value: string | null;
  note: string;
}

export interface LetterStyle {
  id: ID;
  name: string;
  font: string;
  size: number;
  weight: number;
  italic: boolean;
  uppercase: boolean;
  color: string;
  /** Box colour; an `#rrggbb00` value means no box. */
  fill: string;
  outline: string;
  /** Corner radius in panel units for caption and speech boxes; absent = the kind's default. */
  radius?: number;
  /** Outline width in panel units (0 = no outline); absent = the kind's default. */
  border?: number;
}

export interface PrintTemplate {
  /** Trim size in millimetres. */
  pageW: number;
  pageH: number;
  margin: number;
  gutter: number;
  bleed: number;
  ppi: number;
  cropMarks: boolean;
}

export interface PrintSlot {
  id: ID;
  panelId: ID;
  /** Millimetres from the trim box's top-left. */
  x: number;
  y: number;
  w: number;
  h: number;
  fit: 'cover' | 'contain';
}

export type ReadingDirection = 'ltr' | 'rtl';
export interface PageStroke { color: string; width: number; points: Point[] }

export interface PrintLayout {
  id: ID;
  name: string;
  chapterId: ID;
  template: PrintTemplate;
  /** Slots are stored in reading order; right-to-left only changes auto-layout and numbering. */
  pages: { id: ID; slots: PrintSlot[]; ink?: PageStroke[] }[];
  reading: ReadingDirection;
}

/** Publishing format chosen at New Comic and saved with the project (versioned). */
export interface OutputProfile {
  version: 1;
  presetId: string;
  label: string;
  format: 'paged' | 'vertical';
  reading: ReadingDirection;
  /** Paged comics: the print template new page layouts start from. */
  page: PrintTemplate | null;
  /** Export destination: vertical strips (width / max slice height) or print pages. */
  export: { kind: 'strips'; width: number; maxSliceHeight: number; maxFileBytes?: number; destination: string } | { kind: 'print'; format: 'pdf' | 'png'; destination: string };
}

export interface Project {
  schemaVersion: typeof SCHEMA_VERSION;
  id: ID;
  title: string;
  revision: number;
  canvas: { density: number };
  output: OutputProfile;
  chapterOrder: ID[];
  chapters: Record<ID, Chapter>;
  scenes: Record<ID, Scene>;
  beats: Record<ID, Beat>;
  lines: Record<ID, ScriptLine>;
  panels: Record<ID, Panel>;
  characters: Record<ID, Character>;
  references: Record<ID, ReferenceVersion>;
  variants: Record<ID, VariantVersion>;
  drafts: Record<ID, Draft>;
  props: Record<ID, Prop>;
  locations: Record<ID, Location>;
  continuity: Record<ID, ContinuityEvent>;
  styles: Record<ID, LetterStyle>;
  printLayouts: Record<ID, PrintLayout>;
  assets: Record<AssetHash, AssetMeta>;
}

export const emptyEffects = (): Effects => ({ stroke: null, shadow: null, blur: null });

export function layerBase(id: ID, name: string): LayerBase {
  return { id, name, visible: true, locked: false, alphaLock: false, opacity: 1, blend: 'normal', clip: false, mask: null, effects: emptyEffects() };
}

export const lookKey = (l: Look) => `${l.outfit}|${l.pose}|${l.expression}|${l.view}`;
export const tileKey = (tx: number, ty: number) => `${tx},${ty}`;
export const parseTileKey = (k: string): [number, number] => {
  const [a, b] = k.split(',');
  return [Number(a), Number(b)];
};

/** Raster surface size in pixels for a panel. */
export function rasterSize(p: Pick<Project, 'canvas'>, panel: Pick<Panel, 'height'>) {
  return { w: Math.round(PANEL_WIDTH * p.canvas.density), h: Math.round(panel.height * p.canvas.density) };
}
