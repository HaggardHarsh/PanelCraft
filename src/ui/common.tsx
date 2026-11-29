import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { AssetStore } from '../app/store';
import type { ID, Project } from '../domain/types';
import { buildRenderPlan } from '../render/plan';
import { metrics, type RenderService } from '../render/service';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Accessible dialog: moves focus in, traps Tab, closes on Escape, restores focus on close. */
export function Modal(props: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; size?: 'normal' | 'wide' | 'full'; label?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const el = ref.current!;
    (el.querySelector<HTMLElement>('.body ' + FOCUSABLE.split(', ').join(', .body ')) ?? el.querySelector<HTMLElement>(FOCUSABLE))?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose.current();
      } else if (e.key === 'Tab') {
        const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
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
      if (opener && document.contains(opener)) opener.focus();
      else document.querySelector<HTMLElement>('h1')?.focus();
    };
  }, []);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div ref={ref} className={`dialog${props.size === 'wide' ? ' wide' : props.size === 'full' ? ' full' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-label={props.label}>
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
const thumbCache = new WeakMap<object, Map<number, string>>();

export function usePanelImage(project: Project, panelId: ID | null, renderer: RenderService, width: number): string | null {
  const panel = panelId ? project.panels[panelId] : null;
  const [url, setUrl] = useState<string | null>(() => (panel ? thumbCache.get(panel)?.get(width) ?? null : null));
  useEffect(() => {
    if (!panel || !panelId) return;
    const hit = thumbCache.get(panel)?.get(width);
    if (hit) {
      setUrl(hit);
      return;
    }
    let alive = true;
    const plan = buildRenderPlan(project, panelId, metrics());
    renderer
      .render(plan, { scale: width / plan.width, paper: '#ffffff', border: true })
      .then(async (bmp) => {
        const c = document.createElement('canvas');
        c.width = bmp.width;
        c.height = bmp.height;
        c.getContext('2d')!.drawImage(bmp, 0, 0);
        bmp.close();
        const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/webp', 0.85));
        if (!blob) return;
        const u = URL.createObjectURL(blob);
        let m = thumbCache.get(panel);
        if (!m) thumbCache.set(panel, (m = new Map()));
        m.set(width, u);
        if (alive) setUrl(u);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // Re-render when anything the panel shows changes (characters, library, assets).
  }, [panel, panelId, project.variants, project.locations, project.props, project.lines, project.styles, project.assets, renderer, width]);
  return url;
}

export function PanelThumb({ project, panelId, renderer, width = 160, alt }: { project: Project; panelId: ID; renderer: RenderService; width?: number; alt: string }) {
  const url = usePanelImage(project, panelId, renderer, width);
  const h = (project.panels[panelId]?.height ?? 600) / 800;
  return url ? <img className="thumb-img" src={url} alt={alt} /> : <div className="thumb-img checker" style={{ aspectRatio: `${1 / h}` }} role="img" aria-label={alt} />;
}

export function AssetImg({ assets, hash, alt, className, style }: { assets: AssetStore; hash: string | null | undefined; alt: string; className?: string; style?: React.CSSProperties }) {
  const url = hash ? assets.url(hash) : undefined;
  return url ? <img src={url} alt={alt} className={className} style={style} /> : <span className={className} role="img" aria-label={`${alt} (missing)`} style={style} />;
}

/** Numeric input that commits on blur/Enter, rejects invalid values, and never commits mid-typing. */
export function NumberField(props: { label: string; value: number; min: number; max: number; step?: number; suffix?: string; onCommit: (v: number) => void; compact?: boolean }) {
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

export function Slider(props: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format?: (v: number) => string; onCommit?: (v: number) => void }) {
  return (
    <label className="row nowrap" style={{ gap: 6 }}>
      <span className="muted small" style={{ minWidth: 60 }}>
        {props.label}
      </span>
      <input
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
      <span className="small" style={{ minWidth: 34, textAlign: 'right' }}>
        {props.format ? props.format(props.value) : props.value}
      </span>
    </label>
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
