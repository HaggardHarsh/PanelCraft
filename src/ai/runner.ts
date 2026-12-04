import { liveStore, type EditorStore } from '../app/store';
import { instanceFingerprint } from '../domain/resolve';
import type { AssetMeta, Draft, DraftRequest, ID } from '../domain/types';
import { logError } from '../persistence/db';
import { sha256Hex } from '../persistence/hash';
import { decodeDimensions } from '../persistence/images';
import { blobToDataUrl } from '../ui/common';
import { ai, AiError } from './client';
import { compositePatch, describePose, providerMask, renderPoseGuide, toPng } from './pose';
import { IMAGE_CANDIDATES, IMAGE_STYLE_SUFFIX, type JobRequest, type LabelledImage } from './protocol';
import { isOpaque, removeBackground } from './cutout';

export interface VariationInput {
  characterId: ID | null;
  sourceVariantId: ID | null;
  referenceAssets: { hash: string; label: string }[];
  request: DraftRequest;
  /** Painted mask canvas (opaque = editable), same aspect as the source. */
  maskCanvas: OffscreenCanvas | HTMLCanvasElement | null;
  target: { panelId: ID; instanceId: ID } | null;
}

export interface PreparedRequest {
  job: JobRequest;
  images: { label: string; width: number; height: number; bytes: number; url: string }[];
  prompt: string;
  maskBlob: Blob | null;
  sourcePng: Blob | null;
}

/** Text sent to the model. Shown verbatim to the author before sending. */
export function variationPrompt(store: EditorStore, input: Pick<VariationInput, 'characterId' | 'request'>): string {
  const p = store.project;
  const c = input.characterId ? p.characters[input.characterId] : null;
  const r = input.request;
  const parts: string[] = [];
  if (r.mode === 'generate') parts.push(r.prompt.trim());
  else {
    parts.push(`Draw ${c?.name ?? 'this character'} as an isolated full figure, matching the character in the labelled REFERENCE images exactly: same face, proportions, hair, colours and line style.`);
    if (r.mode === 'pose' || r.mode === 'combine') parts.push(r.pose ? `Pose: follow the labelled POSE GUIDE image. ${describePose(r.pose)}` : `View: ${r.look.view}.`);
    if (r.mode === 'feature' || r.mode === 'combine') parts.push(`Change: ${r.prompt.trim() || '(describe the change)'}`);
    else if (r.prompt.trim()) parts.push(`Direction: ${r.prompt.trim()}`);
    if (r.preserveTraits.length) parts.push(`Keep these traits unchanged: ${r.preserveTraits.join('; ')}.`);
    if (r.changeTraits.length) parts.push(`These may change as described: ${r.changeTraits.join('; ')}.`);
    parts.push(`Outfit: ${r.look.outfit}. Expression: ${r.look.expression}.`);
    if (r.mode === 'feature' && r.maskAsset) parts.push('Only change the area inside the mask; leave everything else identical.');
  }
  parts.push(IMAGE_STYLE_SUFFIX);
  return parts.join('\n');
}

async function labelled(blob: Blob, label: string, max: number): Promise<{ img: LabelledImage; width: number; height: number; bytes: number; png: Blob }> {
  const png = await toPng(blob, max);
  return { img: { label, dataUrl: await blobToDataUrl(png.blob) }, width: png.width, height: png.height, bytes: png.blob.size, png: png.blob };
}

/** Build the exact request: images (labelled) and prompt. Nothing is sent. */
export async function prepareVariation(store: EditorStore, input: VariationInput): Promise<PreparedRequest> {
  const prompt = variationPrompt(store, input);
  const images: PreparedRequest['images'] = [];
  const refs: LabelledImage[] = [];
  for (const [i, r] of input.referenceAssets.slice(0, 4).entries()) {
    const blob = store.assets.get(r.hash);
    if (!blob) throw new Error(`Reference “${r.label}” is not available.`);
    const l = await labelled(blob, `REFERENCE ${i + 1}: ${r.label}`, 1024);
    refs.push(l.img);
    images.push({ label: l.img.label, width: l.width, height: l.height, bytes: l.bytes, url: URL.createObjectURL(l.png) });
  }
  let poseGuide: LabelledImage | null = null;
  if (input.request.pose && (input.request.mode === 'pose' || input.request.mode === 'combine')) {
    const l = await labelled(await renderPoseGuide(input.request.pose), 'POSE GUIDE (not part of the drawing)', 1024);
    poseGuide = l.img;
    images.push({ label: l.img.label, width: l.width, height: l.height, bytes: l.bytes, url: URL.createObjectURL(l.png) });
  }
  let source: LabelledImage | null = null;
  let mask: LabelledImage | null = null;
  let maskBlob: Blob | null = null;
  let sourcePng: Blob | null = null;
  if (input.request.sourceAsset && (input.request.mode === 'feature' || input.request.mode === 'combine')) {
    const blob = store.assets.get(input.request.sourceAsset);
    if (!blob) throw new Error('The source image is not available.');
    const l = await labelled(blob, 'SOURCE (edit this image)', 1024);
    source = l.img;
    sourcePng = l.png;
    images.push({ label: l.img.label, width: l.width, height: l.height, bytes: l.bytes, url: URL.createObjectURL(l.png) });
    if (input.maskCanvas && input.request.mode === 'feature') {
      maskBlob = await providerMask(input.maskCanvas, l.width, l.height);
      mask = { label: 'MASK (transparent = editable)', dataUrl: await blobToDataUrl(maskBlob) };
      images.push({ label: mask.label, width: l.width, height: l.height, bytes: maskBlob.size, url: URL.createObjectURL(maskBlob) });
    }
  }
  const job: JobRequest =
    input.request.mode === 'generate'
      ? { operation: 'image.generate', prompt, size: '1024x1536', background: 'transparent', candidates: IMAGE_CANDIDATES }
      : input.request.mode === 'feature' && source && !refs.length
        ? { operation: 'image.edit', prompt, image: source, mask, background: 'transparent', candidates: IMAGE_CANDIDATES }
        : { operation: 'character.variation', prompt, references: refs, poseGuide, source, mask, background: 'transparent', candidates: IMAGE_CANDIDATES };
  return { job, images, prompt, maskBlob, sourcePng };
}

async function registerBlob(store: EditorStore, blob: Blob, role: AssetMeta['role'], name: string): Promise<AssetMeta> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const hash = await sha256Hex(bytes);
  const d = await decodeDimensions(new Blob([bytes], { type: blob.type || 'image/png' }));
  store.assets.add(hash, new Blob([bytes], { type: blob.type || 'image/png' }));
  return { hash, role, mime: (blob.type || 'image/png') as AssetMeta['mime'], width: d.width, height: d.height, name, provenance: role === 'draft' ? 'AI draft (not approved)' : 'Created in PanelCraft', anchors: {} };
}

/** A full-figure image for a variant: the figure asset itself, or a head+body composite for modular art (registered as a reference asset). */
export async function variantFigure(store: EditorStore, variantId: ID): Promise<string> {
  const p = store.project;
  const v = p.variants[variantId];
  if (!v) throw new Error('That variant no longer exists.');
  if (v.art.kind === 'figure') return v.art.asset;
  const body = p.assets[v.art.body];
  const head = p.assets[v.art.head];
  const load = async (hash: string) => {
    const blob = store.assets.get(hash);
    if (!blob) throw new Error('Artwork is not available.');
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  };
  const [bi, hi] = await Promise.all([load(body.hash), load(head.hash)]);
  const neck = body.anchors.neck ?? { x: body.width / 2, y: 0 };
  const hn = head.anchors.neck ?? { x: head.width / 2, y: head.height };
  const top = Math.min(0, neck.y - hn.y);
  const k = 2;
  const c = new OffscreenCanvas(body.width * k, (body.height - top) * k);
  const ctx = c.getContext('2d')!;
  ctx.scale(k, k);
  ctx.drawImage(bi, 0, -top, body.width, body.height);
  ctx.drawImage(hi, neck.x - hn.x, neck.y - hn.y - top, head.width, head.height);
  const meta = await registerBlob(store, await c.convertToBlob({ type: 'image/png' }), 'reference', `${p.characters[v.characterId]?.name ?? ''} — ${v.name} (composited)`);
  if (!p.assets[meta.hash]) store.applySystem({ type: 'registerAsset', meta });
  return meta.hash;
}

const running = new Map<ID, { ctrl: AbortController; projectId: ID }>();

/** Create a pending draft and dispatch the job. The draft ID is the idempotency key, so a duplicate submit never bills twice. */
export async function startVariation(store: EditorStore, input: VariationInput, prepared: PreparedRequest): Promise<ID> {
  const draftId = `draft_${crypto.randomUUID().slice(0, 12)}`;
  let maskMeta: AssetMeta | null = null;
  if (prepared.maskBlob) maskMeta = await registerBlob(store, prepared.maskBlob, 'mask', 'Edit mask');
  const p = store.project;
  const target = input.target && p.panels[input.target.panelId]?.characters.find((c) => c.id === input.target!.instanceId);
  const draft: Draft = {
    id: draftId,
    characterId: input.characterId,
    sourceVariantId: input.sourceVariantId,
    sourceReferenceIds: input.characterId ? p.characters[input.characterId].referenceIds.filter((r) => input.referenceAssets.some((a) => a.hash === p.references[r].asset)) : [],
    inputAssets: input.referenceAssets.map((r) => r.hash).filter((h) => p.assets[h]),
    request: { ...input.request, maskAsset: maskMeta?.hash ?? null },
    provider: null,
    resultAsset: null,
    status: 'pending',
    error: null,
    target: target ? { panelId: input.target!.panelId, instanceId: target.id, fingerprint: instanceFingerprint(target) } : null,
    createdAt: Date.now(),
  };
  const r = store.applySystem({ type: 'batch', label: 'Request draft', commands: [...(maskMeta ? [{ type: 'registerAsset' as const, meta: maskMeta }] : []), { type: 'addDraft', draft }] });
  if (!r.ok) throw new Error(r.error);
  void runJob(store, draftId, prepared);
  return draftId;
}

/** Job IDs learned this session, in case the draft update carrying it was never saved before a reopen. */
const knownJobIds = new Map<ID, string>();

async function runJob(origin: EditorStore, draftId: ID, prepared: PreparedRequest, existingJobId?: string) {
  const ctrl = new AbortController();
  const projectId = origin.project.id;
  running.set(draftId, { ctrl, projectId });
  // The author may leave and reopen the project while the job runs: always apply to the newest store.
  const store = () => liveStore(projectId) ?? origin;
  /** A discarded draft or a deleted comic is never updated again. */
  const gone = () => {
    const s = store();
    return s.getState().deleted || !s.project.drafts[draftId] || s.project.drafts[draftId].status === 'discarded';
  };
  const apply = (cmd: Parameters<EditorStore['applySystem']>[0]) => {
    const r = store().applySystem(cmd);
    if (!r.ok) throw new Error(r.error);
    return r;
  };
  const fail = (msg: string) => {
    if (gone()) return;
    const r = store().applySystem({ type: 'updateDraft', draftId, patch: { status: 'failed', error: msg.slice(0, 900) } });
    if (!r.ok) void logError(`Draft ${draftId} could not be marked failed: ${r.error}`);
  };
  try {
    let jobId = existingJobId;
    if (!jobId) {
      const job = await ai.createJob(prepared.job, draftId, ctrl.signal);
      jobId = job.id;
      knownJobIds.set(draftId, jobId);
      if (gone()) return;
      apply({ type: 'updateDraft', draftId, patch: { provider: { name: 'panelcraft-ai', model: '', jobId } } });
    }
    const done = await ai.wait(jobId, ctrl.signal);
    if (done.status !== 'succeeded' || done.result?.kind !== 'image') {
      fail(done.error ?? `The request ${done.status}.${done.ambiguous ? ' It was not retried automatically because the provider may already have processed it.' : ''}`);
      return;
    }
    const blobs = await ai.results(done);
    if (gone()) return; // Discarded or deleted while the job ran.
    const d = store().project.drafts[draftId];
    if (d.request.mode === 'feature' && !prepared.sourcePng && d.request.sourceAsset) {
      const src = store().assets.get(d.request.sourceAsset);
      if (src) prepared.sourcePng = (await toPng(src, 1024)).blob;
    }
    let painted: OffscreenCanvas | null = null;
    if (d.request.mode === 'feature' && prepared.sourcePng && d.request.maskAsset) {
      const maskBlob = store().assets.get(d.request.maskAsset);
      if (maskBlob) {
        const m = await createImageBitmap(maskBlob);
        painted = new OffscreenCanvas(m.width, m.height);
        const pc = painted.getContext('2d')!;
        pc.fillStyle = '#000';
        pc.fillRect(0, 0, m.width, m.height);
        pc.globalCompositeOperation = 'destination-out';
        pc.drawImage(m, 0, 0);
      }
    }
    const metas: AssetMeta[] = [];
    for (const [i, raw] of blobs.entries()) {
      let blob = raw;
      // Keep source pixels outside the mask for localized edits.
      if (painted && prepared.sourcePng) blob = await compositePatch(prepared.sourcePng, blob, painted);
      // Character art must be a cut-out: remove a flat background the provider painted in.
      if (await isOpaque(blob)) blob = (await removeBackground(blob)).blob;
      if (gone()) return;
      metas.push(await registerBlob(store(), blob, 'draft', `Draft ${draftId.slice(-6)} · option ${i + 1}`));
    }
    if (gone()) return;
    const fresh = metas.filter((m, i) => !store().project.assets[m.hash] && metas.findIndex((x) => x.hash === m.hash) === i);
    apply({
      type: 'batch',
      label: 'Draft ready',
      commands: [
        ...fresh.map((meta) => ({ type: 'registerAsset' as const, meta })),
        {
          type: 'updateDraft',
          draftId,
          patch: { status: 'ready', resultAsset: metas[0].hash, candidates: metas.map((m) => m.hash), error: null, provider: { name: 'panelcraft-ai', model: done.result.model, jobId, capabilityNote: done.result.capabilityNote } },
        },
      ],
    });
    store().toast(metas.length > 1 ? `${metas.length} options are ready to review in the Cast panel.` : 'A draft is ready to review in the Cast panel.');
  } catch (e) {
    if (e instanceof AiError && e.message === 'Cancelled.') fail('Cancelled.');
    else fail(e instanceof Error ? e.message : String(e));
  } finally {
    running.delete(draftId);
  }
}

export function cancelDraft(draftId: ID) {
  running.get(draftId)?.ctrl.abort();
}

/** Discard a draft: stop its job and mark it discarded, so a late result cannot bring it back. */
export function discardDraft(store: EditorStore, draftId: ID) {
  cancelDraft(draftId);
  knownJobIds.delete(draftId);
  return store.applySystem({ type: 'updateDraft', draftId, patch: { status: 'discarded' } });
}

/** Stop every job for a comic (it is being deleted). */
export function cancelProjectJobs(projectId: ID) {
  for (const [draftId, r] of running)
    if (r.projectId === projectId) {
      r.ctrl.abort();
      knownJobIds.delete(draftId);
    }
}

/** After reopening a project, keep waiting for jobs that were still running. Never resubmits. */
export function resumePending(store: EditorStore) {
  for (const d of Object.values(store.project.drafts))
    if (d.status === 'pending' && !running.has(d.id)) {
      const jobId = d.provider?.jobId ?? knownJobIds.get(d.id);
      if (jobId) void runJob(store, d.id, { job: null as never, images: [], prompt: '', maskBlob: null, sourcePng: null }, jobId);
      else store.applySystem({ type: 'updateDraft', draftId: d.id, patch: { status: 'failed', error: 'The request was interrupted before it reached the service. Retry to send it again.' } });
    }
}

export async function draftFromBlob(store: EditorStore, draftId: ID, blob: Blob, note: string) {
  const meta = await registerBlob(store, blob, 'draft', note);
  return store.applySystem({ type: 'batch', label: note, commands: [{ type: 'registerAsset', meta }, { type: 'updateDraft', draftId, patch: { resultAsset: meta.hash } }] });
}

export { registerBlob };
