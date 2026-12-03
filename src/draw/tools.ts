export type ToolId =
  | 'move'
  | 'brush'
  | 'warp'
  | 'smudge'
  | 'eraser'
  | 'eyedropper'
  | 'fill'
  | 'gradient'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'marquee-rect'
  | 'marquee-ellipse'
  | 'lasso'
  | 'wand'
  | 'tone'
  | 'hand'
  | 'zoom'
  | 'balloon';

export type BrushKind = 'pencil' | 'ink' | 'soft' | 'textured';

export interface BrushSettings {
  kind: BrushKind;
  /** Diameter in panel units. */
  size: number;
  /** Spacing between dabs as a fraction of the diameter. */
  spacing: number;
  /** Per-dab opacity. */
  flow: number;
  /** Stroke opacity ceiling. */
  opacity: number;
  hardness: number;
  /** 0 = none … 1 = heavy lag smoothing. */
  smoothing: number;
  /** Pressure → size/opacity response exponent (1 = linear). */
  pressureCurve: number;
  pressureSize: boolean;
  pressureOpacity: boolean;
}

export interface BrushPreset extends BrushSettings {
  id: string;
  name: string;
}

export const BRUSH_PRESETS: BrushPreset[] = [
  { id: 'pencil', name: 'Pencil', kind: 'pencil', size: 3, spacing: 0.15, flow: 0.55, opacity: 0.9, hardness: 0.85, smoothing: 0.15, pressureCurve: 1.2, pressureSize: true, pressureOpacity: true },
  { id: 'ink', name: 'Ink pen', kind: 'ink', size: 5, spacing: 0.08, flow: 1, opacity: 1, hardness: 1, smoothing: 0.45, pressureCurve: 1.6, pressureSize: true, pressureOpacity: false },
  { id: 'brush-ink', name: 'Brush ink', kind: 'ink', size: 12, spacing: 0.06, flow: 1, opacity: 1, hardness: 0.95, smoothing: 0.55, pressureCurve: 2, pressureSize: true, pressureOpacity: false },
  { id: 'soft', name: 'Soft airbrush', kind: 'soft', size: 60, spacing: 0.12, flow: 0.08, opacity: 1, hardness: 0, smoothing: 0.2, pressureCurve: 1, pressureSize: false, pressureOpacity: true },
  { id: 'textured', name: 'Dry brush', kind: 'textured', size: 24, spacing: 0.18, flow: 0.6, opacity: 1, hardness: 0.6, smoothing: 0.3, pressureCurve: 1.3, pressureSize: true, pressureOpacity: true },
  { id: 'marker', name: 'Flat marker', kind: 'ink', size: 20, spacing: 0.1, flow: 0.35, opacity: 0.6, hardness: 0.9, smoothing: 0.3, pressureCurve: 1, pressureSize: false, pressureOpacity: false },
];

export type SelectionMode = 'replace' | 'add' | 'subtract' | 'intersect';

export interface ToolState {
  tool: ToolId;
  color: string;
  secondary: string;
  brush: BrushSettings;
  presetId: string | null;
  eraserSize: number;
  retouchSize: number;
  retouchStrength: number;
  selectionMode: SelectionMode;
  wandTolerance: number;
  wandSampleAll: boolean;
  wandContiguous: boolean;
  fillTolerance: number;
  fillSampleAll: boolean;
  shapeFill: boolean;
  shapeStroke: boolean;
  strokeWidth: number;
  toneSpacing: number;
  toneAngle: number;
  gradientKind: 'linear' | 'radial';
  showGuides: boolean;
  snapGuides: boolean;
  /** What a click on empty canvas adds with the Text tool. */
  letterKind: 'caption' | 'speech' | 'sfx';
}

export const DEFAULT_TOOLS: ToolState = {
  tool: 'move',
  color: '#1d1a24',
  secondary: '#ffffff',
  brush: { ...BRUSH_PRESETS[1] },
  presetId: 'ink',
  eraserSize: 24,
  retouchSize: 64,
  retouchStrength: 0.7,
  selectionMode: 'replace',
  wandTolerance: 32,
  wandSampleAll: false,
  wandContiguous: true,
  fillTolerance: 24,
  fillSampleAll: true,
  shapeFill: false,
  shapeStroke: true,
  strokeWidth: 4,
  toneSpacing: 8,
  toneAngle: 45,
  gradientKind: 'linear',
  showGuides: true,
  snapGuides: true,
  letterKind: 'caption',
};

export const TOOL_LIST: { id: ToolId; label: string; key: string; group: string }[] = [
  { id: 'move', label: 'Move / select', key: 'v', group: 'select' },
  { id: 'marquee-rect', label: 'Rectangle marquee', key: 'm', group: 'select' },
  { id: 'marquee-ellipse', label: 'Ellipse marquee', key: 'shift+m', group: 'select' },
  { id: 'lasso', label: 'Polygon lasso', key: 'l', group: 'select' },
  { id: 'wand', label: 'Magic wand', key: 'w', group: 'select' },
  { id: 'brush', label: 'Brush', key: 'b', group: 'paint' },
  { id: 'warp', label: 'Warp push', key: 'r', group: 'paint' },
  { id: 'smudge', label: 'Smudge', key: 's', group: 'paint' },
  { id: 'eraser', label: 'Eraser', key: 'e', group: 'paint' },
  { id: 'fill', label: 'Bucket fill', key: 'g', group: 'paint' },
  { id: 'gradient', label: 'Gradient', key: 'shift+g', group: 'paint' },
  { id: 'tone', label: 'Screentone', key: 't', group: 'paint' },
  { id: 'eyedropper', label: 'Eyedropper', key: 'i', group: 'paint' },
  { id: 'rect', label: 'Rectangle shape', key: 'u', group: 'shape' },
  { id: 'ellipse', label: 'Ellipse shape', key: 'shift+u', group: 'shape' },
  { id: 'line', label: 'Line', key: 'shift+l', group: 'shape' },
  { id: 'balloon', label: 'Text and balloons', key: 'k', group: 'shape' },
  { id: 'hand', label: 'Pan', key: 'h', group: 'view' },
  { id: 'zoom', label: 'Zoom', key: 'z', group: 'view' },
];

export const PAINT_TOOLS: ToolId[] = ['brush', 'warp', 'smudge', 'eraser', 'fill', 'gradient', 'tone'];
export const SELECTION_TOOLS: ToolId[] = ['marquee-rect', 'marquee-ellipse', 'lasso', 'wand'];
export const SHAPE_TOOLS: ToolId[] = ['rect', 'ellipse', 'line'];

export function pressureResponse(p: number, curve: number) {
  return Math.max(0.05, Math.min(1, p)) ** curve;
}
