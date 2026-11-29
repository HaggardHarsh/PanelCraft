import { useMemo } from 'react';
import { panelOrder, resolvePanel } from '../domain/resolve';
import type { ID, Project } from '../domain/types';
import { buildRenderLayout, canvasMetrics, pacingFlags, type PacingFlag, type PanelRenderLayout, type TextMetrics } from '../render/layout';

let metrics: TextMetrics | null = null;
const getMetrics = () => (metrics ??= canvasMetrics());

const cache = new WeakMap<object, PanelRenderLayout>();

export function layoutFor(project: Project, panelId: ID): PanelRenderLayout {
  const r = resolvePanel(project, panelId);
  return buildRenderLayout(r, project, getMetrics());
}

/** Layouts for every panel in reading order, cached per project revision. */
export function computeLayouts(project: Project): PanelRenderLayout[] {
  const hit = cache.get(project);
  if (hit) return hit as unknown as PanelRenderLayout[];
  const all = panelOrder(project).map((p) => layoutFor(project, p.id));
  cache.set(project, all as unknown as PanelRenderLayout);
  return all;
}

export function useLayouts(project: Project) {
  return useMemo(() => {
    const list = computeLayouts(project);
    const byId = new Map(list.map((l) => [l.panelId, l]));
    const flags = new Map<ID, PacingFlag[]>(list.map((l) => [l.panelId, pacingFlags(l)]));
    return { list, byId, flags };
  }, [project]);
}
