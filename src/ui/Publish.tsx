import { BookOpen, FileDown, Layers, LayoutGrid, Printer, Rows3 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useEditor, type EditorStore } from '../app/store';
import { newId } from '../domain/commands';
import { PRINT_TEMPLATES } from '../domain/defaults';
import { chapterPanels, readingOrder } from '../domain/resolve';
import type { ID, PrintLayout, PrintTemplate, Project } from '../domain/types';
import { autoLayout, exportPages, exportPdf, pageSizePx, preflightPrint, slotGeometry } from '../publish/print';
import { creditsText, projectCredits } from '../catalog/client';
import { DEFAULT_STRIP, downloadBlob, exportStrips, planStrip, preflightPlans, safeFileName, type StripOptions } from '../render/canvasExport';
import { buildRenderPlan } from '../render/plan';
import { metrics, type RenderService } from '../render/service';
import { zipSync } from 'fflate';
import { PageInk } from './PageInk';
import { Modal, PanelThumb, usePanelImage } from './common';

import { ResizableWorkspace } from './ResizableWorkspace';

type Tab = 'reader' | 'webtoon' | 'print';

export function Publish({ store, renderer, onExportPsd }: {
  store: EditorStore;
  renderer: RenderService;
  onExportPsd: (chapterId: ID) => void;
}) {
  const project = useEditor(store, (s) => s.project);
  const sceneId = useEditor(store, (s) => s.sceneId);
  const [reading, setReading] = useState(false);
  const [tab, setTab] = useState<Tab>('reader');
  const [chapterId, setChapterId] = useState<ID>(() => project.scenes[sceneId]?.chapterId ?? project.chapterOrder[0]);
  const [progress, setProgress] = useState<{ done: number; total: number; label: string; ctrl: AbortController } | null>(null);
  const chapter = project.chapters[chapterId] ?? project.chapters[project.chapterOrder[0]];
  const panels = chapterPanels(project, chapter.id);
  const base = safeFileName(`${project.title}-${chapter.title}`);

  const run = async (label: string, f: (signal: AbortSignal, prog: (d: number, t: number) => void) => Promise<void>) => {
    const ctrl = new AbortController();
    setProgress({ done: 0, total: 1, label, ctrl });
    try {
      await f(ctrl.signal, (d, t) => setProgress((p) => (p ? { ...p, done: d, total: t } : p)));
    } catch (e) {
      store.toast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      setProgress(null);
    }
  };

  return (
    <ResizableWorkspace workspace="publish">
      <aside className="dock" aria-label="Publishing">
        <div className="dock-body stack">
          <div className="section-title">Chapter</div>
          <select aria-label="Chapter" value={chapter.id} onChange={(e) => setChapterId(e.target.value)}>
            {project.chapterOrder.map((c) => (
              <option key={c} value={c}>
                {project.chapters[c].title} ({chapterPanels(project, c).length} panels)
              </option>
            ))}
          </select>
          <div className="phone-publish">
            <select aria-label="Publish view" value={tab} onChange={(e) => setTab(e.target.value as Tab)}>
              <option value="reader">Read</option>
              <option value="webtoon">Vertical strips</option>
              <option value="print">Print pages</option>
            </select>
            <button className="btn" onClick={() => setReading(true)}>
              Open reader
            </button>
          </div>
          <div className="stack output-tabs" role="tablist" aria-label="Output">
            <button className="btn" role="tab" aria-selected={tab === 'reader'} aria-pressed={tab === 'reader'} onClick={() => setTab('reader')}>
              <BookOpen size={14} /> Vertical reader
            </button>
            <button className="btn" role="tab" aria-selected={tab === 'webtoon'} aria-pressed={tab === 'webtoon'} onClick={() => setTab('webtoon')}>
              <Rows3 size={14} /> Webtoon strips
            </button>
            <button className="btn" role="tab" aria-selected={tab === 'print'} aria-pressed={tab === 'print'} onClick={() => setTab('print')}>
              <Printer size={14} /> Print pages & PDF
            </button>
          </div>
          <button className="btn" onClick={() => onExportPsd(chapter.id)}>
            <Layers size={14} aria-hidden="true" /> Export PSD…
          </button>
          <p className="faint small">Every output renders from the same panels, layers and lettering you see in the editor.</p>
          <CreditsBox project={project} panelIds={panels.map((p) => p.id)} base={base} />
          {progress && (
            <div className="card stack" role="status">
              <span className="small">
                {progress.label}: {progress.done} / {progress.total}
              </span>
              <div className="progress">
                <div style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
              </div>
              <button className="btn sm" onClick={() => progress.ctrl.abort()}>
                Cancel
              </button>
            </div>
          )}
        </div>
      </aside>
      {tab === 'reader' && (
        <ReaderView
          project={project}
          renderer={renderer}
          chapterId={chapter.id}
          onEdit={(pid, ws) => {
            store.selectPanel(pid);
            store.set({ workspace: ws, ...(ws === 'draw' ? { drawView: 'panel' as const } : {}) });
            if (ws === 'write') requestAnimationFrame(() => document.querySelector<HTMLElement>('.beat-card.current textarea')?.focus());
          }}
        />
      )}
      {reading && (
        <Modal title={chapter.title} size="full" onClose={() => setReading(false)}>
          <ReaderView project={project} renderer={renderer} chapterId={chapter.id} />
        </Modal>
      )}
      {tab === 'webtoon' && <WebtoonView store={store} renderer={renderer} chapterId={chapter.id} base={base} run={run} busy={!!progress} />}
      {tab === 'print' && <PrintView key={chapter.id} store={store} renderer={renderer} chapterId={chapter.id} base={base} run={run} busy={!!progress} />}
      {tab === 'reader' && (
        <aside className="dock right reader-info">
          <div className="dock-body stack">
            <div className="section-title">Reader</div>
            <p className="small muted">Scales to any width up to 800 px, including phones. Gaps between panels follow each panel's “gap after”.</p>
            <button className="btn" onClick={() => setReading(true)}>
              Open reader
            </button>
            <p className="faint small">{panels.length} panels in this chapter.</p>
          </div>
        </aside>
      )}
    </ResizableWorkspace>
  );
}

/** Credits for catalog art in this chapter: copy for publisher descriptions, or save as a file. */
function CreditsBox({ project, panelIds, base }: { project: Project; panelIds: ID[]; base: string }) {
  const credits = projectCredits(project, panelIds);
  if (!credits.length) return null;
  const text = creditsText(project.title, credits);
  const required = credits.some((c) => c.attributionRequired);
  return (
    <details className="card credits-disclosure" aria-label="Artwork credits">
      <summary>Artwork credits ({credits.length})</summary>
      <div className="stack">
        <ul className="small" style={{ margin: 0, paddingLeft: 16 }}>
          {credits.map((c) => (
            <li key={c.sourceId}>
              {c.title} by {c.creator} ({c.license}){c.attributionRequired ? ' · credit required' : ''}
            </li>
          ))}
        </ul>
        {required && <p className="faint small">Exports of this chapter include a credits file.</p>}
      {credits.some((c) => c.shareAlike) && (
        <p className="notice small" role="note">
          This chapter uses ShareAlike (CC BY-SA) art. Publish the comic under the same licence, or replace that art before publishing.
        </p>
      )}
        <div className="row">
          <button className="btn sm" onClick={() => void navigator.clipboard.writeText(text)}>
            Copy credits
          </button>
          <button className="btn sm" onClick={() => downloadBlob(new Blob([text], { type: 'text/plain' }), `${base}-CREDITS.txt`)}>
            Download credits.txt
          </button>
        </div>
      </div>
    </details>
  );
}

/** After an export: save the credits file when the chapter uses art that requires attribution. */
export function exportCredits(project: Project, panelIds: ID[], base: string) {
  const credits = projectCredits(project, panelIds);
  if (credits.some((c) => c.attributionRequired)) downloadBlob(new Blob([creditsText(project.title, credits)], { type: 'text/plain' }), `${base}-CREDITS.txt`);
}

function ReaderPanel({ project, renderer, panelId }: { project: Project; renderer: RenderService; panelId: ID }) {
  const url = usePanelImage(project, panelId, renderer, 1600);
  const p = project.panels[panelId];
  return url ? (
    <img src={url} alt="" style={{ marginBottom: `${(p.gap / 800) * 100}%` }} />
  ) : (
    <div className="checker" style={{ aspectRatio: `800 / ${p.height}`, marginBottom: `${(p.gap / 800) * 100}%` }} />
  );
}

function ReaderView({
  project,
  renderer,
  chapterId,
  onEdit,
}: {
  project: Project;
  renderer: RenderService;
  chapterId: ID;
  onEdit?: (id: ID, workspace: 'write' | 'draw') => void;
}) {
  const [width, setWidth] = useState<'phone' | 'full'>('full');
  return (
    <div className="reader-view" style={{ overflow: 'auto', background: '#0f0f14', minHeight: 0 }}>
      <div className="row reader-width" style={{ position: 'sticky', top: 0, padding: 8, background: 'rgba(15,15,20,.9)', zIndex: 2, justifyContent: 'center' }}>
        <div className="seg">
          <button aria-pressed={width === 'phone'} onClick={() => setWidth('phone')}>
            Phone (390 px)
          </button>
          <button aria-pressed={width === 'full'} onClick={() => setWidth('full')}>
            Full (800 px)
          </button>
        </div>
      </div>
      <div className="reader-column" style={{ maxWidth: width === 'phone' ? 390 : 800 }} aria-label="Reader preview">
        <div className="reader-chapter">{project.chapters[chapterId].title}</div>
        {chapterPanels(project, chapterId).map((p, i) => (
          <div key={p.id}>
            <ReaderPanel project={project} renderer={renderer} panelId={p.id} />
            {onEdit && (
              <div className="row reader-panel-actions">
                <button className="btn" aria-label={'Edit panel ' + (i + 1)} onClick={() => onEdit(p.id, 'draw')}>
                  Edit panel
                </button>
                <button className="btn" aria-label={'Edit dialogue in panel ' + (i + 1)} onClick={() => onEdit(p.id, 'write')}>
                  Edit dialogue
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function WebtoonView({
  store,
  renderer,
  chapterId,
  base,
  run,
  busy,
}: {
  store: EditorStore;
  renderer: RenderService;
  chapterId: ID;
  base: string;
  run: (l: string, f: (s: AbortSignal, p: (d: number, t: number) => void) => Promise<void>) => Promise<void>;
  busy: boolean;
}) {
  const project = useEditor(store, (s) => s.project);
  const target = project.output.export.kind === 'strips' ? project.output.export : null;
  const [opts, setOpts] = useState<StripOptions>(() =>
    target ? { ...DEFAULT_STRIP, width: target.width, maxHeight: target.maxSliceHeight, maxFileBytes: target.maxFileBytes } : DEFAULT_STRIP,
  );
  const panels = chapterPanels(project, chapterId);
  const plans = useMemo(() => panels.map((p) => buildRenderPlan(project, p.id, metrics())), [project, panels]);
  const problems = preflightPlans(plans);
  let strip: ReturnType<typeof planStrip> | null = null;
  let stripErr: string | null = null;
  try {
    strip = panels.length ? planStrip(panels, opts) : null;
  } catch (e) {
    stripErr = e instanceof Error ? e.message : String(e);
  }
  const k = 140 / (strip?.totalHeight || 1);
  return (
    <>
      <div className="strip-preview" style={{ overflow: 'auto', padding: 18, minHeight: 0, background: 'var(--stage)' }}>
        <div className="row" style={{ alignItems: 'flex-start', gap: 28 }}>
          <div style={{ width: 240 }}>
            {panels.map((p, i) => (
              <div key={p.id} id={'strip-' + p.id} tabIndex={-1} style={{ marginBottom: (p.gap / 800) * 240 }}>
                <PanelThumb project={project} panelId={p.id} renderer={renderer} width={240} alt={`Panel ${i + 1}`} />
              </div>
            ))}
          </div>
          {strip && (
            <div className="stack" aria-label="Strip cuts">
              <strong className="small">
                {strip.files.length} file{strip.files.length === 1 ? '' : 's'} · {opts.width} × {strip.totalHeight}px total
              </strong>
              <svg
                width={160}
                height={Math.max(140, strip.totalHeight * k)}
                viewBox={`0 0 160 ${Math.max(140, strip.totalHeight * k)}`}
                role="img"
                aria-label="Where files are split"
              >
                {strip.tops.map((t, i) => (
                  <rect key={i} x={20} y={t * k} width={120} height={strip!.heights[i] * k} fill="var(--panel-2)" stroke="var(--line)" />
                ))}
                {strip.files.slice(1).map((f, i) => (
                  <line
                    key={i}
                    x1={0}
                    x2={160}
                    y1={f.y0 * k}
                    y2={f.y0 * k}
                    stroke={strip!.inPanelCuts.some((c) => c.y === f.y0) ? 'var(--err)' : 'var(--accent)'}
                    strokeWidth={2}
                    strokeDasharray="5 3"
                  />
                ))}
              </svg>
              {strip.inPanelCuts.length > 0 && (
                <div className="notice small">
                  {strip.inPanelCuts.length} cut{strip.inPanelCuts.length === 1 ? '' : 's'} fall inside a panel (red). Raise the maximum height to avoid them.{' '}
                  {strip.inPanelCuts.map((c) => (
                    <button
                      key={c.y}
                      className="btn sm"
                      onClick={() => {
                        const el = document.getElementById('strip-' + panels[c.panelIndex]?.id);
                        el?.focus();
                        el?.scrollIntoView({ block: 'nearest' });
                      }}
                    >
                      Show panel {c.panelIndex + 1}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      <aside className="dock right">
        <div className="dock-body stack">
          <div className="section-title">Webtoon strips</div>
          <div className="field">
            <label htmlFor="wt-w">Width</label>
            <input
              id="wt-w"
              type="number"
              min={320}
              max={2000}
              value={opts.width}
              onChange={(e) => setOpts({ ...opts, width: Math.max(320, Math.min(2000, Number(e.target.value) || 800)) })}
            />
          </div>
          <div className="field">
            <label htmlFor="wt-h">Max height</label>
            <input
              id="wt-h"
              type="number"
              min={1000}
              max={30000}
              step={100}
              value={opts.maxHeight}
              onChange={(e) => setOpts({ ...opts, maxHeight: Math.max(1000, Number(e.target.value) || 8000) })}
            />
          </div>
          <div className="field">
            <label htmlFor="wt-f">Format</label>
            <select id="wt-f" value={opts.format} onChange={(e) => setOpts({ ...opts, format: e.target.value as 'png' | 'jpeg' })}>
              <option value="png">PNG</option>
              <option value="jpeg">JPEG</option>
            </select>
          </div>
          {opts.format === 'jpeg' && (
            <div className="field">
              <label htmlFor="wt-q">Quality</label>
              <input
                id="wt-q"
                type="range"
                min={0.5}
                max={1}
                step={0.01}
                value={opts.quality}
                onChange={(e) => setOpts({ ...opts, quality: Number(e.target.value) })}
              />
            </div>
          )}
          <div className="field">
            <label htmlFor="wt-bg">Background</label>
            <input id="wt-bg" type="color" value={opts.background} onChange={(e) => setOpts({ ...opts, background: e.target.value })} />
          </div>
          <label className="row small">
            <input type="checkbox" checked={opts.allowInPanelCuts} onChange={(e) => setOpts({ ...opts, allowInPanelCuts: e.target.checked })} /> Allow cuts inside a
            tall panel
          </label>
          {target && (
            <p className="small muted" aria-label="Export destination">
              {target.destination}: {target.width} px wide, slices up to {target.maxSliceHeight} px high
              {target.maxFileBytes ? `, ${Math.round(target.maxFileBytes / 1e6)} MB per file` : ''}.
            </p>
          )}
          {strip && (
            <p className="small">
              {opts.width} px wide · {strip.files.length} output files
            </p>
          )}
          <div className="section-title">Preflight</div>
          {problems.length === 0 && !stripErr ? (
            <div className="notice ok small">Ready to export.</div>
          ) : (
            [...problems, ...(stripErr ? [stripErr] : [])].map((p, i) => (
              <div key={i} className="notice error small">
                {p}
              </div>
            ))
          )}
          <button
            className="btn primary"
            disabled={busy || !!problems.length || !strip}
            onClick={() =>
              run('Rendering strips', async (signal, prog) => {
                const r = await exportStrips(
                  plans,
                  panels.map((p) => p.gap),
                  renderer.resources,
                  opts,
                  base,
                  (d, t) => prog(d, t),
                  signal,
                );
                downloadBlob(r.blob, r.filename);
                exportCredits(
                  project,
                  panels.map((p) => p.id),
                  base,
                );
                if (r.oversized.length)
                  store.toast(
                    `Exported, but file${r.oversized.length === 1 ? '' : 's'} ${r.oversized.join(', ')} exceed${r.oversized.length === 1 ? 's' : ''} the ${Math.round((opts.maxFileBytes ?? 0) / 1e6)} MB upload limit.`,
                    'error',
                  );
                else store.toast(`Exported ${r.files} file${r.files === 1 ? '' : 's'} (${opts.width} px wide, slices ≤ ${opts.maxHeight} px): ${r.filename}`);
              })
            }
          >
            <FileDown size={14} /> Export strips
          </button>
        </div>
      </aside>
    </>
  );
}

function PrintView({
  store,
  renderer,
  chapterId,
  base,
  run,
  busy,
}: {
  store: EditorStore;
  renderer: RenderService;
  chapterId: ID;
  base: string;
  run: (l: string, f: (s: AbortSignal, p: (d: number, t: number) => void) => Promise<void>) => Promise<void>;
  busy: boolean;
}) {
  const project = useEditor(store, (s) => s.project);
  const layouts = Object.values(project.printLayouts).filter((l) => l.chapterId === chapterId);
  const [layoutId, setLayoutId] = useState<ID | null>(layouts[0]?.id ?? null);
  const presets: typeof PRINT_TEMPLATES = project.output.page
    ? {
        ...PRINT_TEMPLATES,
        project: { label: project.output.label, rows: [1, 2], template: project.output.page },
      }
    : PRINT_TEMPLATES;
  const [tplKey, setTplKey] = useState(project.output.page ? 'project' : 'us-comic');
  const [selSlot, setSelSlot] = useState<{ page: number; slot: ID } | null>(null);
  // Only ever show (and export) a layout that belongs to the selected chapter.
  const [creating, setCreating] = useState(false);
  const layout = creating ? null : (layouts.find((l) => l.id === layoutId) ?? layouts[0] ?? null);
  const save = (l: PrintLayout) => store.dispatch({ type: 'upsertPrintLayout', layout: l }, { groupKey: `pl:${l.id}` });
  const create = () => {
    const t = presets[tplKey];
    const l = autoLayout(project, chapterId, t.template, t.rows, `${t.label.split(' (')[0]} layout`);
    if (store.dispatch({ type: 'upsertPrintLayout', layout: l }).ok) {
      setLayoutId(l.id);
      setCreating(false);
    }
  };
  if (!layout)
    return (
      <>
        <div className="viewport">
          <div className="empty-state" style={{ maxWidth: 460 }}>
            <p>Print layouts place this chapter's panels on physical pages. Panels stay linked: edits in the editor appear in print.</p>
            <div className="row" style={{ justifyContent: 'center' }}>
              <select aria-label="Template" value={tplKey} onChange={(e) => setTplKey(e.target.value)}>
                {Object.entries(presets).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
              <button className="btn primary" onClick={create} disabled={!chapterPanels(project, chapterId).length}>
                <LayoutGrid size={14} /> Create print layout
              </button>
              {creating && layouts.length > 0 && (
                <button className="btn" onClick={() => setCreating(false)}>
                  Cancel
                </button>
              )}
            </div>
          </div>
        </div>
        <aside className="dock right" />
      </>
    );
  const t = layout.template;
  const size = pageSizePx({ ...t, ppi: 72 });
  const viewK = 300 / size.w;
  const issues = preflightPrint(project, layout);
  const setT = (patch: Partial<PrintTemplate>) => save({ ...layout, template: { ...t, ...patch } });
  const slot = selSlot ? layout.pages[selSlot.page]?.slots.find((s) => s.id === selSlot.slot) : null;
  const unplaced = chapterPanels(project, chapterId).filter((p) => !layout.pages.some((pg) => pg.slots.some((s) => s.panelId === p.id)));
  return (
    <>
      <div className="page-strip" style={{ background: 'var(--stage)', minHeight: 0 }} aria-label="Pages">
        {layout.pages.map((pg, pi) => (
          <div key={pg.id} className="stack" style={{ alignItems: 'center', gap: 4 }}>
            <div className="page" style={{ width: size.w * viewK, height: size.h * viewK }}>
              {pg.slots.map((s) => {
                const g = slotGeometry(project, { ...t, ppi: 72 }, s);
                return (
                  <div
                    key={s.id}
                    className="slot"
                    role="button"
                    tabIndex={0}
                    aria-selected={selSlot?.slot === s.id}
                    aria-label={`Slot on page ${pi + 1}`}
                    style={{ left: g.x * viewK, top: g.y * viewK, width: g.w * viewK, height: g.h * viewK }}
                    onClick={() => setSelSlot({ page: pi, slot: s.id })}
                    onKeyDown={(e) => e.key === 'Enter' && setSelSlot({ page: pi, slot: s.id })}
                  >
                    {project.panels[s.panelId] ? (
                      <div style={{ position: 'absolute', left: g.ox * viewK, top: g.oy * viewK, width: 800 * g.scale * viewK }}>
                        <PanelThumb project={project} panelId={s.panelId} renderer={renderer} width={320} alt="" />
                      </div>
                    ) : null}
                  </div>
                );
              })}
              <PageInk template={t} ink={pg.ink} />
              <div
                className="trim"
                style={{
                  left: ((size.w - (t.pageW / 25.4) * 72) / 2) * viewK,
                  top: ((size.h - (t.pageH / 25.4) * 72) / 2) * viewK,
                  width: (t.pageW / 25.4) * 72 * viewK,
                  height: (t.pageH / 25.4) * 72 * viewK,
                }}
              />
              <div
                className="safe"
                style={{
                  left: ((size.w - (t.pageW / 25.4) * 72) / 2 + (t.margin / 25.4) * 72) * viewK,
                  top: ((size.h - (t.pageH / 25.4) * 72) / 2 + (t.margin / 25.4) * 72) * viewK,
                  width: ((t.pageW - 2 * t.margin) / 25.4) * 72 * viewK,
                  height: ((t.pageH - 2 * t.margin) / 25.4) * 72 * viewK,
                }}
              />
            </div>
            <span className="faint small">Page {pi + 1}</span>
          </div>
        ))}
      </div>
      <aside className="dock right">
        <div className="dock-body stack">
          <div className="row">
            <select aria-label="Print layout" value={layout.id} onChange={(e) => setLayoutId(e.target.value)} style={{ flex: 1 }}>
              {layouts.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
            <button className="btn sm" onClick={() => setCreating(true)} title="New layout">
              New
            </button>
          </div>
          <div className="section-title">Page</div>
          <div className="row">
            <label className="row small">
              W{' '}
              <input
                type="number"
                value={t.pageW}
                step={0.1}
                onChange={(e) => setT({ pageW: Number(e.target.value) })}
                style={{ width: 70 }}
                aria-label="Page width (mm)"
              />
            </label>
            <label className="row small">
              H{' '}
              <input
                type="number"
                value={t.pageH}
                step={0.1}
                onChange={(e) => setT({ pageH: Number(e.target.value) })}
                style={{ width: 70 }}
                aria-label="Page height (mm)"
              />
            </label>
            <span className="faint small">mm</span>
          </div>
          <div className="row">
            <label className="row small">
              Margin{' '}
              <input
                type="number"
                value={t.margin}
                step={0.5}
                onChange={(e) => setT({ margin: Number(e.target.value) })}
                style={{ width: 56 }}
                aria-label="Margin (mm)"
              />
            </label>
            <label className="row small">
              Gutter{' '}
              <input
                type="number"
                value={t.gutter}
                step={0.5}
                onChange={(e) => setT({ gutter: Number(e.target.value) })}
                style={{ width: 56 }}
                aria-label="Gutter (mm)"
              />
            </label>
            <label className="row small">
              Bleed{' '}
              <input
                type="number"
                value={t.bleed}
                step={0.125}
                onChange={(e) => setT({ bleed: Number(e.target.value) })}
                style={{ width: 56 }}
                aria-label="Bleed (mm)"
              />
            </label>
          </div>
          <div className="row">
            <label className="row small">
              PPI{' '}
              <input
                type="number"
                value={t.ppi}
                step={50}
                onChange={(e) => setT({ ppi: Math.max(72, Math.min(1200, Number(e.target.value) || 300)) })}
                style={{ width: 70 }}
                aria-label="Output PPI"
              />
            </label>
            <label className="row small">
              <input type="checkbox" checked={t.cropMarks} onChange={(e) => setT({ cropMarks: e.target.checked })} /> Crop marks
            </label>
          </div>
          <button
            className="btn sm"
            onClick={() => {
              const k = Object.entries(PRINT_TEMPLATES).find(([, v]) => v.template.pageW === t.pageW)?.[1].rows ?? [1, 2, 2];
              const fresh = autoLayout(project, chapterId, t, k, layout.name);
              const pages = fresh.pages.map((pg, i) => ({ ...pg, id: layout.pages[i]?.id ?? pg.id, ink: layout.pages[i]?.ink }));
              for (const previous of layout.pages.slice(pages.length)) if (previous.ink?.length) pages.push({ ...previous, slots: [], ink: previous.ink });
              save({ ...fresh, id: layout.id, pages });
            }}
          >
            Re-flow all panels
          </button>
          {slot && selSlot && (
            <div className="card stack">
              <strong className="small">Selected slot · page {selSlot.page + 1}</strong>
              <div className="row">
                {(['x', 'y', 'w', 'h'] as const).map((k) => (
                  <label key={k} className="row small">
                    {k}
                    <input
                      type="number"
                      step={0.5}
                      value={+slot[k].toFixed(2)}
                      aria-label={`Slot ${k} (mm)`}
                      onChange={(e) =>
                        save({
                          ...layout,
                          pages: layout.pages.map((pg, i) =>
                            i !== selSlot.page ? pg : { ...pg, slots: pg.slots.map((s) => (s.id === slot.id ? { ...s, [k]: Number(e.target.value) } : s)) },
                          ),
                        })
                      }
                      style={{ width: 62 }}
                    />
                  </label>
                ))}
              </div>
              <div className="row">
                <select
                  aria-label="Fit"
                  value={slot.fit}
                  onChange={(e) =>
                    save({
                      ...layout,
                      pages: layout.pages.map((pg, i) =>
                        i !== selSlot.page
                          ? pg
                          : { ...pg, slots: pg.slots.map((s) => (s.id === slot.id ? { ...s, fit: e.target.value as 'cover' | 'contain' } : s)) },
                      ),
                    })
                  }
                >
                  <option value="cover">Fill slot (crop)</option>
                  <option value="contain">Fit inside</option>
                </select>
                <button
                  className="btn sm"
                  onClick={() =>
                    save({
                      ...layout,
                      pages: layout.pages.map((pg, i) =>
                        i !== selSlot.page
                          ? pg
                          : { ...pg, slots: pg.slots.map((s) => (s.id === slot.id ? { ...s, x: -t.bleed, y: s.y, w: t.pageW + 2 * t.bleed } : s)) },
                      ),
                    })
                  }
                >
                  Bleed full width
                </button>
                <button
                  className="btn sm danger"
                  onClick={() => (
                    save({ ...layout, pages: layout.pages.map((pg, i) => (i !== selSlot.page ? pg : { ...pg, slots: pg.slots.filter((s) => s.id !== slot.id) })) }),
                    setSelSlot(null)
                  )}
                >
                  Remove
                </button>
              </div>
              <span className="faint small">Effective resolution: {slotGeometry(project, t, slot).effectivePpi} PPI</span>
            </div>
          )}
          {unplaced.length > 0 && (
            <div className="notice small">
              {unplaced.length} panel(s) are not on any page.{' '}
              <button
                className="link"
                onClick={() => {
                  const pages = [
                    ...layout.pages,
                    {
                      id: newId('pg'),
                      slots: unplaced
                        .slice(0, 4)
                        .map((p, i) => ({
                          id: newId('slot'),
                          panelId: p.id,
                          x: t.margin,
                          y: t.margin + i * ((t.pageH - 2 * t.margin) / 4),
                          w: t.pageW - 2 * t.margin,
                          h: (t.pageH - 2 * t.margin) / 4 - t.gutter,
                          fit: 'cover' as const,
                        })),
                    },
                  ];
                  save({ ...layout, pages });
                }}
              >
                Add a page for them
              </button>
            </div>
          )}
          <div className="section-title">Preflight</div>
          {issues.length === 0 && <div className="notice ok small">No problems found.</div>}
          {issues.slice(0, 12).map((i, k) => (
            <div key={k} className={`notice small ${i.level === 'error' ? 'error' : ''}`}>
              {i.page ? `Page ${i.page}: ` : ''}
              {i.message}
            </div>
          ))}
          <div className="section-title">Export</div>
          <button
            className="btn primary"
            disabled={busy || issues.some((i) => i.message.includes('clipped'))}
            onClick={() =>
              run('Rendering PDF', async (signal, prog) => {
                downloadBlob(await exportPdf(project, layout, renderer.resources, prog, signal), `${base}.pdf`);
                exportCredits(
                  project,
                  layout.pages.flatMap((pg) => pg.slots.map((s) => s.panelId)),
                  base,
                );
                store.toast(`Exported ${layout.pages.length}-page PDF at ${t.ppi} PPI.`);
              })
            }
          >
            <FileDown size={14} /> PDF ({layout.pages.length} pages)
          </button>
          <div className="row">
            {(['png', 'jpeg'] as const).map((f) => (
              <button
                key={f}
                className="btn sm"
                disabled={busy}
                onClick={() =>
                  run(`Rendering ${f.toUpperCase()} pages`, async (signal, prog) => {
                    const blobs = await exportPages(project, layout, renderer.resources, f, prog, signal);
                    const files: Record<string, Uint8Array> = {};
                    const credits = projectCredits(
                      project,
                      layout.pages.flatMap((pg) => pg.slots.map((slot) => slot.panelId)),
                    );
                    if (credits.length) files['CREDITS.txt'] = new TextEncoder().encode(creditsText(project.title, credits));
                    for (let i = 0; i < blobs.length; i++)
                      files[`${base}-p${String(i + 1).padStart(3, '0')}.${f === 'png' ? 'png' : 'jpg'}`] = new Uint8Array(await blobs[i].arrayBuffer());
                    downloadBlob(new Blob([zipSync(files, { level: 0 }) as BlobPart], { type: 'application/zip' }), `${base}-pages.zip`);
                  })
                }
              >
                Pages as {f.toUpperCase()}
              </button>
            ))}
          </div>
          <p className="faint small">
            Pages include {t.bleed} mm bleed{t.cropMarks ? ' and crop marks' : ''}. PDF pages carry TrimBox and BleedBox.
          </p>
          <button className="btn sm ghost danger" onClick={() => store.dispatch({ type: 'removePrintLayout', layoutId: layout.id })}>
            Delete this layout
          </button>
        </div>
      </aside>
    </>
  );
}

export { readingOrder };
