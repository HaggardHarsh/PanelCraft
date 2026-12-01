import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Workspace } from '../app/store';

const desktop = matchMedia('(min-width: 1101px)');
const tablet = matchMedia('(min-width: 681px)');
function subscribe(callback: () => void) {
  desktop.addEventListener('change', callback);
  tablet.addEventListener('change', callback);
  return () => {
    desktop.removeEventListener('change', callback);
    tablet.removeEventListener('change', callback);
  };
}
const breakpoint = () => (desktop.matches ? 'desktop' : tablet.matches ? 'tablet' : 'phone');

const layouts = {
  write: { min: [150, 310, 250, 185], labels: ['Story', 'Script', 'Canvas', 'Properties'] },
  draw: { min: [46, 180, 250, 215], labels: ['Tools', 'Cast', 'Canvas', 'Properties'] },
  publish: { min: [155, 240, 205], labels: ['Publishing', 'Preview', 'Settings'] },
  tabletWrite: { min: [310, 250], labels: ['Script', 'Canvas'] },
};

function readShares(key: string, count: number): number[] | null {
  try {
    const values = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (
      Array.isArray(values) &&
      values.length === count &&
      values.every((v) => Number.isFinite(v) && v >= 0) &&
      Math.abs(values.reduce((sum, v) => sum + v, 0) - 1) < 0.0001
    )
      return values;
  } catch {
    /* The default layout also works without browser storage. */
  }
  return null;
}

export function ResizableWorkspace({ workspace, focused, children }: { workspace: Workspace; focused?: boolean; children: ReactNode }) {
  const size = useSyncExternalStore(subscribe, breakpoint);
  const enabled = !focused && (size === 'desktop' || (size === 'tablet' && workspace !== 'draw'));
  const layout = size === 'tablet' && workspace === 'write' ? layouts.tabletWrite : layouts[workspace];
  const storageKey = 'panelcraft.panes.' + workspace + '.' + size;
  const grid = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; widths: number[] } | null>(null);
  const initial = () => readShares(storageKey, layout.min.length);
  const [shares, setShares] = useState(initial);
  const last = useRef(shares);
  const [widths, setWidths] = useState<number[]>([]);

  useLayoutEffect(() => {
    drag.current = null;
    last.current = readShares(storageKey, layout.min.length);
    setShares(last.current);
  }, [storageKey, layout]);

  const measure = () =>
    getComputedStyle(grid.current!)
      .gridTemplateColumns.split(' ')
      .map((value) => parseFloat(value));
  useLayoutEffect(() => {
    if (!enabled) return;
    const update = () => setWidths(measure());
    update();
    const observer = new ResizeObserver(update);
    observer.observe(grid.current!);
    return () => observer.disconnect();
  }, [enabled, shares, layout]);

  const totalMin = layout.min.reduce((sum, value) => sum + value, 0);
  function move(index: number, delta: number, start: number[]) {
    const next = [...start];
    const shift = Math.max(layout.min[index] - start[index], Math.min(delta, start[index + 1] - layout.min[index + 1]));
    next[index] += shift;
    next[index + 1] -= shift;
    const extra = next.reduce((sum, value) => sum + value, 0) - totalMin;
    if (extra <= 0) return;
    last.current = next.map((v, i) => Math.max(0, v - layout.min[i]) / extra);
    setShares(last.current);
  }
  function save() {
    try {
      if (last.current) localStorage.setItem(storageKey, JSON.stringify(last.current));
      else localStorage.removeItem(storageKey);
    } catch {
      /* Layout preferences last for this session when storage is unavailable. */
    }
  }

  // Distribute only the space above the minima so resizing the window preserves usable panes.
  const template =
    enabled && shares?.length === layout.min.length
      ? shares.map((share, i) => `calc(${share * 100}% + ${layout.min[i] - totalMin * share}px)`).join(' ')
      : undefined;

  return (
    <div ref={grid} className={'work ' + workspace} style={{ gridTemplateColumns: template }}>
      {children}
      {enabled &&
        layout.labels.slice(0, -1).map((name, i) => {
          if (workspace === 'draw' && i === 0) return null;
          const label = name + ' / ' + layout.labels[i + 1];
          return (
            <div
              key={label}
              className="pane-divider"
              role="separator"
              tabIndex={0}
              style={{ gridColumn: `${i + 1} / ${i + 2}` }}
              aria-label={label}
              aria-orientation="vertical"
              aria-valuemin={layout.min[i]}
              aria-valuenow={Math.round(widths[i] ?? layout.min[i])}
              aria-valuemax={Math.round((widths[i] ?? layout.min[i]) + Math.max(0, (widths[i + 1] ?? layout.min[i + 1]) - layout.min[i + 1]))}
              aria-valuetext={Math.round(widths[i] ?? layout.min[i]) + ' pixels'}
              title={`Resize ${label}. Drag or use the arrow keys. Double-click to reset the layout.`}
              onPointerDown={(e) => {
                if (e.button !== 0 || drag.current) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = { id: e.pointerId, x: e.clientX, widths: measure() };
              }}
              onPointerMove={(e) => {
                const start = drag.current;
                if (start?.id === e.pointerId) move(i, e.clientX - start.x, start.widths);
              }}
              onLostPointerCapture={() => {
                if (drag.current) save();
                drag.current = null;
              }}
              onDoubleClick={() => {
                last.current = null;
                setShares(null);
                save();
              }}
              onKeyDown={(e) => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter'].includes(e.key)) return;
                e.preventDefault();
                e.stopPropagation();
                if (e.key === 'Enter') {
                  last.current = null;
                  setShares(null);
                } else {
                  const step = e.shiftKey ? 48 : 16;
                  const delta = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : e.key === 'Home' ? -Infinity : Infinity;
                  move(i, delta, measure());
                }
                save();
              }}
            />
          );
        })}
    </div>
  );
}
