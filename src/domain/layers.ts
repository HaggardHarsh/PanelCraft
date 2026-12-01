import type { Draft } from 'immer';
import { layerBase, PANEL_WIDTH, type AssetMeta, type ID, type Layer } from './types';

/** Deep copy that also works on Immer drafts. */
export const clone = <T,>(x: T): T => (x === undefined ? x : JSON.parse(JSON.stringify(x)));

export interface LayerLocation {
  layer: Layer;
  siblings: Layer[];
  index: number;
  parentId: ID | null;
}

export function findLayer(layers: Layer[], id: ID, parentId: ID | null = null): LayerLocation | null {
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i];
    if (l.id === id) return { layer: l, siblings: layers, index: i, parentId };
    if (l.kind === 'group') {
      const hit = findLayer(l.children, id, l.id);
      if (hit) return hit;
    }
  }
  return null;
}

export function findLayerDraft(layers: Draft<Layer>[], id: ID): { layer: Draft<Layer>; siblings: Draft<Layer>[]; index: number } | null {
  const hit = findLayer(layers as Layer[], id);
  return hit as never;
}

export function findLayerWhere(layers: Layer[], pred: (l: Layer) => boolean): Layer | null {
  for (const l of layers) {
    if (pred(l)) return l;
    if (l.kind === 'group') {
      const hit = findLayerWhere(l.children, pred);
      if (hit) return hit;
    }
  }
  return null;
}

export function containsLayer(root: Layer, id: ID): boolean {
  if (root.id === id) return true;
  return root.kind === 'group' && root.children.some((c) => containsLayer(c, id));
}

/** Index at the top level just below the first lettering layer, so new art goes under balloons. */
export function artInsertIndex(layers: Layer[]): number {
  const i = layers.findIndex((l) => l.kind === 'lettering');
  return i < 0 ? layers.length : i;
}

export function allLayerIds(layers: Layer[], out: ID[] = []): ID[] {
  for (const l of layers) {
    out.push(l.id);
    if (l.kind === 'group') allLayerIds(l.children, out);
  }
  return out;
}

/** Deep copy with fresh layer IDs (and remapped references through `remap`). */
export function cloneLayers(layers: Layer[], newId: (p: string) => ID, remap: (l: Layer) => Layer = (l) => l): Layer[] {
  return layers.map((l) => {
    const copy = remap({ ...clone(l), id: newId('ly') });
    if (copy.kind === 'group') return { ...copy, children: cloneLayers(copy.children, newId, remap) };
    return copy;
  });
}

export const paintLayer = (id: ID, name: string): Layer => ({ ...layerBase(id, name), kind: 'paint', tiles: {}, detachedFrom: null });
export const groupLayer = (id: ID, name: string, children: Layer[] = []): Layer => ({ ...layerBase(id, name), kind: 'group', children, collapsed: false, blend: 'normal' });

export function panelImageLayer(id: ID, asset: AssetMeta, panelHeight: number, offset = 0): Extract<Layer, { kind: 'image' }> {
  const scale = Math.min(1, 400 / asset.width, Math.min(400, panelHeight) / asset.height);
  return { ...layerBase(id, asset.name), kind: 'image', asset: asset.hash, space: 'panel',
    x: PANEL_WIDTH / 2 + offset, y: panelHeight / 2 + offset, scale, rotation: 0, flipX: false };
}
