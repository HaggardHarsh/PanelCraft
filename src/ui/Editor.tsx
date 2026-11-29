import { useEffect, useRef, useState } from 'react';
import { useLayouts } from '../app/layouts';
import { useEditor, type EditorStore } from '../app/store';
import type { ContinuityIssue } from '../domain/resolve';
import { evaluateContinuity, panelIndex, resolvePanel } from '../domain/resolve';
import type { ID, LookField } from '../domain/types';
import { serializeProject } from '../persistence/archive';
import { downloadBlob, exportComicPng, ExportError, safeFileName } from '../render/canvasExport';
import { printScript } from '../script/parse';
import {
  AboutDialog,
  BusyDialog,
  ContinuityDialog,
  DeletePanelDialog,
  ImportDialog,
  MessageDialog,
  ResolveIssueDialog,
  ScenePreviewDialog,
  SplitDialog,
  UploadDialog,
} from './dialogs';
import { Inspector } from './Inspector';
import { PanelSvg, type DragResult } from './PanelSvg';
import { Reader } from './Reader';
import { ScriptPane } from './ScriptPane';

type DialogState =
  | { kind: 'import' }
  | { kind: 'scene'; change: { characterId: ID; field: LookField; value: string } }
  | { kind: 'delete'; panelId: ID }
  | { kind: 'resolve'; issue: ContinuityIssue }
  | { kind: 'continuity' }
  | { kind: 'split'; lineId: ID }
  | { kind: 'upload' }
  | { kind: 'about' }
  | { kind: 'busy'; title: string; message: string; cancel?: () => void }
  | { kind: 'message'; title: string; message: string }
  | null;

const isTextTarget = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'file'].includes((t as HTMLInputElement).type)) || t.isContentEditable);

export function Editor({
  store,
  onExit,
  onReopen,
  onSaveCopy,
}: {
  store: EditorStore;
  onExit: () => void;
  onReopen: () => void;
  onSaveCopy: () => void;
}) {
  const project = useEditor(store, (s) => s.project);
  const panelId = useEditor(store, (s) => s.panelId);
  const selection = useEditor(store, (s) => s.selection);
  const saveStatus = useEditor(store, (s) => s.saveStatus);
  const saveError = useEditor(store, (s) => s.saveError);
  const conflict = useEditor(store, (s) => s.conflict);
  const history = useEditor(store, (s) => s.history);
  const toast = useEditor(store, (s) => s.toast);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [reader, setReader] = useState(false);
  const { list, byId, flags } = useLayouts(project);
  const issues = evaluateContinuity(project);
  const layout = panelId ? byId.get(panelId) : undefined;
  const index = panelId ? panelIndex(project, panelId) : -1;
  const [toastVisible, setToastVisible] = useState(false);

  useEffect(() => {
    if (!toast) return;
    setToastVisible(true);
    const t = setTimeout(() => setToastVisible(false), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  // Global shortcuts. Text fields keep the browser's native undo.
  const dialogOpen = useRef(false);
  dialogOpen.current = !!dialog || reader;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (dialogOpen.current || isTextTarget(e.target)) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
        return;
      }
      if (mod && k === 'y') {
        e.preventDefault();
        store.redo();
        return;
      }
      const s = store.getState();
      if (!s.panelId || !s.selection) return;
      const step = e.shiftKey ? 1 : 10;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (!d || mod || e.altKey) return;
      const target = e.target as HTMLElement;
      if (target.tagName === 'SELECT' || target.tagName === 'INPUT') return;
      const panel = s.project.panels[s.panelId];
      const sel = s.selection;
      if (sel.kind === 'character') {
        const inst = panel.characters.find((c) => c.id === sel.id);
        if (!inst) return;
        e.preventDefault();
        store.dispatch({ type: 'setInstance', panelId: panel.id, instanceId: inst.id, patch: { x: inst.x + d[0], y: inst.y + d[1] } }, { groupKey: `nudge:${inst.id}` });
      } else if (sel.kind === 'bubble') {
        const b = panel.bubbles.find((x) => x.id === sel.id);
        if (!b) return;
        e.preventDefault();
        store.dispatch({ type: 'setBubble', panelId: panel.id, bubbleId: b.id, patch: { x: b.x + d[0], y: b.y + d[1] } }, { groupKey: `nudge:${b.id}` });
      } else if (sel.kind === 'prop' && resolvePanel(s.project, panel.id).propHolder === null) {
        e.preventDefault();
        store.dispatch({ type: 'setProp', panelId: panel.id, patch: { x: panel.prop.x + d[0], y: panel.prop.y + d[1] } }, { groupKey: 'nudge:prop' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [store]);

  const onDragEnd = (d: DragResult) => {
    if (!layout || !panelId) return;
    const panel = project.panels[panelId];
    const s = layout.camera.s;
    if (d.kind === 'bubble') {
      const b = panel.bubbles.find((x) => x.id === d.id)!;
      const lb = layout.bubbles.find((x) => x.bubbleId === d.id)!;
      // Start from the rendered (clamped) position so the bubble lands where it was dropped.
      store.dispatch({ type: 'setBubble', panelId, bubbleId: b.id, patch: { x: Math.round(lb.x + d.dx), y: Math.round(lb.y + d.dy) } });
    } else if (d.kind === 'character') {
      const inst = panel.characters.find((x) => x.id === d.id)!;
      store.dispatch({ type: 'setInstance', panelId, instanceId: inst.id, patch: { x: Math.round(inst.x + d.dx / s), y: Math.round(inst.y + d.dy / s) } });
    } else if (d.kind === 'prop') {
      if (resolvePanel(project, panelId).propHolder !== null)
        store.toast('The letter follows its holder. Set “Held by: Nobody” to place it freely.');
      else store.dispatch({ type: 'setProp', panelId, patch: { x: Math.round(panel.prop.x + d.dx / s), y: Math.round(panel.prop.y + d.dy / s) } });
    }
  };

  const base = safeFileName(project.title);
  const exportPng = async () => {
    const ctrl = new AbortController();
    setDialog({ kind: 'busy', title: 'Exporting PNG', message: `Rendering ${list.length} panels at 800 px wide…`, cancel: () => ctrl.abort() });
    try {
      const r = await exportComicPng(
        { layouts: list, gaps: list.map((l) => project.panels[l.panelId].gap), getImage: (h) => store.assets.image(h), signal: ctrl.signal },
        base,
      );
      downloadBlob(r.blob, r.filename);
      setDialog(null);
      store.toast(r.pages === 1 ? `Exported ${r.filename}` : `Exported ${r.pages} numbered PNGs in ${r.filename}`);
    } catch (e) {
      if (ctrl.signal.aborted) {
        setDialog(null);
        store.toast('Export cancelled.');
      } else setDialog({ kind: 'message', title: 'Export not completed', message: e instanceof ExportError || e instanceof Error ? e.message : String(e) });
    }
  };
  const exportProject = async () => {
    try {
      downloadBlob(await serializeProject(project, (h) => store.assets.get(h)), `${base}.panelcraft`);
      store.toast('Downloaded a portable project file.');
    } catch (e) {
      setDialog({ kind: 'message', title: 'Download failed', message: e instanceof Error ? e.message : String(e) });
    }
  };
  const exportScript = () => downloadBlob(new Blob([printScript(project) + '\n'], { type: 'text/plain' }), `${base}-script.txt`);

  const statusText = { saved: 'Saved locally', unsaved: 'Unsaved changes', saving: 'Saving…', failed: 'Save failed' }[saveStatus];
  const panelFlags = panelId ? flags.get(panelId) ?? [] : [];

  return (
    <>
      <div className="narrow-notice">
        <h1>PanelCraft needs a wider window</h1>
        <p>Authoring requires a window at least 1024 pixels wide. You can still read the comic.</p>
        <div className="row">
          <button className="primary" onClick={() => setReader(true)}>
            Read the comic
          </button>
          <button onClick={onExit}>Back to projects</button>
        </div>
      </div>
      <div className="editor">
        <div className="topbar">
          <button onClick={onExit} aria-label="Back to project library">
            ← Projects
          </button>
          <h1 className="sr-only" tabIndex={-1}>
            Editing {project.title}
          </h1>
          <input
            className="title-input truncate"
            type="text"
            aria-label="Project title"
            title={project.title}
            defaultValue={project.title}
            key={project.id + project.title}
            onBlur={(e) => e.target.value !== project.title && store.dispatch({ type: 'setTitle', title: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
          <span className={`save-status ${saveStatus}`} role="status" aria-live="polite">
            {statusText}
          </span>
          <span className="spacer" />
          <button onClick={() => store.undo()} disabled={!history.past.length} title="Undo (Ctrl/Cmd+Z)" aria-label="Undo">
            ↶ Undo
          </button>
          <button onClick={() => store.redo()} disabled={!history.future.length} title="Redo (Ctrl/Cmd+Shift+Z)" aria-label="Redo">
            ↷ Redo
          </button>
          <button onClick={() => setDialog({ kind: 'continuity' })}>
            Continuity{issues.length ? <span className="badge warn" style={{ marginLeft: 6 }}>{issues.length}</span> : null}
          </button>
          <button onClick={() => setDialog({ kind: 'upload' })}>Add artwork…</button>
          <button onClick={() => setReader(true)} disabled={!list.length}>
            Reader preview
          </button>
          <button onClick={exportPng} disabled={!list.length}>
            Export PNG
          </button>
          <button onClick={exportProject}>Download project</button>
          <button onClick={exportScript} disabled={!list.length}>
            Script .txt
          </button>
          <button onClick={() => setDialog({ kind: 'about' })} aria-label="About PanelCraft">
            About
          </button>
        </div>
        <div className="banners">
          {conflict && (
            <div className="notice error" role="alert">
              <div className="row">
                <span>Another tab saved a newer version of this project. Autosave is paused here so nothing is overwritten.</span>
                <span className="spacer" />
                <button onClick={onReopen}>Reopen the saved version</button>
                <button className="primary" onClick={onSaveCopy}>
                  Save my work as a copy
                </button>
              </div>
            </div>
          )}
          {saveStatus === 'failed' && (
            <div className="notice error" role="alert">
              <div className="row">
                <span>
                  Saving to this browser failed{saveError ? ` (${saveError})` : ''}. Your work is still open here. Download a portable copy to keep it safe.
                </span>
                <span className="spacer" />
                <button className="primary" onClick={exportProject}>
                  Download project now
                </button>
                <button onClick={() => void store.flush()}>Retry saving</button>
              </div>
            </div>
          )}
        </div>
        <div className="workspace">
          <aside className="pane left" aria-label="Script and beats">
            <ScriptPane store={store} onImport={() => setDialog({ kind: 'import' })} />
          </aside>
          <main className="center" aria-label="Comic panel">
            <div className="stage" onPointerDown={(e) => e.target === e.currentTarget && store.select(null)}>
              {layout && panelId ? (
                <div className="stage-inner">
                  <PanelSvg
                    layout={layout}
                    assets={store.assets}
                    label={`Panel ${index + 1}`}
                    edit={{
                      selection,
                      onSelect: (s) => store.select(s),
                      onDragEnd,
                      onBubbleOpen: (id) => {
                        store.select({ kind: 'bubble', id });
                        setTimeout(() => document.getElementById('bubble-text')?.focus(), 0);
                      },
                    }}
                  />
                  <p className="muted" style={{ textAlign: 'center' }}>
                    Panel {index + 1} · {project.panels[panelId].framing === 'close' ? 'close-up' : project.panels[panelId].framing} · drag characters and
                    bubbles, or select and use the arrow keys.
                  </p>
                </div>
              ) : (
                <div className="empty" style={{ maxWidth: 480 }}>
                  <h2 style={{ fontSize: 18, marginBottom: 8 }}>Start your comic</h2>
                  <p>Paste a conversation and PanelCraft proposes panels for it, or add a panel and write as you go.</p>
                  <div className="row" style={{ justifyContent: 'center' }}>
                    <button className="primary" onClick={() => setDialog({ kind: 'import' })}>
                      Paste a script…
                    </button>
                    <button
                      onClick={() => {
                        const r = store.dispatch({ type: 'insertBeat', index: 0 });
                        if (r.ok) store.selectPanel(r.project.beats[r.project.scene.beatIds[0]].panelId);
                      }}
                    >
                      Add a panel
                    </button>
                  </div>
                </div>
              )}
            </div>
            <nav className="strip" aria-label="Panel sequence">
              {list.map((l, i) => {
                const f = flags.get(l.panelId) ?? [];
                const warn = f.length > 0 || issues.some((x) => x.panelId === l.panelId);
                return (
                  <button
                    key={l.panelId}
                    className="strip-item"
                    aria-current={l.panelId === panelId}
                    aria-label={`Panel ${i + 1}${warn ? ', has warnings' : ''}`}
                    onClick={() => store.selectPanel(l.panelId)}
                  >
                    <PanelSvg layout={l} assets={store.assets} label="" />
                    <span className="num">{i + 1}</span>
                    {warn && <span className="flag badge warn">!</span>}
                  </button>
                );
              })}
            </nav>
          </main>
          <aside className="pane right" aria-label="Controls">
            <Inspector
              store={store}
              layout={layout}
              flags={panelFlags}
              actions={{
                previewScene: (change) => setDialog({ kind: 'scene', change }),
                deletePanel: (id) => setDialog({ kind: 'delete', panelId: id }),
                split: (lineId) => setDialog({ kind: 'split', lineId }),
                resolveIssue: (issue) => setDialog({ kind: 'resolve', issue }),
              }}
            />
          </aside>
        </div>
      </div>
      {reader && <Reader project={project} layouts={list} assets={store.assets} onClose={() => setReader(false)} />}
      {dialog?.kind === 'import' && <ImportDialog store={store} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'scene' && <ScenePreviewDialog store={store} change={dialog.change} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'delete' && <DeletePanelDialog store={store} panelId={dialog.panelId} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'resolve' && <ResolveIssueDialog store={store} issue={dialog.issue} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'continuity' && (
        <ContinuityDialog store={store} onClose={() => setDialog(null)} onResolve={(issue) => setDialog({ kind: 'resolve', issue })} />
      )}
      {dialog?.kind === 'split' && <SplitDialog store={store} lineId={dialog.lineId} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'upload' && <UploadDialog store={store} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'about' && <AboutDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === 'busy' && <BusyDialog title={dialog.title} message={dialog.message} onCancel={dialog.cancel} />}
      {dialog?.kind === 'message' && <MessageDialog title={dialog.title} message={dialog.message} onClose={() => setDialog(null)} />}
      {toast && toastVisible && (
        <div className={`toast ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
          {toast.text}
        </div>
      )}
    </>
  );
}
