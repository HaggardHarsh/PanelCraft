import { ArrowLeft, BookOpenText, ChevronLeft, ChevronRight, CircleHelp, Clapperboard, Download, Ellipsis, FileUp, Images, Info, Maximize2, Minimize2, Moon, PanelsTopLeft, Plus, Redo2, Ruler, Sparkles, Square, Type, Sun, SunMoon, Undo2, Users } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { resumePending } from '../ai/runner';
import { useEditor, type EditorStore, type Workspace } from '../app/store';
import { newId } from '../domain/commands';
import { findLayer, paintLayer } from '../domain/layers';
import { evaluateContinuity, locatePanel, readingOrder } from '../domain/resolve';
import type { ID, Layer } from '../domain/types';
import { clearSelection, copyPixels, fillSelection, flipPixels, pastePixels, surfaceFor, transformPixels, type ClipboardData } from '../draw/ops';
import { serializeProject } from '../persistence/archive';
import { downloadBlob, safeFileName } from '../render/canvasExport';
import type { RenderService } from '../render/service';
import { printScript } from '../script/parse';
import type { ThemeSetting } from '../app/theme';
import { CastDrawer } from './CastDrawer';
import { CharacterSheetDialog, CreateCharacterDialog, versionTargetForSelection, type CreateSource, type CreateTarget } from './characters';
import { MessageDialog, Modal, PanelThumb } from './common';
import type { ArtKind } from '../assets/art/backdrops';
import type { CatalogCategory } from '../catalog/types';
import { ArtLibraryDialog } from './ArtLibraryDialog';
import { CatalogDialog } from './CatalogDialog';
import { AddPageButton, PageView, pageFor } from './PageView';
import { placePanelOnPageCommand } from '../publish/presets';
import {
  AssetDialog,
  ContinuityDialog,
  DeletePanelDialog,
  DeleteSceneDialog,
  ImportDialog,
  RemoveLineDialog,
  ResolveIssueDialog,
  ScenePreviewDialog,
  SplitDialog,
} from './dialogs';
import { Inspector, type InspectorActions } from './Inspector';
import { LayersPanel } from './LayersPanel';
import { EpisodeDrawing } from './EpisodeDrawing';
import { creditsText, projectCredits } from '../catalog/client';
import { ResizableWorkspace, LayersDock } from './ResizableWorkspace';
import { ArtworkRevision } from './ArtworkRevision';
import { PanelDirector } from './PanelDirector';
import { NovelDialog } from './NovelDialog';
import { GenerateImageDialog } from './GenerateImageDialog';
import { PanelSizeDialog } from './PanelSizeDialog';
import { Publish } from './Publish';
import { ScriptSuggestDialog } from './suggest';
import { OptionsBar, Toolbar } from './Toolbar';
import { DraftReview, VariationStudio, type VariationSeed } from './variation';
import { Viewport } from './Viewport';
import { Navigator, ScriptEditor } from './WritePane';
import { ChoiceTabs } from './ChoiceTabs';
import { addLettering, LETTER_KINDS } from './Lettering';
import { EditorHelp } from './EditorHelp';
import { AboutDialog } from './About';
import type { LookField } from '../domain/types';

const workspaceChoices: { value: Workspace; label: string }[] = [
  { value: 'write', label: 'Write' }, { value: 'draw', label: 'Draw' }, { value: 'publish', label: 'Publish' },
];

const PsdDialog = lazy(() => import('./psdDialog').then((m) => ({ default: m.PsdDialog })));

type DialogState =
  | { kind: 'novel' }
  | { kind: 'revision'; panelId: ID; layerId: ID; hash: string }
  | { kind: 'import' }
  | { kind: 'generateImage'; prompt?: string; sceneId: ID; panelId: ID | null }
  | { kind: 'panelSize'; panelId: ID }
  | { kind: 'scene'; change: { sceneId: ID; characterId: ID; field: LookField; value: string } }
  | { kind: 'deletePanel'; panelId: ID }
  | { kind: 'deleteScene'; sceneId: ID }
  | { kind: 'removeLine'; lineId: ID }
  | { kind: 'resolve'; issueId: string }
  | { kind: 'help' }
  | { kind: 'continuity' }
  | { kind: 'split'; lineId: ID }
  | { kind: 'asset'; imagesOnly?: boolean; background?: boolean }
  | { kind: 'art'; initial?: ArtKind }
  | { kind: 'catalog'; query?: string; castTarget?: {characterId: ID; instanceId: ID}; initial?: CatalogCategory; backdropScope?: 'panel' | 'scene' | 'layer'; keepOpen?: boolean }
  | { kind: 'about' }
  | { kind: 'create'; source: CreateSource; target: CreateTarget }
  | { kind: 'sheet'; characterId: ID }
  | { kind: 'variation'; seed: VariationSeed }
  | { kind: 'draft'; draftId: ID }
  | { kind: 'transform' }
  | { kind: 'suggest' }
  | { kind: 'psd'; chapterId?: ID }
  | { kind: 'message'; title: string; message: ReactNode }
  | null;

const isTextTarget = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  !!t.closest('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]),textarea,select,[contenteditable="true"]');

let clipboard: ClipboardData = { pixels: null, layers: null };

export function Studio({
  initialEntry,
  store,
  renderer,
  theme,
  setTheme,
  onExit,
  onReopen,
  onSaveCopy,
}: {
  initialEntry?: 'novel' | 'import';
  store: EditorStore;
  renderer: RenderService;
  theme: ThemeSetting;
  setTheme: (t: ThemeSetting) => void;
  onExit: () => void;
  onReopen: () => void;
  onSaveCopy: () => void;
}) {
  const project = useEditor(store, (s) => s.project);
  const workspace = useEditor(store, (s) => s.workspace);
  const panelId = useEditor(store, (s) => s.panelId);
  const sceneId = useEditor(store, (s) => s.sceneId);
  const history = useEditor(store, (s) => s.history);
  const saveStatus = useEditor(store, (s) => s.saveStatus);
  const saveError = useEditor(store, (s) => s.saveError);
  const conflict = useEditor(store, (s) => s.conflict);
  const deleted = useEditor(store, (s) => s.deleted);
  const drawView = useEditor(store, (s) => s.drawView);
  const toast = useEditor(store, (s) => s.toast);
  const zoom = useEditor(store, (s) => s.zoom);
  const [focusCanvas, setFocusCanvas] = useState(false);
  const [inkAcross, setInkAcross] = useState(false);
  const [pageMode, setPageMode] = useState(false);
  const [sheet, setSheet] = useState<'tools' | 'layers' | 'cast' | 'story' | null>(null);
  useEffect(() => {
    setSheet(null);
  }, [workspace]);
  useEffect(() => {
    if (!sheet) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSheet(null);
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [sheet]);
  const [dialog, setDialog] = useState<DialogState>(initialEntry ? {kind: initialEntry} : null);
  const [leftTab, setLeftTab] = useState<'panel' | 'cast' | 'script'>(panelId && project.beats[project.panels[panelId].beatId]?.adaptation ? 'panel' : 'cast');
  const [rightTab, setRightTab] = useState<'props' | 'cast'>('props');
  const [renderMs, setRenderMs] = useState('');
  const [toastOn, setToastOn] = useState(false);
  useEffect(() => {
    try {
      localStorage.setItem('panelcraft.position.' + project.id, JSON.stringify({ workspace, drawView, scene: sceneId, panel: panelId }));
    } catch {
      /* Losing a view preference must not interrupt drawing. */
    }
  }, [project.id, workspace, drawView, sceneId, panelId]);
  const issues = useMemo(() => evaluateContinuity(project), [project]);
  const dialogOpen = useRef(false);
  dialogOpen.current = !!dialog;

  useEffect(() => resumePending(store), [store]);
  // Diagnostics hook for measurement runs (performance tests). Goes through the normal command path.
  useEffect(() => {
    (window as unknown as { __pc?: unknown }).__pc = {
      dispatch: (c: Parameters<EditorStore['dispatch']>[0]) => store.dispatch(c),
      raster: () => Math.round(800 * store.project.canvas.density),
      panels: () => Object.keys(store.project.panels).length,
      /** Painted tile hashes across all panels (test hook). */
      tiles: () => (JSON.stringify(Object.values(store.project.panels).map((p) => p.layers)).match(/"-?\d+,-?\d+":"[0-9a-f]{64}"/g) ?? []).join('|'),
    };
  }, [store]);
  useEffect(() => {
    if (!toast) return;
    setToastOn(true);
    const t = setTimeout(() => setToastOn(false), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const actions: InspectorActions = {
    reviseArtwork: (panelId,layerId,hash) => setDialog({kind:'revision',panelId,layerId,hash}),
    previewScene: (change) => setDialog({ kind: 'scene', change }),
    deletePanel: (id) => setDialog({ kind: 'deletePanel', panelId: id }),
    split: (lineId) => setDialog({ kind: 'split', lineId }),
    resolveIssue: (issueId) => setDialog({ kind: 'resolve', issueId }),
    browseArt: (initial, backdropScope) => setDialog(initial === 'backdrop' ? { kind: 'catalog', initial: 'background', backdropScope } : { kind: 'art', initial }),
    detach: (pid, instanceId) => void detach(pid, instanceId),
    newVariation: (characterId, opts) =>
      setDialog({
        kind: 'variation',
        seed: { characterId, direction: opts?.panelId ? project.beats[project.panels[opts.panelId].beatId]?.adaptation?.direction : undefined, target: opts?.panelId && opts.instanceId ? { panelId: opts.panelId, instanceId: opts.instanceId } : undefined },
      }),
    createCharacter: (from) => {
      const vt = versionTargetForSelection(store);
      setDialog({ kind: 'create', source: from, target: vt?.target ?? { kind: 'new' } });
    },
  };
  const castActions = {
    createCharacter: (from: CreateSource) => setDialog({ kind: 'create', source: from, target: versionTargetForSelection(store)?.target ?? { kind: 'new' } }),
    newVariation: (characterId: ID, opts?: { variantId?: ID }) => setDialog({ kind: 'variation', seed: { characterId, sourceVariantId: opts?.variantId } }),
    openSheet: (characterId: ID) => setDialog({ kind: 'sheet', characterId }),
    openDraft: (draftId: ID) => setDialog({ kind: 'draft', draftId }),
  };

  /** "Edit as independent copy": rasterize the linked character into a panel-only paint layer. */
  const detach = async (pid: ID, instanceId: ID) => {
    const { rasterizeLayer } = await import('../draw/ops');
    const layerId = findLayer(store.project.panels[pid].layers, '')?.layer.id;
    void layerId;
    const charLayer = (function find(ls: Layer[]): Layer | null {
      for (const l of ls) {
        if (l.kind === 'character' && l.instanceId === instanceId) return l;
        if (l.kind === 'group') {
          const h = find(l.children);
          if (h) return h;
        }
      }
      return null;
    })(store.project.panels[pid].layers);
    if (!charLayer) return;
    try {
      const tiles = await rasterizeLayer(store.project, store.assets, pid, charLayer.id);
      const lid = newId('ly');
      if (store.dispatch({ type: 'detachInstance', panelId: pid, instanceId, tiles, layerId: lid }).ok) {
        store.selectLayer(lid);
        store.toast('This placement is now an independent paint layer. The library art is unchanged.');
      }
    } catch (e) {
      store.toast(e instanceof Error ? e.message : String(e), 'error');
    }
  };

  // ---------- Selection / clipboard actions ----------
  const activePaint = (): ID | null => {
    const s = store.getState();
    if (!s.panelId || s.selection?.kind !== 'layer') return null;
    const l = findLayer(s.project.panels[s.panelId].layers, s.selection.layerId)?.layer;
    return l?.kind === 'paint' || s.maskEdit ? l!.id : null;
  };
  const withSurface = async (label: string, f: (surface: Awaited<ReturnType<typeof surfaceFor>>['surface']) => void, layerId = activePaint()) => {
    const s = store.getState();
    if (!s.panelId) return;
    if (!layerId) return store.toast('Select a paint layer first.', 'error');
    const target = s.maskEdit ? 'mask' : 'pixels';
    const sf = await surfaceFor(s.project, store.assets, s.panelId, layerId, target);
    f(sf.surface);
    const patch = await sf.surface.commit(store.assets, sf.previous, target === 'mask', sf.fill);
    if (Object.keys(patch).length) store.dispatch({ type: 'patchTiles', panelId: s.panelId, layerId, target, tiles: patch });
    else store.toast(`${label}: nothing changed.`);
  };
  const onSelectionAction = async (a: 'copy' | 'cut' | 'paste' | 'clear' | 'fill' | 'flipH' | 'flipV' | 'transform' | 'crop-character') => {
    const s = store.getState();
    if (!s.panelId) return;
    const sel = s.pixelSelection;
    try {
      if (a === 'crop-character') return setDialog({ kind: 'create', source: 'crop', target: { kind: 'new' } });
      if (a === 'transform') return setDialog({ kind: 'transform' });
      if (a === 'fill') return withSurface('Fill', (sf) => fillSelection(sf, s.maskEdit ? '#000' : s.tool.color, sel));
      if (a === 'clear') return withSurface('Clear', (sf) => clearSelection(sf, sel));
      if (a === 'flipH' || a === 'flipV') return withSurface('Flip', (sf) => flipPixels(sf, sel, a === 'flipH'));
      if (a === 'copy' || a === 'cut') {
        const lid = activePaint();
        if (lid) {
          const sf = await surfaceFor(s.project, store.assets, s.panelId, lid, 'pixels');
          clipboard = { pixels: copyPixels(sf.surface, sel), layers: null };
          if (a === 'cut') await withSurface('Cut', (x) => clearSelection(x, sel), lid);
          store.toast(a === 'cut' ? 'Cut pixels.' : 'Copied pixels.');
        } else if (s.selection?.kind === 'layer') {
          const l = findLayer(s.project.panels[s.panelId].layers, s.selection.layerId)?.layer;
          if (l && ['image', 'shape', 'adjustment', 'group', 'paint'].includes(l.kind)) {
            clipboard = { pixels: null, layers: [structuredClone(l)] };
            if (a === 'cut') store.dispatch({ type: 'removeLayer', panelId: s.panelId, layerId: l.id });
            store.toast(`${a === 'cut' ? 'Cut' : 'Copied'} layer “${l.name}”.`);
          }
        }
        return;
      }
      if (a === 'paste') {
        if (clipboard.layers) {
          store.dispatch({ type: 'pasteLayers', panelId: s.panelId, layers: clipboard.layers });
          return;
        }
        if (clipboard.pixels) {
          const id = newId('ly');
          if (!store.dispatch({ type: 'addLayer', panelId: s.panelId, layer: paintLayer(id, 'Pasted') }).ok) return;
          store.selectLayer(id);
          await withSurface('Paste', (sf) => pastePixels(sf, clipboard.pixels!), id);
        }
      }
    } catch (e) {
      store.toast(e instanceof Error ? e.message : String(e), 'error');
    }
  };

  // ---------- Reload / close safety ----------
  useEffect(() => {
    const keep = () => store.snapshotForUnload();
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      // Commit a field that is still being edited (title, notes) before taking the snapshot.
      const a = document.activeElement;
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) a.blur();
      store.endTypingGroup();
      if (!keep()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const onHide = () => void keep();
    const onVisibility = () => document.visibilityState === 'hidden' && keep();
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [store]);

  // ---------- Global shortcuts ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 's' && !e.shiftKey && !e.altKey) {
        // Works from text fields too: commit the field being edited, then report the real outcome.
        e.preventDefault();
        const field = isTextTarget(e.target) ? (e.target as HTMLElement) : null;
        if (field) {
          field.blur();
          field.focus();
        }
        store.endTypingGroup();
        void store
          .saveNow()
          .then((r) =>
            r.ok ? store.toast('Saved in this browser. Use “Download project” for a portable backup.') : store.toast(`Not saved: ${r.message}`, 'error'),
          );
        return;
      }
      if (dialogOpen.current || isTextTarget(e.target) || (e.target instanceof Element && e.target.closest('[role="dialog"]'))) return;
      if (mod && k === 'z') {
        e.preventDefault();
        e.shiftKey ? store.redo() : store.undo();
      } else if (mod && k === 'y') {
        e.preventDefault();
        store.redo();
      } else if (mod && (k === 'c' || k === 'x' || k === 'v') && store.getState().workspace === 'draw') {
        e.preventDefault();
        void onSelectionAction(k === 'c' ? 'copy' : k === 'x' ? 'cut' : 'paste');
      } else if (mod && k === 'd') {
        e.preventDefault();
        store.set({ pixelSelection: null });
      } else if (mod && k === 'j' && store.getState().workspace === 'draw') {
        e.preventDefault();
        void onSelectionAction('copy').then(() => onSelectionAction('paste'));
      } else if (e.key === 'Delete' && !mod && store.getState().workspace !== 'publish' && store.getState().selection?.kind === 'panel' && !store.getState().pixelSelection) {
        const id = store.getState().panelId;
        if (id) {
          e.preventDefault();
          setDialog({ kind: 'deletePanel', panelId: id });
        }
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && store.getState().workspace === 'draw') {
        const s = store.getState();
        if (s.pixelSelection) {
          e.preventDefault();
          void onSelectionAction('clear');
        } else if (s.selection?.kind === 'layer' && s.panelId) {
          const l = findLayer(s.project.panels[s.panelId].layers, s.selection.layerId)?.layer;
          if (l && !['character', 'lettering', 'prop', 'background'].includes(l.kind)) {
            e.preventDefault();
            store.dispatch({ type: 'removeLayer', panelId: s.panelId, layerId: l.id });
          }
        }
      } else if (!mod && e.key === 'Tab' && store.getState().workspace === 'draw' && e.shiftKey === false && (e.target as HTMLElement) === document.body) {
        // leave Tab for focus navigation
      } else if (mod && (e.key === '=' || e.key === '+' || e.key === '-' || e.key === '0')) {
        e.preventDefault();
        const z = store.getState().zoom;
        const cur = z === 'fit' ? 1 : z;
        store.set({ zoom: e.key === '0' ? 'fit' : Math.min(16, Math.max(0.1, cur * (e.key === '-' ? 1 / 1.25 : 1.25))) });
      } else if (!mod && (e.key === 'PageDown' || e.key === 'PageUp')) {
        const order = readingOrder(store.project);
        const i = order.indexOf(store.getState().panelId ?? '');
        const next = order[Math.max(0, Math.min(order.length - 1, i + (e.key === 'PageDown' ? 1 : -1)))];
        if (next) {
          e.preventDefault();
          store.selectPanel(next);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store]);

  const base = safeFileName(project.title);
  const downloadProject = async () => {
    try {
      downloadBlob(await serializeProject(store.project, (h) => store.assets.get(h)), `${base}.panelcraft`);
      store.toast('Downloaded a portable project file with all art, layers and the Character Library.');
    } catch (e) {
      setDialog({ kind: 'message', title: 'Download failed', message: e instanceof Error ? e.message : String(e) });
    }
  };
  const statusText = { saved: 'Saved locally', unsaved: 'Unsaved changes', saving: 'Saving…', failed: 'Save failed' }[saveStatus];
  const order = readingOrder(project);
  const loc = panelId ? locatePanel(project, panelId) : null;
  const pageInfo = pageFor(project, loc?.chapterId ?? project.scenes[sceneId]?.chapterId, panelId);
  const scenePanelIds = project.scenes[sceneId]?.beatIds.map((b) => project.beats[b].panelId) ?? [];

  const canGenerate = !!panelId || project.output.format === 'vertical';
  const openGenerator = () => setDialog({ kind: 'generateImage', sceneId, panelId });
  // Paged comics show and print a panel only through a page slot; a panel on no page needs placing.
  const paged = project.output.format === 'paged';
  const onSomePage = (pid: ID) => Object.values(project.printLayouts).some((l) => l.pages.some((pg) => pg.slots.some((s) => s.panelId === pid)));
  const offPage = paged && !!panelId && !onSomePage(panelId);
  const looseInChapter =
    offPage && loc
      ? project.chapters[loc.chapterId].sceneIds.flatMap((sid) => project.scenes[sid].beatIds.map((b) => project.beats[b].panelId)).filter((pid) => !onSomePage(pid)).length
      : 0;
  const placeOnPage = (pid: ID) => {
    try {
      if (store.dispatch({ type: 'batch', label: 'Put panel on a new page', commands: [placePanelOnPageCommand(store.project, sceneId, pid)] }).ok) {
        store.selectPanel(pid);
        store.set({ drawView: 'page' });
      }
    } catch (e) {
      store.toast(e instanceof Error ? e.message : String(e), 'error');
    }
  };

  const filmstrip = (
    <nav className="filmstrip" aria-label="Panels in this scene">
      {scenePanelIds.map((pid, i) => {
        const loose = paged && !onSomePage(pid);
        return (
          <button
            key={pid}
            className={'film-item' + (loose ? ' off-page' : '')}
            aria-current={pid === panelId}
            aria-label={`Panel ${i + 1}`}
            title={loose ? `Panel ${i + 1} is not on a page yet` : undefined}
            onClick={() => store.selectPanel(pid)}
          >
            <PanelThumb project={project} panelId={pid} renderer={renderer} width={120} alt="" />
            <span className="num">{i + 1}</span>
            {loose && <span className="off-page-tag">No page</span>}
            {issues.some((x) => x.panelId === pid) && <span className="warn-dot" title="Continuity warning" />}
          </button>
        );
      })}
      {paged ? (
        // In page-based comics new panels come from page frames, so "+" adds a page and asks for its layout.
        <AddPageButton store={store} sceneId={sceneId} label="Add page" className="film-add">
          <Plus size={16} aria-hidden="true" />
          <span className="film-add-label">Page</span>
        </AddPageButton>
      ) : (
        <button
          className="film-add"
          aria-label="Add panel"
          title="Add panel"
          onClick={() => {
            const at = (loc?.sceneId === sceneId ? loc.index + 1 : scenePanelIds.length) || 0;
            const r = store.dispatch({ type: 'insertBeat', sceneId, index: at });
            if (r.ok) store.selectPanel(r.project.beats[r.project.scenes[sceneId].beatIds[at]].panelId);
          }}
        >
          <Plus size={16} />
        </button>
      )}
    </nav>
  );

  const stage = (
    <div className="center">
      {workspace === 'draw' ? (
        <div className="canvas-head">
          <div className="canvas-actions canvas-bar">
            {/* View: which surface you draw on. */}
            {pageInfo && (
              <div className="view-switch seg" role="group" aria-label="Drawing view">
                <button aria-label="Draw on Page" aria-pressed={drawView === 'page' && !offPage} onClick={() => store.set({ drawView: 'page' })}>
                  <PanelsTopLeft size={13} aria-hidden="true" />
                  Page
                </button>
                <button aria-label="Draw Panel by Panel" aria-pressed={drawView === 'panel' || offPage} onClick={() => store.set({ drawView: 'panel' })} disabled={!panelId}>
                  <Square size={13} aria-hidden="true" />
                  Panel
                </button>
              </div>
            )}
            {project.output.format === 'vertical' && (
              <div className="seg" role="group" aria-label="Drawing surface">
                <button aria-pressed={!pageMode} onClick={() => setPageMode(false)}>
                  Panel
                </button>
                <button aria-pressed={pageMode} onClick={() => setPageMode(true)}>
                  Episode
                </button>
              </div>
            )}
            {/* Pages: navigate, add and ink across frames (paged comics only). */}
            {pageInfo && (
              <div className="bar-group page-nav" role="group" aria-label="Pages">
                <button
                  className="btn icon sm ghost"
                  aria-label="Previous page"
                  title="Previous page"
                  disabled={pageInfo.page === 0}
                  onClick={() => store.selectPanel(pageInfo.layout.pages[pageInfo.page - 1].slots[0]?.panelId ?? null)}
                >
                  <ChevronLeft size={15} />
                </button>
                <span className="page-count" title={pageInfo.layout.reading === 'rtl' ? 'Pages read right to left' : 'Pages read left to right'}>
                  {offPage ? 'No page' : `Page ${pageInfo.page + 1}/${pageInfo.layout.pages.length}`}
                </span>
                <button
                  className="btn icon sm ghost"
                  aria-label="Next page"
                  title="Next page"
                  disabled={pageInfo.page >= pageInfo.layout.pages.length - 1}
                  onClick={() => store.selectPanel(pageInfo.layout.pages[pageInfo.page + 1].slots[0]?.panelId ?? null)}
                >
                  <ChevronRight size={15} />
                </button>
                <AddPageButton store={store} sceneId={sceneId} />
                {drawView === 'page' && !offPage && (
                  <button
                    className="btn sm"
                    aria-pressed={inkAcross}
                    title={inkAcross ? 'Ink crosses frame edges. Turn off to keep brush and eraser inside the selected frame.' : 'Brush and eraser stay inside the selected frame. Turn on to ink across frame edges.'}
                    onClick={() => setInkAcross(!inkAcross)}
                  >
                    Ink across panels
                  </button>
                )}
              </div>
            )}
            <span className="spacer" />
            {/* Panel actions, then the canvas-only mode. */}
            <div className="bar-group" role="group" aria-label="Panel actions">
              {panelId && (
                <Menu label="Add text" icon={<Type size={13} />} className="btn sm text-menu">
                  {(close) => (
                    <>
                      {LETTER_KINDS.map(({ kind, label, hint, icon: Icon }) => (
                        <button key={kind} role="menuitem" onClick={() => (close(), void addLettering(store, panelId, kind))}>
                          <Icon size={14} aria-hidden="true" /> {label}
                          <span className="faint small menu-hint">{hint}</span>
                        </button>
                      ))}
                    </>
                  )}
                </Menu>
              )}
              {panelId && (
                <button className="btn sm" onClick={() => setDialog({ kind: 'panelSize', panelId })}>
                  <Ruler size={13} aria-hidden="true" /> Panel size
                </button>
              )}
              <button className="btn sm" disabled={!canGenerate} onClick={openGenerator} title={canGenerate ? undefined : 'Add a page to choose a panel'}>
                <Sparkles size={13} aria-hidden="true" /> Generate image
              </button>
            </div>
            <span className="bar-sep" aria-hidden="true" />
            <button
              className="btn sm ghost focus-toggle"
              aria-label="Focus canvas"
              title="Hide the side panels (Focus canvas)"
              aria-pressed={focusCanvas}
              onClick={() => {
                setSheet(null);
                setFocusCanvas(!focusCanvas);
              }}
            >
              {focusCanvas ? <Minimize2 size={14} aria-hidden="true" /> : <Maximize2 size={14} aria-hidden="true" />}
              <span className="compact-label">Focus</span>
            </button>
          </div>
          <OptionsBar store={store} onSelectionAction={onSelectionAction} />
        </div>
      ) : (
        <div className="canvas-actions canvas-bar">
          <span className="bar-title">Panel preview</span>
          <span className="spacer" />
          <button className="btn sm" disabled={!panelId} onClick={() => store.set({ workspace: 'draw', drawView: 'panel' })}>
            Draw this panel
          </button>
        </div>
      )}
      {workspace === 'draw' && pageInfo && drawView === 'page' && !offPage ? (
        <PageView inking={inkAcross} store={store} renderer={renderer} layout={pageInfo.layout} pageIndex={pageInfo.page} />
      ) : panelId && workspace === 'draw' && pageMode && project.output.format === 'vertical' ? (
        <EpisodeDrawing store={store} renderer={renderer} />
      ) : panelId && offPage ? (
        // The panel is on no page, so the page view can't show it: draw it on its own and offer to place it.
        <div className="stage-with-notice">
          <div className="notice warn off-page-notice" role="status">
            <span>
              <strong>{loc ? `Panel ${loc.index + 1}` : 'This panel'} is not on a page yet.</strong> You can draw it here, but it won't appear in the page view, print or PDF until it has a page.
            </span>
            <button className="btn sm primary" onClick={() => placeOnPage(panelId)}>
              Put it on a new page
            </button>
            {looseInChapter > 1 && loc && (
              <button
                className="btn sm"
                onClick={() => {
                  if (store.dispatch({ type: 'placeLoosePanels', chapterId: loc.chapterId }).ok) store.set({ drawView: 'page' });
                }}
              >
                Put all {looseInChapter} on pages
              </button>
            )}
          </div>
          <Viewport store={store} renderer={renderer} onStatus={setRenderMs} />
        </div>
      ) : panelId ? (
        <Viewport store={store} renderer={renderer} onStatus={setRenderMs} />
      ) : project.output.format === 'paged' ? (
        <div className="viewport">
          <div className="empty-state" style={{ maxWidth: 440 }}>
            <p>This chapter has no pages yet. Add a page and choose its layout; every frame becomes a panel you can draw and letter.</p>
            <AddPageButton store={store} sceneId={sceneId} className="btn primary" />
          </div>
        </div>
      ) : (
        <div className="viewport">
          <div className="empty-state" style={{ maxWidth: 440 }}>
            <p>This scene has no panels yet.</p>
            <div className="row" style={{ justifyContent: 'center' }}>
              <button className="btn primary" onClick={() => setDialog({ kind: 'import' })}>
                Paste a script…
              </button>
              <button className="btn" onClick={() => store.dispatch({ type: 'insertBeat', sceneId, index: 0 }).ok && store.selectScene(sceneId)}>
                Add a panel
              </button>
            </div>
          </div>
        </div>
      )}
      {filmstrip}
    </div>
  );

  return (
    <>
      <div
        className={'studio ' + (workspace === 'draw' && focusCanvas ? ' canvas-focus' : '')}
        data-sheet={sheet}
        data-workspace={workspace}
      >
        <header className="editor-header">
          <div className="editor-document">
            <button className="btn ghost sm" onClick={onExit} aria-label="Back to projects">
              <ArrowLeft size={14} />
            </button>
            <span className="brand">
              <span className="brand-mark">P</span>
            </span>
            <h1 className="sr-only" tabIndex={-1}>
              {project.title}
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
            <span className={`save-pill ${saveStatus}`} role="status" aria-live="polite">
              {statusText}
            </span>
            <span className="spacer" />
            <button
              className="btn ghost icon"
              onClick={() => store.undo()}
              disabled={!history.past.length}
              title={`Undo ${history.past.at(-1)?.label ?? ''} (Ctrl/Cmd+Z)`}
              aria-label="Undo"
            >
              <Undo2 size={15} />
            </button>
            <button
              className="btn ghost icon"
              onClick={() => store.redo()}
              disabled={!history.future.length}
              title={`Redo ${history.future.at(-1)?.label ?? ''} (Ctrl/Cmd+Shift+Z)`}
              aria-label="Redo"
            >
              <Redo2 size={15} />
            </button>
            <Menu label="File" icon={<FileUp size={14} />}>
              {(close) => (
                <>
                  <button role="menuitem" onClick={() => (close(), void downloadProject())}>
                    <Download size={14} /> Download project (.panelcraft)
                  </button>
                  <button
                    role="menuitem"
                    onClick={() => (
                      close(),
                      downloadBlob(new Blob([printScript(project) + '\n'], { type: 'text/plain' }), `${base}-script.txt`)
                    )}
                  >
                    Download script (.txt)
                  </button>
                  <button role="menuitem" onClick={() => (close(), setDialog({ kind: 'psd' }))}>
                    Photoshop (PSD) import / export…
                  </button>
                  <button role="menuitem" onClick={() => (close(), store.set({ workspace: 'publish' }))}>
                    Export webtoon / print / PDF…
                  </button>
                  {Object.values(project.assets).some((a) => a.license) && (
                    <button
                      role="menuitem"
                      onClick={() => {
                        close();
                        downloadBlob(
                          new Blob([creditsText(project.title, projectCredits(project))], { type: 'text/plain' }),
                          base + '-credits.txt',
                        );
                      }}
                    >
                      Download artwork credits
                    </button>
                  )}
                </>
              )}
            </Menu>
            <button className="editor-help" onClick={() => setDialog({ kind: 'help' })}>
              <CircleHelp size={16} /> Help
            </button>
          </div>
          <nav className="editor-navigation" aria-label="Editor navigation">
            <ChoiceTabs
              appearance="underline"
              label="Workspace"
              panelId="editor-workspace"
              choices={workspaceChoices}
              selected={workspace}
              onSelect={(w) => store.set({ workspace: w })}
            />
            <div className="editor-actions">
              {workspace === 'draw' && (
                <button className="library-launch" title="Backgrounds, cast, props and effects" onClick={() => setDialog({ kind: 'catalog', keepOpen: true })}>
                  <Images size={14} aria-hidden="true" /> Library
                </button>
              )}
              <Menu label="Insert" icon={<Plus size={14} />}>
                {(close) => (
                  <>
                    <button role="menuitem" onClick={() => (close(), setDialog({ kind: 'novel' }))}>
                      Adapt a novel excerpt…
                    </button>
                    <button role="menuitem" onClick={() => (close(), setDialog({ kind: 'import' }))}>
                      Paste script…
                    </button>
                    <button role="menuitem" onClick={() => (close(), setDialog({ kind: 'catalog' }))}>
                      Open artwork catalog (backgrounds, cast, props, effects)…
                    </button>
                    <button role="menuitem" onClick={() => (close(), setDialog({ kind: 'art' }))}>
                      Backdrop, effect or prop from the library…
                    </button>
                    <button
                      role="menuitem"
                      disabled={!canGenerate}
                      onClick={() => {
                        close();
                        openGenerator();
                      }}
                    >
                      Generate image…
                    </button>
                    <button role="menuitem" onClick={() => (close(), setDialog({ kind: 'asset' }))}>
                      Upload artwork (image, backdrop, prop)…
                    </button>
                    <button
                      role="menuitem"
                      onClick={() => (close(), setDialog({ kind: 'create', source: 'import', target: { kind: 'new' } }))}
                    >
                      New character from image…
                    </button>
                    <hr />
                    {LETTER_KINDS.map(({ kind, label, hint, icon: Icon }) => (
                      <button key={kind} role="menuitem" disabled={!panelId} onClick={() => (close(), panelId && void addLettering(store, panelId, kind))}>
                        <Icon size={14} aria-hidden="true" /> {label}
                        <span className="faint small menu-hint">{hint}</span>
                      </button>
                    ))}
                    <button role="menuitem" onClick={() => (close(), setDialog({ kind: 'suggest' }))}>
                      Script suggestions (AI)…
                    </button>
                  </>
                )}
              </Menu>
              <Menu label="More" icon={<Ellipsis size={14} />}>
                {(close) => (
                  <>
                    <button role="menuitem" onClick={() => (close(), setDialog({ kind: 'continuity' }))}>
                      Continuity{issues.length ? ` (${issues.length})` : ''}
                    </button>
                    <button
                      role="menuitem"
                      onClick={() => {
                        close();
                        setTheme(theme === 'system' ? 'dark' : theme === 'dark' ? 'light' : 'system');
                      }}
                    >
                      {theme === 'dark' ? <Moon size={15} /> : theme === 'light' ? <Sun size={15} /> : <SunMoon size={15} />}
                      Theme · {theme}
                    </button>
                    <button
                      role="menuitem"
                      onClick={() => {
                        close();
                        setDialog({
                          kind: 'message',
                          title: 'Diagnostics',
                          message: (
                            <p>
                              Revision {project.revision} · {history.past.length} undo steps · Render {renderMs || 'pending'}
                            </p>
                          ),
                        });
                      }}
                    >
                      Diagnostics
                    </button>
                    <hr />
                    <button role="menuitem" onClick={() => (close(), setDialog({ kind: 'about' }))}>
                      <Info size={14} /> About PanelCraft
                    </button>
                  </>
                )}
              </Menu>
            </div>
            {issues.length > 0 && (
              <button className="continuity-link" onClick={() => setDialog({ kind: 'continuity' })}>
                Continuity <span className="chip warn">{issues.length}</span>
              </button>
            )}
          </nav>
        </header>

        {workspace !== 'publish' && (
          <nav className="compact-controls" aria-label="Workspace panels">
            {(workspace === 'draw' ? (['tools', 'cast', 'layers'] as const) : (['story', 'layers'] as const)).map((k) => (
              <button key={k} className="btn sm" aria-pressed={sheet === k} onClick={() => setSheet(sheet === k ? null : k)}>
                {k === 'layers' && workspace === 'write' ? 'Properties' : k[0].toUpperCase() + k.slice(1)}
              </button>
            ))}
            {workspace === 'draw' && (
              <button className="btn sm phone-library" onClick={() => setDialog({ kind: 'catalog', keepOpen: true })}>
                Library
              </button>
            )}
            {sheet && (
              <button className="btn sm" onClick={() => setSheet(null)}>
                Close drawer
              </button>
            )}
          </nav>
        )}
        {workspace === 'write' && (
          <ResizableWorkspace workspace="write">
            <aside className="dock" aria-label="Story navigator">
              <div className="dock-body">
                <Navigator store={store} onDeleteScene={(sid) => setDialog({ kind: 'deleteScene', sceneId: sid })} />
              </div>
            </aside>
            <section className="script-col" aria-label="Script">
              <ScriptEditor
                onDeletePanel={actions.deletePanel}
                onResizePanel={(id) => setDialog({ kind: 'panelSize', panelId: id })}
                store={store}
                onImport={() => setDialog({ kind: 'import' })}
                onRemoveLine={(lineId) => setDialog({ kind: 'removeLine', lineId })}
                onCatalog={() => setDialog({ kind: 'catalog', initial: 'background' })}
              />
            </section>
            {stage}
            <aside className="dock right" aria-label="Properties and cast">
              <div className="dock-tabs" role="tablist">
                <button role="tab" aria-selected={rightTab === 'props'} onClick={() => setRightTab('props')}>
                  <PanelsTopLeft size={13} /> Properties
                </button>
                <button role="tab" aria-selected={rightTab === 'cast'} onClick={() => setRightTab('cast')}>
                  <Users size={13} /> Cast
                </button>
              </div>
              <div className="dock-body">
                {rightTab === 'props' ? <Inspector store={store} actions={actions} /> : <CastDrawer store={store} actions={castActions} />}
              </div>
            </aside>
          </ResizableWorkspace>
        )}
        {workspace === 'draw' && (
          <ResizableWorkspace workspace="draw" focused={focusCanvas}>
            <Toolbar store={store} />
            <aside className="dock" aria-label="Cast and script">
              <div className="dock-tabs" role="tablist">
                <button role="tab" aria-selected={leftTab === 'panel'} onClick={() => setLeftTab('panel')}>
                  <Clapperboard size={13} aria-hidden="true" /> Direct panel
                </button>
                <button role="tab" aria-selected={leftTab === 'cast'} onClick={() => setLeftTab('cast')}>
                  <Users size={13} aria-hidden="true" /> Cast
                </button>
                <button role="tab" aria-selected={leftTab === 'script'} onClick={() => setLeftTab('script')}>
                  <BookOpenText size={13} aria-hidden="true" /> Script
                </button>
              </div>
              <div className="dock-body">
                {leftTab === 'panel' ? <PanelDirector store={store} onAdapt={() => setDialog({kind:'novel'})}
                  onImport={() => setDialog({kind:'asset',background:true})}
                  onLibrary={query=>setDialog({kind:'catalog',initial:'background',backdropScope:'panel',query})}
                  onGenerate={prompt=>setDialog({kind:'generateImage',sceneId,panelId,prompt})}
                  onKit={castTarget=>setDialog({kind:'catalog',initial:'character',castTarget})}
                  onArt={(characterId,instanceId,source)=>setDialog({kind:'create',source,target:{kind:'variant',characterId,instanceId}})}
                  onVariation={(characterId,instanceId)=>actions.newVariation(characterId,{panelId:panelId!,instanceId})}
                  onDraft={draftId=>setDialog({kind:'draft',draftId})}
                  onInspect={()=>{if (sheet) setSheet('layers');}} /> : leftTab === 'cast' ? (
                  <CastDrawer store={store} actions={castActions} />
                ) : (
                  <ScriptEditor
                    onDeletePanel={actions.deletePanel}
                    store={store}
                    onImport={() => setDialog({ kind: 'import' })}
                    onRemoveLine={(lineId) => setDialog({ kind: 'removeLine', lineId })}
                    onCatalog={() => setDialog({ kind: 'catalog', initial: 'background' })}
                  />
                )}
              </div>
            </aside>
            {stage}
            <LayersDock layers={<LayersPanel store={store} onAddImages={() => setDialog({ kind: 'asset', imagesOnly: true })} />} properties={<Inspector store={store} actions={actions} />} />
          </ResizableWorkspace>
        )}
        {workspace === 'publish' && (
          <Publish store={store} renderer={renderer} onExportPsd={(chapterId) => setDialog({ kind: 'psd', chapterId })} />
        )}

        <footer className="statusbar">
          {loc ? (
            <span>
              {project.chapters[loc.chapterId].title} · {project.scenes[loc.sceneId].title} · panel {loc.index + 1}/{project.scenes[loc.sceneId].beatIds.length} ·{' '}
              {order.length} panels total
            </span>
          ) : (
            <span>{project.scenes[sceneId]?.title}</span>
          )}
          {pageInfo && !offPage && (
            <span>
              Page {pageInfo.page + 1} of {pageInfo.layout.pages.length} · reads {pageInfo.layout.reading === 'rtl' ? 'right to left' : 'left to right'}
            </span>
          )}
          {workspace === 'draw' && <span>Zoom {zoom === 'fit' ? 'fit' : `${Math.round(zoom * 100)}%`}</span>}
          <span>
            {Object.keys(project.characters).length} characters · {Object.keys(project.variants).length} variants
          </span>
          <span className="spacer" />
        </footer>
      </div>

      {deleted && (
        <div className="toast error" role="alert" style={{ bottom: 70 }}>
          This comic was deleted, so changes here are not saved.{' '}
          <button className="btn sm primary" onClick={onSaveCopy}>
            Save as a new comic
          </button>
        </div>
      )}
      {conflict && (
        <div className="toast error" role="alert" style={{ bottom: 70 }}>
          Another tab saved a newer version. Autosave is paused here.{' '}
          <button className="btn sm" onClick={onReopen}>
            Reopen saved version
          </button>{' '}
          <button className="btn sm primary" onClick={onSaveCopy}>
            Save mine as a copy
          </button>
        </div>
      )}
      {saveStatus === 'failed' && (
        <div className="toast error" role="alert" style={{ bottom: 70 }}>
          Saving failed{saveError ? ` (${saveError})` : ''}. Your work is still open.{' '}
          <button className="btn sm primary" onClick={downloadProject}>
            Download backup now
          </button>{' '}
          <button className="btn sm" onClick={() => void store.flush()}>
            Retry
          </button>
        </div>
      )}
      {toast && toastOn && (
        <div className={`toast ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
          {toast.text}
        </div>
      )}

      {dialog?.kind === 'panelSize' && <PanelSizeDialog store={store} panelId={dialog.panelId} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'import' && <ImportDialog store={store} renderer={renderer} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'scene' && <ScenePreviewDialog store={store} renderer={renderer} change={dialog.change} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'deletePanel' && <DeletePanelDialog store={store} panelId={dialog.panelId} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'deleteScene' && <DeleteSceneDialog store={store} sceneId={dialog.sceneId} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'removeLine' && <RemoveLineDialog store={store} lineId={dialog.lineId} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'resolve' && <ResolveIssueDialog store={store} renderer={renderer} issueId={dialog.issueId} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'help' && (
        <EditorHelp
          issueCount={issues.length}
          saveProblem={
            deleted
              ? 'This project was deleted. Save it as a new comic to keep your edits.'
              : conflict
                ? 'Another tab saved a newer version. Save your edits as a copy or reopen the saved version.'
                : saveStatus === 'failed'
                  ? saveError || 'Autosave failed. Download a project backup and retry.'
                  : null
          }
          onContinuity={() => setDialog({ kind: 'continuity' })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'continuity' && (
        <ContinuityDialog store={store} onClose={() => setDialog(null)} onResolve={(issueId) => setDialog({ kind: 'resolve', issueId })} />
      )}
      {dialog?.kind === 'split' && <SplitDialog store={store} lineId={dialog.lineId} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'asset' && <AssetDialog store={store} imagesOnly={dialog.imagesOnly} background={dialog.background} onClose={() => setDialog(null)}
        onCatalog={() => setDialog({ kind: 'catalog', initial: 'background', backdropScope: 'layer', keepOpen: true })} />}
      {dialog?.kind === 'catalog' && <CatalogDialog store={store} initialQuery={dialog.query} castTarget={dialog.castTarget} backdropScope={dialog.backdropScope} keepOpen={dialog.keepOpen} initial={dialog.initial} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'art' && <ArtLibraryDialog store={store} initialKind={dialog.initial} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'about' && <AboutDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === 'create' && <CreateCharacterDialog store={store} source={dialog.source} target={dialog.target} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'sheet' && (
        <CharacterSheetDialog
          store={store}
          characterId={dialog.characterId}
          onClose={() => setDialog(null)}
          onCreate={(target, source) => setDialog({ kind: 'create', source, target })}
          onVariation={(variantId) => setDialog({ kind: 'variation', seed: { characterId: dialog.characterId, sourceVariantId: variantId } })}
        />
      )}
      {dialog?.kind === 'revision' && <ArtworkRevision store={store} renderer={renderer} panelId={dialog.panelId} layerId={dialog.layerId} hash={dialog.hash} onClose={()=>setDialog(null)} />}
      {dialog?.kind === 'novel' && <NovelDialog store={store} sceneId={sceneId} onClose={() => setDialog(null)} onStaged={() => { setLeftTab('panel'); setDialog(null); }} />}
      {dialog?.kind === 'generateImage' && <GenerateImageDialog store={store} initialPrompt={dialog.prompt} panelId={dialog.panelId} sceneId={dialog.sceneId} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'variation' && <VariationStudio store={store} seed={dialog.seed} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'draft' && (
        <DraftReview
          store={store}
          renderer={renderer}
          draftId={dialog.draftId}
          onClose={() => setDialog(null)}
          onEditRequest={(seed) => setDialog({ kind: 'variation', seed })}
        />
      )}
      {dialog?.kind === 'transform' && (
        <TransformDialog
          onClose={() => setDialog(null)}
          onApply={(t) => void withSurface('Transform', (sf) => transformPixels(sf, store.getState().pixelSelection, t))}
        />
      )}
      {dialog?.kind === 'suggest' && <ScriptSuggestDialog store={store} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'psd' && (
        <Suspense
          fallback={
            <div className="toast" role="status">
              Loading Photoshop tools…
            </div>
          }
        >
          <PsdDialog store={store} renderer={renderer} chapterId={dialog.chapterId} onClose={() => setDialog(null)} />
        </Suspense>
      )}
      {dialog?.kind === 'message' && <MessageDialog title={dialog.title} message={dialog.message} onClose={() => setDialog(null)} />}
    </>
  );
}

function Menu({ label, icon, children, className = 'btn sm' }: { label: string; icon: ReactNode; children: (close: () => void) => ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        ref.current?.querySelector('button')?.focus();
      }
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <span
      className="menu"
      ref={ref}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
        if (!open && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        e.preventDefault();
        e.stopPropagation();
        const key = e.key;
        const active = document.activeElement;
        setOpen(true);
        requestAnimationFrame(() => {
          const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])];
          if (!items.length) return;
          const i = items.findIndex((item) => item === active);
          const next =
            key === 'Home'
              ? 0
              : key === 'End'
                ? items.length - 1
                : key === 'ArrowDown'
                  ? (i + 1) % items.length
                  : i <= 0
                    ? items.length - 1
                    : i - 1;
          items[next]?.focus();
        });
      }}
    >
      <button className={className} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {icon} {label}
      </button>
      {open && (
        <div className="menu-pop" role="menu">
          {children(() => {
            ref.current?.querySelector('button')?.focus();
            setOpen(false);
          })}
        </div>
      )}
    </span>
  );
}

function TransformDialog({
  onClose,
  onApply,
}: {
  onClose: () => void;
  onApply: (t: { dx: number; dy: number; scaleX: number; scaleY: number; rotation: number }) => void;
}) {
  const [t, setT] = useState({ dx: 0, dy: 0, scaleX: 1, scaleY: 1, rotation: 0 });
  const f = (k: keyof typeof t, label: string, step = 1) => (
    <div className="field">
      <label htmlFor={`tf-${k}`}>{label}</label>
      <input id={`tf-${k}`} type="number" step={step} value={t[k]} onChange={(e) => setT({ ...t, [k]: Number(e.target.value) })} />
    </div>
  );
  return (
    <Modal
      title="Transform selection"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={() => (onApply(t), onClose())}>
            Apply
          </button>
        </>
      }
    >
      <p className="muted small">
        Moves, scales or rotates the selected pixels of the active paint layer (or the whole layer with no selection). Values are in raster pixels.
      </p>
      {f('dx', 'Move X')}
      {f('dy', 'Move Y')}
      {f('scaleX', 'Scale X', 0.05)}
      {f('scaleY', 'Scale Y', 0.05)}
      {f('rotation', 'Rotate (°)')}
      <div className="row">
        <button className="btn sm" onClick={() => setT({ ...t, scaleX: -t.scaleX })}>
          Flip horizontal
        </button>
        <button className="btn sm" onClick={() => setT({ ...t, scaleY: -t.scaleY })}>
          Flip vertical
        </button>
      </div>
    </Modal>
  );
}
