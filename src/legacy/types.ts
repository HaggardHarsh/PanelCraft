// FROZEN: v1/v2 resolver, kept only as the migration oracle. Do not edit.
// Canonical PanelCraft document types. No UI, storage, or AI dependencies.

export type ID = string;
/** SHA-256 hex digest of an asset's bytes. */
export type AssetHash = string;

export const SCHEMA_VERSION = 2 as const;

export const SCENE_WIDTH = 800;
export const SCENE_HEIGHT = 600;
export const MAX_PANELS = 24;
export const MAX_CHARACTERS = 2;
export const PANEL_HEIGHT_MIN = 400;
export const PANEL_HEIGHT_MAX = 1200;
export const GAP_MIN = 24;
export const GAP_MAX = 160;
export const POSITION_MIN = -400;
export const POSITION_MAX = 1200;
export const SCALE_MIN = 0.25;
export const SCALE_MAX = 3;

export type Framing = 'wide' | 'medium' | 'close';
export type Facing = 'left' | 'right';
export type LookField = 'outfit' | 'pose' | 'expression';

export interface Look {
  outfit: string;
  pose: string;
  expression: string;
}

export interface Point {
  x: number;
  y: number;
}

export type AssetRole = 'background' | 'prop' | 'head' | 'body' | 'complete' | 'element';

export interface AssetAnchors {
  /** Body/complete: point where feet touch the ground. */
  feet?: Point;
  /** Body: where the head's neck anchor attaches. Head: the neck point. */
  neck?: Point;
  /** Body/complete: where a held prop is placed. */
  hand?: Point;
}

export interface AssetMeta {
  hash: AssetHash;
  role: AssetRole;
  mime: string;
  width: number;
  height: number;
  name: string;
  provenance: string;
  /** Artwork drawn facing this direction. */
  facing?: Facing;
  anchors: AssetAnchors;
}

export interface CharacterArt {
  /** expression -> head asset */
  heads: Record<string, AssetHash>;
  /** `${outfit}/${pose}` -> body asset */
  bodies: Record<string, AssetHash>;
  /** `${outfit}/${pose}/${expression}` -> complete character asset */
  complete: Record<string, AssetHash>;
}

export interface Character {
  id: ID;
  name: string;
  notes: string;
  defaultLook: Look;
  variants: { outfits: string[]; poses: string[]; expressions: string[] };
  art: CharacterArt;
}

export type ScriptLine =
  | { id: ID; kind: 'dialogue'; speakerId: ID; text: string }
  | { id: ID; kind: 'direction'; text: string };

export interface Beat {
  id: ID;
  lineIds: ID[];
  panelId: ID;
}

export interface CharacterInstance {
  id: ID;
  characterId: ID;
  /** Feet position in scene coordinates. */
  x: number;
  y: number;
  scale: number;
  facing: Facing;
  overrides: Partial<Look>;
}

export interface Bubble {
  id: ID;
  lineId: ID;
  /** Top-left in panel coordinates (800 wide, panel height tall). */
  x: number;
  y: number;
  width: number;
}

/** `undefined` holder means "follow the story"; `null` means explicitly unheld. */
export interface PropPlacement {
  visible: boolean;
  holderOverride?: ID | null;
  /** Position in scene coordinates when unheld. */
  x: number;
  y: number;
  scale: number;
}

/** A reusable artwork element (drawn, uploaded, or AI-generated) placed in a panel. */
export interface ElementInstance {
  id: ID;
  asset: AssetHash;
  name: string;
  /** Centre in scene coordinates. 1 asset pixel = 1 scene unit at scale 1. */
  x: number;
  y: number;
  scale: number;
  /** Degrees, clockwise. */
  rotation: number;
  flipX: boolean;
  opacity: number;
  hidden: boolean;
  locked: boolean;
  /** Drawn above characters and the prop when true, behind them otherwise. */
  front: boolean;
}

export interface Panel {
  id: ID;
  beatId: ID;
  framing: Framing;
  height: number;
  gap: number;
  characters: CharacterInstance[];
  prop: PropPlacement;
  /** Element layers, bottom to top within their front/back group. */
  elements: ElementInstance[];
  bubbles: Bubble[];
}

export type ContinuityFact = { kind: 'outfit'; characterId: ID } | { kind: 'propHolder' };

export interface ContinuityEvent {
  id: ID;
  /** Event applies immediately before this panel. */
  panelId: ID;
  fact: ContinuityFact;
  /** Outfit name, or holder character ID / null for unheld. */
  value: string | null;
  note: string;
}

export interface Scene {
  backgroundAsset: AssetHash | null;
  propAsset: AssetHash | null;
  propName: string;
  beatIds: ID[];
  defaultLooks: Record<ID, Partial<Look>>;
  initialPropHolder: ID | null;
}

export interface Project {
  schemaVersion: typeof SCHEMA_VERSION;
  id: ID;
  title: string;
  revision: number;
  scene: Scene;
  characters: Record<ID, Character>;
  beats: Record<ID, Beat>;
  lines: Record<ID, ScriptLine>;
  panels: Record<ID, Panel>;
  continuity: Record<ID, ContinuityEvent>;
  assets: Record<AssetHash, AssetMeta>;
}

export const bodyKey = (outfit: string, pose: string) => `${outfit}/${pose}`;
export const completeKey = (l: Look) => `${l.outfit}/${l.pose}/${l.expression}`;
