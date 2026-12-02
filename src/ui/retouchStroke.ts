import type { EditorStore } from '../app/store';
import type { Layer, Point } from '../domain/types';
import { surfaceFor } from '../draw/ops';
import { retouchSegment, type RetouchSettings } from '../draw/retouch';
import { compositePlan, type AnyCanvas } from '../render/compositor';
import type { RenderPlan } from '../render/plan';
import type { RenderService } from '../render/service';

interface StrokeOptions {
  store: EditorStore;
  renderer: RenderService;
  plan: RenderPlan;
  layer: Extract<Layer, { kind: 'paint' }>;
  pointerId: number;
  preview: HTMLCanvasElement;
  scale: number;
  start: Point;
  settings: RetouchSettings;
}

export function startRetouchStroke({ store, renderer, plan, layer, pointerId, preview, scale, start, settings }: StrokeOptions) {
  const project = store.project;
  const panel = project.panels[plan.panelId];
  const points: Point[] = [];
  const pool: AnyCanvas[] = [];
  let last = start;
  let cancelled = false;
  let ending = false;
  let frame = 0;
  let loaded: Awaited<ReturnType<typeof surfaceFor>> | undefined;
  const ctx = preview.getContext('2d')!;

  function cancel() {
    if (cancelled) return;
    cancelled = true;
    cancelAnimationFrame(frame);
    ctx.clearRect(0, 0, preview.width, preview.height);
  }

  function stillEditable() {
    const s = store.getState();
    return (
      !cancelled &&
      s.panelId === plan.panelId &&
      s.project.panels[plan.panelId] === panel &&
      s.tool.tool === settings.tool &&
      !s.maskEdit &&
      s.selection?.kind === 'layer' &&
      s.selection.layerId === layer.id
    );
  }

  function paint() {
    frame = 0;
    if (!loaded || !points.length || !stillEditable()) return;
    for (const point of points) {
      retouchSegment(loaded.surface, last, point, settings);
      last = point;
    }
    points.length = 0;
    compositePlan(ctx, plan, renderer.resources, { scale, paper: '#ffffff', border: true }, pool, {
      layerId: layer.id,
      canvas: loaded.surface.canvas,
    });
  }

  function schedule() {
    if (loaded && !ending && !cancelled && !frame) frame = requestAnimationFrame(paint);
  }

  const ready = Promise.all([surfaceFor(project, store.assets, plan.panelId, layer.id, 'pixels'), renderer.resources.load(plan)])
    .then(([result]) => {
      if (cancelled) return;
      loaded = result;
      preview.width = Math.max(1, Math.round(plan.width * scale));
      preview.height = Math.max(1, Math.round(plan.height * scale));
      schedule();
    })
    .catch((error) => {
      if (!cancelled) store.toast(error instanceof Error ? error.message : String(error), 'error');
      cancel();
    });

  function move(point: Point) {
    if (ending || cancelled) return;
    const r = settings.radius;
    // Pointer capture can deliver points far beyond the panel during a drag.
    points.push({
      x: Math.max(-r, Math.min(plan.width * project.canvas.density + r, point.x)),
      y: Math.max(-r, Math.min(plan.height * project.canvas.density + r, point.y)),
    });
    schedule();
  }

  async function finish(point: Point) {
    if (ending) return;
    move(point);
    ending = true;
    cancelAnimationFrame(frame);
    try {
      await ready;
      if (!loaded || !stillEditable()) return;
      paint();
      const tiles = await loaded.surface.commit(store.assets, loaded.previous);
      if (!stillEditable() || !Object.keys(tiles).length) return;
      const label = settings.tool === 'warp' ? 'Warp pixels' : 'Smudge pixels';
      store.dispatch({
        type: 'batch',
        label,
        commands: [{ type: 'patchTiles', panelId: plan.panelId, layerId: layer.id, target: 'pixels', tiles }],
      });
    } catch (error) {
      store.toast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      cancel();
    }
  }
  return {
    pointerId,
    move,
    finish,
    cancel,
    get ending() {
      return ending;
    },
  };
}
