import { useRef, useState, type PointerEvent } from 'react';
import { useEditor, type EditorStore } from '../app/store';
import type { PageStroke, PrintTemplate, PrintLayout } from '../domain/types';
import { pageSizePx } from '../publish/print';
export function PageInk({ ink = [], template }: { ink?: PageStroke[]; template: PrintTemplate }) {
  const origin = pageSizePx(template).originMm;
  return (
    <svg
      className="page-ink"
      aria-hidden="true"
      viewBox={[-origin, -origin, template.pageW + 2 * origin, template.pageH + 2 * origin].join(' ')}
      preserveAspectRatio="none"
    >
      {ink.map((s, i) => (
        <polyline
          key={i}
          fill="none"
          stroke={s.color}
          strokeWidth={s.width}
          strokeLinecap="round"
          strokeLinejoin="round"
          points={s.points.map((p) => p.x + ',' + p.y).join(' ') + ' ' + (s.points.at(-1)!.x + 0.001) + ',' + s.points.at(-1)!.y}
        />
      ))}
    </svg>
  );
}

export function PagePen({ store, layout, page, inking }: { store: EditorStore; layout: PrintLayout; page: PrintLayout['pages'][number]; inking: boolean }) {
  const tool = useEditor(store, (s) => s.tool);
  const t = layout.template;
  const size = pageSizePx(t);
  const [live, setLive] = useState<PageStroke | null>(null);
  const drag = useRef<{ pointer: number; page: string; stroke: PageStroke } | null>(null);
  const point = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - box.left) / box.width) * (t.pageW + 2 * size.originMm) - size.originMm,
      y: ((e.clientY - box.top) / box.height) * (t.pageH + 2 * size.originMm) - size.originMm,
    };
  };
  const finish = (e: PointerEvent<HTMLDivElement>) => {
    const active = drag.current;
    if (!active || active.pointer !== e.pointerId) return;
    drag.current = null;
    setLive(null);
    if (active.page !== page.id) return;
    store.dispatch({ type: 'drawPageInk', layoutId: layout.id, pageId: page.id, stroke: active.stroke });
  };
  return (
    <>
      <PageInk template={t} ink={live ? [...(page.ink ?? []), live] : page.ink} />
      {inking && (
        <div
          className="page-pen"
          role="application"
          aria-label="Draw page ink"
          onPointerDown={(e) => {
            if (drag.current || e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            const stroke = { color: tool.color, width: Math.min(100, Math.max(0.12, (tool.brush.size * t.pageW) / 800)), points: [point(e)] };
            drag.current = { pointer: e.pointerId, page: page.id, stroke };
            setLive(stroke);
          }}
          onPointerMove={(e) => {
            const active = drag.current;
            if (!active || active.pointer !== e.pointerId || active.stroke.points.length >= 8192) return;
            active.stroke.points.push(point(e));
            setLive({ ...active.stroke });
          }}
          onPointerUp={finish}
          onPointerCancel={() => {
            drag.current = null;
            setLive(null);
          }}
        />
      )}
    </>
  );
}
