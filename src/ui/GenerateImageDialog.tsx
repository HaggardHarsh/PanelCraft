import { useEffect, useRef, useState } from 'react';
import { ai, idempotencyKey } from '../ai/client';
import { isOpaque, removeBackground } from '../ai/cutout';
import { IMAGE_CANDIDATES } from '../ai/protocol';
import type { EditorStore } from '../app/store';
import { newId, type Command } from '../domain/commands';
import { artInsertIndex, panelImageLayer } from '../domain/layers';
import { PANEL_WIDTH, type AssetMeta, type ID } from '../domain/types';
import { validateUpload, type ValidatedImage } from '../persistence/images';
import { Modal } from './common';
import { CapabilityBanner, useCapabilities } from './variation';

interface Props {
  store: EditorStore;
  panelId: ID | null;
  sceneId: ID;
  initialPrompt?: string;
  onClose: () => void;
}

export function GenerateImageDialog({ store, panelId, sceneId, initialPrompt, onClose }: Props) {
  const { report, error: serviceError } = useCapabilities();
  const [role, setRole] = useState<'background' | 'image'>('background');
  const [prompt, setPrompt] = useState(initialPrompt ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  type Option = { image: ValidatedImage; url: string };
  const [preview, setPreview] = useState<{ options: Option[]; chosen: number; model: string } | null>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => () => preview?.options.forEach((o) => URL.revokeObjectURL(o.url)), [preview?.options]);

  const height = (panelId && store.project.panels[panelId]?.height) || 600;
  const generate = async () => {
    if (pending.current || !prompt.trim()) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    try {
      const size = height > PANEL_WIDTH * 1.2 ? '1024x1536' : height < PANEL_WIDTH / 1.2 ? '1536x1024' : '1024x1024';
      const job = await ai.createJob({
        operation: 'image.generate', prompt: prompt.trim(), size,
        background: role === 'background' ? 'opaque' : 'transparent', candidates: IMAGE_CANDIDATES,
      }, idempotencyKey(), controller.signal);
      const finished = await ai.wait(job.id, controller.signal);
      if (finished.status !== 'succeeded' || finished.result?.kind !== 'image') {
        throw new Error(finished.error || 'Image generation did not finish.');
      }
      const options: Option[] = [];
      for (const raw of await ai.results(finished)) {
        // An image layer should be a cut-out; a panel background keeps its own background.
        const blob = role === 'image' && (await isOpaque(raw)) ? (await removeBackground(raw)).blob : raw;
        const image = await validateUpload(new File([blob], 'Generated artwork'));
        options.push({ image, url: URL.createObjectURL(image.blob) });
      }
      if (!controller.signal.aborted) setPreview({ options, chosen: 0, model: finished.result.model });
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : String(e));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  const add = () => {
    if (!preview) return;
    const { model } = preview;
    const { image } = preview.options[preview.chosen];
    const panel = panelId ? store.project.panels[panelId] : null;
    const scene = store.project.scenes[sceneId];
    if (!scene || (panelId && !panel)) return setError('The target panel or scene is no longer available.');
    const target = panelId ?? newId('panel');
    const meta: AssetMeta = {
      hash: image.hash, role, mime: image.mime as AssetMeta['mime'], width: image.width, height: image.height,
      name: prompt.trim().slice(0, 80), provenance: `AI generated with ${model}`, anchors: {},
    };
    const commands: Command[] = [{ type: 'registerAsset', meta }];
    if (!panelId) commands.push({ type: 'insertBeat', sceneId, index: scene.beatIds.length, panelId: target, height });
    let selectedLayer: ID | undefined;
    if (role === 'background') {
      commands.push({ type: 'setPanelBackdrop', panelId: target, asset: meta.hash });
    } else {
      const layer = panelImageLayer(newId('ly'), meta, height);
      commands.push({ type: 'addLayer', panelId: target, layer, index: panel ? artInsertIndex(panel.layers) : 1 });
      selectedLayer = layer.id;
    }
    store.assets.add(image.hash, image.blob);
    const result = store.dispatch({ type: 'batch', label: 'Add generated image', commands });
    if (!result.ok) return setError(result.error);
    store.set({ workspace: 'draw', drawView: 'panel' });
    store.selectPanel(target);
    if (selectedLayer) store.selectLayer(selectedLayer);
    else store.selectBackground(target);
    store.setTool({ tool: 'move' });
    onClose();
  };

  return <Modal title="Generate image" onClose={onClose} footer={<>
    <button className="btn" onClick={onClose}>Cancel</button>
    {preview ? <>
      <button className="btn" onClick={() => { setPreview(null); setError(''); }}>Edit prompt</button>
      <button className="btn primary" onClick={add}>{panelId ? 'Add to this panel' : 'Add to new panel'}</button>
    </> : <button className="btn primary" disabled={busy || !prompt.trim() || !report?.enabled || !report.capabilities['image.generate'].available}
      onClick={generate}>Generate</button>}
  </>}>
    <div className="stack">
      <CapabilityBanner report={report} error={serviceError} need="image.generate" />
      {preview ? <>
        <img className="checker" src={preview.options[preview.chosen].url} alt="Generated artwork preview" style={{ width: '100%', maxHeight: '38vh', objectFit: 'contain' }} />
        {preview.options.length > 1 && (
          <div className="option-picker" role="radiogroup" aria-label="Choose an option">
            {preview.options.map((o, i) => (
              <button key={o.url} role="radio" aria-checked={preview.chosen === i} aria-label={`Option ${i + 1}`} className="option-thumb checker" onClick={() => setPreview({ ...preview, chosen: i })}>
                <img src={o.url} alt="" />
                <span>{i + 1}</span>
              </button>
            ))}
          </div>
        )}
      </> : <>
        <label htmlFor="image-placement">Use as</label>
        <select id="image-placement" disabled={busy} value={role} onChange={e => setRole(e.target.value === 'background' ? 'background' : 'image')}>
          <option value="background">Panel background</option><option value="image">New image layer</option>
        </select>
        <label htmlFor="image-prompt">Describe your image</label>
        <textarea id="image-prompt" rows={4} maxLength={4000} value={prompt} disabled={busy}
          placeholder="A grassy hilltop overlooking a valley at sunset, in manga style" onChange={e => setPrompt(e.target.value)} />
      </>}
      {busy && <p role="status">Generating {IMAGE_CANDIDATES} options…</p>}
      {error && <div className="notice error" role="alert">{error}</div>}
    </div>
  </Modal>;
}
