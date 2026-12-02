import { useMemo, useState } from 'react';
import { zipSync } from 'fflate';
import { useEditor, type EditorStore } from '../app/store';
import { newId } from '../domain/commands';
import { groupLayer } from '../domain/layers';
import type { ID } from '../domain/types';
import { chapterPanels, locatePanel } from '../domain/resolve';
import { exportPagePsd, exportPanelPsd, inspectPsd, preflightPsdExport, psdToLayers, type PsdImportPlan } from '../interchange/psd';
import { downloadBlob, safeFileName } from '../render/canvasExport';
import { buildRenderPlan } from '../render/plan';
import { metrics, type RenderService } from '../render/service';
import { Modal } from './common';

export function PsdDialog({ store, renderer, chapterId, onClose }: {
  store: EditorStore;
  renderer: RenderService;
  chapterId?: ID;
  onClose: () => void;
}) {
  const project = useEditor(store, (s) => s.project);
  const activePanelId = useEditor(store, (s) => s.panelId);
  const panels = useMemo(() => chapterId ? chapterPanels(project, chapterId) : null, [project, chapterId]);
  const [chosenPanelId, setChosenPanelId] = useState(activePanelId);
  const panelIndex = panels ? Math.max(0, panels.findIndex((panel) => panel.id === chosenPanelId)) : -1;
  const panelId = panels ? panels[panelIndex]?.id : activePanelId;
  const sceneId = useEditor(store, (s) => s.sceneId);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [inspect, setInspect] = useState<PsdImportPlan | null>(null);
  const [fileName, setFileName] = useState('');
  const pre = useMemo(() => (panelId ? preflightPsdExport(buildRenderPlan(project, panelId, metrics())) : null), [project, panelId]);
  const layouts = Object.values(project.printLayouts).filter((layout) => !chapterId || layout.chapterId === chapterId);
  const chapterTitle = chapterId && project.chapters[chapterId]?.title;
  const base = safeFileName(chapterTitle ? `${project.title}-${chapterTitle}` : project.title);
  const doRun = async (f: () => Promise<void>) => {
    setBusy(true);
    setErr(null);
    try {
      await f();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const importIt = () =>
    doRun(async () => {
      if (!inspect) return;
      const { layers, height } = await psdToLayers(inspect, store.assets, project.canvas.density);
      const scene = project.scenes[sceneId];
      const at = panelId && locatePanel(project, panelId)?.sceneId === sceneId ? locatePanel(project, panelId)!.index + 1 : scene.beatIds.length;
      const pid = newId('panel');
      const gid = newId('ly');
      const r = store.dispatch({
        type: 'batch',
        label: `Import ${fileName}`,
        commands: [
          { type: 'insertBeat', sceneId, index: at, height, stage: [], panelId: pid },
          { type: 'addLayer', panelId: pid, layer: groupLayer(gid, fileName.replace(/\.psd$/i, ''), layers) },
        ],
      });
      if (!r.ok) throw new Error(r.error);
      store.selectPanel(pid, { kind: 'layer', layerId: gid, also: [] });
      store.toast(`Imported ${inspect.layers} PSD layers into a new panel.`);
      onClose();
    });
  return (
    <Modal title={chapterId ? 'Export PSD' : 'Photoshop (PSD)'} onClose={onClose} size={chapterId ? undefined : 'wide'} footer={<button className="btn" onClick={onClose}>Close</button>}>
      {err && <div role="alert" className="notice error">{err}</div>}
      <div className={chapterId ? 'stack' : 'grid2'}>
        <div className="card stack">
          <h3>{chapterTitle || 'Export'}</h3>
          {panels && (panels.length ? (
            <label className="stack small">
              Panel
              <select value={panelId ?? ''} onChange={(e) => setChosenPanelId(e.target.value)}>
                {panels.map((panel, i) => (
                  <option key={panel.id} value={panel.id}>Panel {i + 1} · {project.scenes[project.beats[panel.beatId].sceneId].title}</option>
                ))}
              </select>
            </label>
          ) : <p className="small muted">Add a panel to this chapter to export its artwork.</p>)}
          <p className="small muted">Layered 8-bit RGB PSD. Paint layers, groups, order, visibility, opacity, blend modes, clipping and raster masks are kept. Characters, props, shapes and lettering become named raster layers (they stay editable in the .panelcraft file).</p>
          {pre && (
            <div className="small">
              {pre.rasterized.length > 0 && <div className="notice info">As raster layers: {pre.rasterized.join(', ')}</div>}
              {pre.bakedEffects.length > 0 && <div className="notice">Effects baked into pixels: {pre.bakedEffects.join(', ')}</div>}
              {pre.compositeOnly.length > 0 && <div className="notice">Adjustment layers are not exported as layers; their result is only in the embedded composite: {pre.compositeOnly.join(', ')}</div>}
            </div>
          )}
          <button
            className="btn primary"
            disabled={!panelId || busy}
            onClick={() =>
              doRun(async () => {
                if (!panelId) return;
                const number = (panels ? panelIndex : locatePanel(project, panelId)?.index ?? 0) + 1;
                downloadBlob(await exportPanelPsd(project, panelId, renderer.resources), `${base}-panel-${number}.psd`);
              })
            }
          >
            {chapterId ? 'Export panel as PSD' : 'Export current panel'}
          </button>
          {layouts.map((l) => (
            <div className="row" key={l.id}>
              <span className="small">
                {l.name}{!chapterId && ` · ${project.chapters[l.chapterId]?.title ?? 'deleted chapter'}`}
              </span>
              <button
                className="btn sm"
                disabled={busy}
                onClick={() =>
                  doRun(async () => {
                    const files: Record<string, Uint8Array> = {};
                    for (let i = 0; i < l.pages.length; i++) files[`${base}-page-${String(i + 1).padStart(3, '0')}.psd`] = new Uint8Array(await (await exportPagePsd(project, l.pages[i], l.template, renderer.resources)).arrayBuffer());
                    if (l.pages.length === 1) downloadBlob(new Blob([Object.values(files)[0] as BlobPart]), Object.keys(files)[0]);
                    else downloadBlob(new Blob([zipSync(files, { level: 0 }) as BlobPart], { type: 'application/zip' }), `${base}-pages-psd.zip`);
                  })
                }
              >
                Export {l.pages.length} page{l.pages.length === 1 ? '' : 's'}
              </button>
            </div>
          ))}
          {chapterId && !layouts.length && <p className="faint small">For page-sized PSDs, create a layout in Print pages &amp; PDF.</p>}
          {!chapterId && <p className="faint small">See docs/psd-compatibility.md for what was verified in an independent reader.</p>}
        </div>
        {!chapterId && <div className="card stack">
          <h3>Import</h3>
          <p className="small muted">8-bit RGB PSD up to 200 MiB (256 MiB decoded). Imported into a new panel in this scene as a group of paint layers.</p>
          <input
            type="file"
            accept=".psd,image/vnd.adobe.photoshop"
            aria-label="Choose a PSD file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setFileName(f.name);
              void doRun(async () => setInspect(await inspectPsd(f)));
            }}
          />
          {inspect && (
            <div className="stack small">
              <span>
                {inspect.width}×{inspect.height}, {inspect.layers} layers
              </span>
              {inspect.blocking.map((b, i) => (
                <div key={i} className="notice error">
                  {b}
                </div>
              ))}
              {inspect.flattened.length > 0 && <div className="notice">Imported as pixels only: {inspect.flattened.join('; ')}</div>}
              {inspect.skipped.length > 0 && <div className="notice info">Skipped: {inspect.skipped.join('; ')}</div>}
              <button className="btn primary" disabled={busy || inspect.blocking.length > 0} onClick={importIt}>
                Import into a new panel
              </button>
            </div>
          )}
        </div>}
      </div>
    </Modal>
  );
}
