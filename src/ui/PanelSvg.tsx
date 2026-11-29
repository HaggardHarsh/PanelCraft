import { memo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type { AssetStore, Selection } from '../app/store';
import { INK, PANEL_BORDER } from '../render/canvasExport';
import { FONT_FAMILY, type PanelRenderLayout } from '../render/layout';

export interface DragResult {
  kind: 'character' | 'bubble' | 'prop';
  id: string;
  /** Delta in panel coordinates. */
  dx: number;
  dy: number;
}

interface Props {
  layout: PanelRenderLayout;
  assets: AssetStore;
  label: string;
  /** Interactive editor mode. Omit for reader, thumbnails, and previews. */
  edit?: {
    selection: Selection;
    onSelect: (s: Selection) => void;
    onDragEnd: (d: DragResult) => void;
    onBubbleOpen?: (bubbleId: string) => void;
  };
}

/** Renders a PanelRenderLayout as SVG. The same layout drives the Canvas PNG export. */
export const PanelSvg = memo(function PanelSvg({ layout, assets, label, edit }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ kind: DragResult['kind']; id: string; sx: number; sy: number; dx: number; dy: number } | null>(null);

  const toPanel = (e: { clientX: number; clientY: number }) => {
    const svg = svgRef.current!;
    const m = svg.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };

  const start = (kind: DragResult['kind'], id: string, sel: Selection) => (e: RPointerEvent) => {
    if (!edit) return;
    e.stopPropagation();
    edit.onSelect(sel);
    if (e.button !== 0) return;
    const p = toPanel(e);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setDrag({ kind, id, sx: p.x, sy: p.y, dx: 0, dy: 0 });
  };
  const move = (e: RPointerEvent) => {
    if (!drag) return;
    const p = toPanel(e);
    setDrag({ ...drag, dx: p.x - drag.sx, dy: p.y - drag.sy });
  };
  const end = () => {
    if (!drag || !edit) return;
    if (Math.abs(drag.dx) + Math.abs(drag.dy) > 1) edit.onDragEnd({ kind: drag.kind, id: drag.id, dx: drag.dx, dy: drag.dy });
    setDrag(null);
  };
  const offset = (kind: DragResult['kind'], id: string) =>
    drag && drag.kind === kind && drag.id === id ? `translate(${drag.dx} ${drag.dy})` : undefined;

  const clipId = `clip-${layout.panelId}-${edit ? 'e' : 'r'}`;
  const sel = edit?.selection;

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      role="img"
      aria-label={label}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={() => setDrag(null)}
      onPointerDown={() => edit?.onSelect({ kind: 'panel' })}
    >
      <defs>
        <clipPath id={clipId}>
          <rect width={layout.width} height={layout.height} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <rect width={layout.width} height={layout.height} fill="#2a2430" />
        {layout.images.map((im) => {
          const url = assets.url(im.asset);
          const draggable = im.instanceId ? ['character', im.instanceId] : im.role === 'prop' ? ['prop', 'prop'] : null;
          const imgEl = url ? (
            <image href={url} width={im.width} height={im.height} transform={`matrix(${im.matrix.join(' ')})`} preserveAspectRatio="none" />
          ) : (
            <g transform={`matrix(${im.matrix.join(' ')})`}>
              <rect width={im.width} height={im.height} fill="#fde8e6" stroke="#a8231b" strokeDasharray="8 6" strokeWidth={4} />
            </g>
          );
          return (
            <g key={im.key} transform={draggable ? offset(draggable[0] as DragResult['kind'], draggable[1]) : undefined}>
              {imgEl}
            </g>
          );
        })}
        {layout.missing.map((m) => (
          <g key={m.instanceId} transform={offset('character', m.instanceId)}>
            <rect x={m.x - 90} y={m.y - 260} width={180} height={250} fill="#fde8e6" stroke="#a8231b" strokeWidth={3} strokeDasharray="10 6" />
            <text x={m.x} y={m.y - 140} textAnchor="middle" fontSize={16} fill="#a8231b">
              Artwork unavailable
            </text>
          </g>
        ))}
        {edit &&
          layout.hits.map((h) => {
            const kind = h.kind;
            const selected = (sel?.kind === 'character' && kind === 'character' && sel.id === h.id) || (sel?.kind === 'prop' && kind === 'prop');
            return (
              <rect
                key={`${kind}:${h.id}`}
                x={h.x}
                y={h.y}
                width={h.w}
                height={h.h}
                transform={offset(kind, h.id)}
                fill="transparent"
                stroke={selected ? '#2f6fdf' : 'none'}
                strokeWidth={3}
                strokeDasharray="6 4"
                style={{ cursor: 'move' }}
                onPointerDown={start(kind, h.id, kind === 'prop' ? { kind: 'prop' } : { kind: 'character', id: h.id })}
              />
            );
          })}
        {layout.bubbles.map((b) => {
          const selected = sel?.kind === 'bubble' && sel.id === b.bubbleId;
          return (
            <g
              key={b.bubbleId}
              transform={offset('bubble', b.bubbleId)}
              onPointerDown={edit ? start('bubble', b.bubbleId, { kind: 'bubble', id: b.bubbleId }) : undefined}
              onDoubleClick={() => edit?.onBubbleOpen?.(b.bubbleId)}
              style={edit ? { cursor: 'move' } : undefined}
            >
              {b.tailPath && <path d={b.tailPath} fill="#fff" stroke={INK} strokeWidth={3} strokeLinejoin="round" />}
              <path d={b.bodyPath} fill="#fff" stroke={INK} strokeWidth={3} strokeLinejoin="round" />
              {b.tailPath && <path d={b.tailPath} fill="#fff" />}
              <text fontFamily={FONT_FAMILY} fontWeight={700} fontSize={b.fontSize} fill={INK} textAnchor="middle">
                {b.lines.map((l, i) => (
                  <tspan key={i} x={l.x} y={l.y}>
                    {l.text}
                  </tspan>
                ))}
              </text>
              {edit && b.overflow && (
                <>
                  <rect x={b.x - 4} y={b.y - 4} width={b.w + 8} height={b.h + 8} fill="none" stroke="#a8231b" strokeWidth={4} strokeDasharray="10 6" />
                  <circle cx={b.x + b.w} cy={b.y} r={14} fill="#a8231b" />
                  <text x={b.x + b.w} y={b.y + 6} textAnchor="middle" fill="#fff" fontSize={18} fontWeight={700}>
                    !
                  </text>
                </>
              )}
              {selected && <rect x={b.x - 6} y={b.y - 6} width={b.w + 12} height={b.h + 12} fill="none" stroke="#2f6fdf" strokeWidth={3} strokeDasharray="6 4" />}
            </g>
          );
        })}
      </g>
      <rect
        x={PANEL_BORDER / 2}
        y={PANEL_BORDER / 2}
        width={layout.width - PANEL_BORDER}
        height={layout.height - PANEL_BORDER}
        fill="none"
        stroke={INK}
        strokeWidth={PANEL_BORDER}
        pointerEvents="none"
      />
    </svg>
  );
});
