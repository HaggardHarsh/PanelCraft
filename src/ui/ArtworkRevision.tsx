import { useEffect, useRef, useState } from 'react';
import { produce } from 'immer';
import { ai, idempotencyKey } from '../ai/client';
import { compositePatch, providerMask, toPng } from '../ai/pose';
import type { EditorStore } from '../app/store';
import { findLayer } from '../domain/layers';
import type { AssetMeta, ID, Project } from '../domain/types';
import { IMAGE_CANDIDATES } from '../ai/protocol';
import { sha256Hex } from '../persistence/hash';
import type { RenderService } from '../render/service';
import { blobToDataUrl, Modal, PanelThumb } from './common';
import { CapabilityBanner, MaskPainter, useCapabilities } from './variation';

export function ArtworkRevision({
  store,
  renderer,
  panelId,
  layerId,
  hash,
  onClose,
}: {
  store: EditorStore;
  renderer: RenderService;
  panelId: ID;
  layerId: ID;
  hash: string;
  onClose: () => void;
}) {
  const { report, error: unavailable } = useCapabilities();
  const mask = useRef<HTMLCanvasElement | null>(null);
  const pending = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [prompt, setPrompt] = useState('');
  const [previews, setPreviews] = useState<{ project: Project; meta: AssetMeta; url: string }[]>([]);
  const [chosen, setChosen] = useState(0);
  const preview = previews[chosen] ?? null;
  useEffect(() => () => previews.forEach((p) => URL.revokeObjectURL(p.url)), [previews]);
  useEffect(() => () => pending.current?.abort(), []);
  const source = store.assets.get(hash);
  const url = store.assets.url(hash);
  async function revise() {
    if (!source || !mask.current || pending.current) return;
    const canvas = mask.current;
    const ctx = canvas.getContext('2d')!;
    if (!ctx.getImageData(0, 0, canvas.width, canvas.height).data.some((v, i) => i % 4 === 3 && v !== 0)) {
      setError('Paint the area you want to change.');
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    try {
      const input = await toPng(source);
      const painted = new OffscreenCanvas(canvas.width, canvas.height);
      painted.getContext('2d')!.drawImage(canvas, 0, 0);
      const job = await ai.createJob(
        {
          operation: 'image.edit',
          prompt: prompt.trim(),
          background: 'transparent',
          candidates: IMAGE_CANDIDATES,
          image: { label: 'Artwork', dataUrl: await blobToDataUrl(input.blob) },
          mask: {
            label: 'Area to change',
            dataUrl: await blobToDataUrl(await providerMask(painted, input.width, input.height)),
          },
        },
        idempotencyKey(),
        controller.signal,
      );
      const result = await ai.wait(job.id, controller.signal);
      if (result.result?.kind !== 'image') throw new Error(result.error || 'Revision did not finish.');
      const original = new OffscreenCanvas(canvas.width, canvas.height);
      const img = new Image();
      img.src = url!;
      await img.decode();
      original.getContext('2d')!.drawImage(img, 0, 0);
      const base = await original.convertToBlob();
      const out: { project: Project; meta: AssetMeta; url: string }[] = [];
      for (const raw of await ai.results(result)) {
        // Pixels outside the painted area are always kept from the original.
        const patched = await compositePatch(base, raw, painted, 0);
        const meta: AssetMeta = {
          ...store.project.assets[hash],
          hash: await sha256Hex(new Uint8Array(await patched.arrayBuffer())),
          mime: 'image/png',
          provenance: 'AI revision with ' + result.result.model,
        };
        if (controller.signal.aborted) return;
        store.assets.add(meta.hash, patched);
        const project = produce(store.project, (draft) => {
          draft.assets[meta.hash] = meta;
          const layer = findLayer(draft.panels[panelId].layers, layerId)?.layer;
          if (layer?.kind === 'background' || layer?.kind === 'image') layer.asset = meta.hash;
          draft.revision++;
        });
        out.push({ project, meta, url: URL.createObjectURL(patched) });
      }
      setChosen(0);
      setPreviews(out);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : String(e));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  function apply() {
    if (!preview) return;
    const r = store.dispatch({
      type: 'batch',
      label: 'Revise panel artwork',
      commands: [
        { type: 'registerAsset', meta: preview.meta },
        { type: 'reviseArtwork', panelId, layerId, asset: preview.meta.hash },
      ],
    });
    if (r.ok) onClose();
    else setError(r.error);
  }
  return (
    <Modal
      title="Revise artwork"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          {preview ? (
            <button className="btn primary" onClick={apply}>
              Apply to this panel
            </button>
          ) : (
            <button
              className="btn primary"
              disabled={
                busy || !source || !prompt.trim() || !report?.enabled || !report.capabilities['image.edit']?.available
              }
              onClick={revise}
            >
              Preview revision
            </button>
          )}
        </>
      }
    >
      <CapabilityBanner report={report} error={unavailable} need="image.edit" />
      {preview ? (
        <div className="stack">
          <PanelThumb
            key={preview.meta.hash}
            project={preview.project}
            panelId={panelId}
            renderer={renderer}
            width={480}
            alt="Revised artwork in this panel"
          />
          {previews.length > 1 && (
            <div className="option-picker" role="radiogroup" aria-label="Choose an option">
              {previews.map((p, i) => (
                <button key={p.meta.hash} role="radio" aria-checked={chosen === i} aria-label={`Option ${i + 1}`} className="option-thumb checker" onClick={() => setChosen(i)}>
                  <img src={p.url} alt="" />
                  <span>{i + 1}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <fieldset disabled={busy} className="stack">
          {url && <MaskPainter src={url} canvasRef={mask} />}
          <label>
            Change to make
            <textarea value={prompt} maxLength={4000} onChange={(e) => setPrompt(e.target.value)} />
          </label>
        </fieldset>
      )}
      {busy && <p role="status">Preparing revision…</p>}
      {error && <p role="alert">{error}</p>}
    </Modal>
  );
}
