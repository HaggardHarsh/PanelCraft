import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { AssetStore } from '../app/store';
import type { ID, Project } from '../domain/types';
import { buildRenderPlan } from '../render/plan';
import { metrics, type RenderService } from '../render/service';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]';

function tabStops(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (item) => item.tabIndex >= 0 && item.getClientRects().length > 0 && !item.closest('[inert]'),
  );
}

/** Accessible dialog: moves focus in, traps Tab, closes on Escape, restores focus on close. */
export function Modal(props: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'normal' | 'wide' | 'full' | 'drawer';
  id?: string;
  label?: string;
  fallbackFocus?: () => HTMLElement | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const el = ref.current!;
    const stops = tabStops(el);
    (stops.find((item) => item.closest('.body')) ?? stops[0])?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose.current();
      } else if (e.key === 'Tab') {
        const items = tabStops(el);
        if (!items.length) return;
        const i = items.indexOf(document.activeElement as HTMLElement);
        if (e.shiftKey && i <= 0) {
          e.preventDefault();
          items[items.length - 1].focus();
        } else if (!e.shiftKey && i === items.length - 1) {
          e.preventDefault();
          items[0].focus();
        }
      }
    };
    el.addEventListener('keydown', onKey);
    return () => {
      el.removeEventListener('keydown', onKey);
      if (opener?.isConnected && opener !== document.body && !opener.closest('[inert]')) opener.focus();
      else (props.fallbackFocus?.() ?? document.querySelector<HTMLElement>('h1'))?.focus();
    };
  }, []);
  return (
    <div className={props.size === 'drawer' ? 'backdrop project-backdrop' : 'backdrop'} onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div
        ref={ref}
        id={props.id}
        className={`dialog ${props.size ?? 'normal'}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-label={props.label}
      >
        <header>
          <h2 id={titleId}>{props.title}</h2>
          <span className="spacer" />
          <button className="btn ghost icon sm" onClick={props.onClose} aria-label="Close dialog">
            ✕
          </button>
        </header>
        <div className="body">{props.children}</div>
        {props.footer && <footer>{props.footer}</footer>}
      </div>
    </div>
  );
}

/** Render cache for panel thumbnails, keyed by panel object identity (immutable documents). */
const thumbCache = new WeakMap<object, Map<number, { signature: string; blob: Blob }>>();

export function usePanelImage(project: Project, panelId: ID | null, renderer: RenderService, width: number): string | null {
  const panel = panelId ? project.panels[panelId] : null;
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!panel || !panelId) {
      setBlob(null);
      return;
    }
    let alive = true;
    const plan = buildRenderPlan(project, panelId, metrics());
    // A scene or script edit can change the rendered image while keeping the panel object.
    const signature = JSON.stringify(plan);
    const hit = thumbCache.get(panel)?.get(width);
    if (hit?.signature === signature) {
      setBlob(hit.blob);
      return;
    }
    renderer
      .render(plan, { scale: width / plan.width, paper: '#ffffff', border: true })
      .then(async (bitmap) => {
        if (!alive) {
          bitmap.close();
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
        bitmap.close();
        const result = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85));
        if (!alive || !result) return;
        const sizes = thumbCache.get(panel) ?? new Map();
        sizes.set(width, { signature, blob: result });
        thumbCache.set(panel, sizes);
        setBlob(result);
      })
      .catch(() => {
        if (alive) setBlob(null);
      });
    return () => {
      alive = false;
    };
  }, [project, panel, panelId, renderer, width]);
  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const url = URL.createObjectURL(blob);
    setUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return url;
}

export function PanelThumb({
  project,
  panelId,
  renderer,
  width = 160,
  alt,
}: {
  project: Project;
  panelId: ID;
  renderer: RenderService;
  width?: number;
  alt: string;
}) {
  const url = usePanelImage(project, panelId, renderer, width);
  const h = (project.panels[panelId]?.height ?? 600) / 800;
  return url ? (
    <img className="thumb-img" src={url} alt={alt} />
  ) : (
    <div className="thumb-img checker" style={{ aspectRatio: `${1 / h}` }} role="img" aria-label={alt} />
  );
}

export function AssetImg({
  assets,
  hash,
  alt,
  className,
  style,
}: {
  assets: AssetStore;
  hash: string | null | undefined;
  alt: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  const url = hash ? assets.url(hash) : undefined;
  return url ? (
    <img src={url} alt={alt} className={className} style={style} />
  ) : (
    <span className={className} role="img" aria-label={`${alt} (missing)`} style={style} />
  );
}

/** Numeric input that commits on blur/Enter, rejects invalid values, and never commits mid-typing. */
export function NumberField(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onCommit: (v: number) => void;
  compact?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(Math.round(props.value * 100) / 100);
  const n = Number(shown);
  const invalid = draft !== null && (shown.trim() === '' || !Number.isFinite(n) || n < props.min || n > props.max);
  const commit = () => {
    if (draft === null) return;
    if (!invalid && n !== props.value) props.onCommit(n);
    setDraft(null);
  };
  const input = (
    <input
      type="number"
      aria-label={props.label}
      value={shown}
      min={props.min}
      max={props.max}
      step={props.step ?? 1}
      aria-invalid={invalid}
      title={invalid ? `${props.min}–${props.max}` : undefined}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') setDraft(null);
      }}
    />
  );
  if (props.compact) return input;
  return (
    <div className="field">
      <label>{props.label}</label>
      <div className="row">
        {input}
        {props.suffix && <span className="faint small">{props.suffix}</span>}
        {invalid && (
          <span className="chip err" role="alert">
            {props.min}–{props.max}
          </span>
        )}
      </div>
    </div>
  );
}

export function Slider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  onCommit?: (v: number) => void;
  numericLabel?: string;
}) {
  const id = useId();
  return (
    <div className="row nowrap" style={{ gap: 6 }}>
      <label htmlFor={id} className="muted small" style={{ minWidth: 60 }}>
        {props.label}
      </label>
      <input
        id={id}
        type="range"
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        value={props.value}
        aria-label={props.label}
        onChange={(e) => props.onChange(Number(e.target.value))}
        onPointerUp={(e) => props.onCommit?.(Number((e.target as HTMLInputElement).value))}
        onKeyUp={(e) => props.onCommit?.(Number((e.target as HTMLInputElement).value))}
        style={{ flex: 1 }}
      />
      {props.numericLabel ? <NumberField compact label={props.numericLabel} min={props.min} max={props.max} step={props.step}
        value={props.value} onCommit={props.onChange} /> : <span className="small" style={{ minWidth: 34, textAlign: 'right' }}>
        {props.format ? props.format(props.value) : props.value}
      </span>}
    </div>
  );
}

export function MessageDialog({ title, message, onClose }: { title: string; message: ReactNode; onClose: () => void }) {
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <button className="btn primary" onClick={onClose}>
          OK
        </button>
      }
    >
      <div role="alert">{message}</div>
    </Modal>
  );
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}
