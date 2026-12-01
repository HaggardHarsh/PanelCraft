import { Brush, Check, Eraser, RotateCcw, Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from 'react';
import { ai } from '../ai/client';
import { BONES, JOINTS, POSE_PRESETS, presetGuide, removeBackground, VIEWS } from '../ai/pose';
import type { CapabilityReport } from '../ai/protocol';
import { cancelDraft, discardDraft, draftFromBlob, prepareVariation, startVariation, variantFigure, type PreparedRequest, type VariationInput } from '../ai/runner';
import { useEditor, type EditorStore } from '../app/store';
import { draftTargetValid, newId, replacementPlan, scopePanels, type Command } from '../domain/commands';
import { groupLayer, paintLayer } from '../domain/layers';
import { lineages, locatePanel, readingOrder, resolveInstance } from '../domain/resolve';
import { layerBase, lookKey, type Draft, type DraftRequest, type ID, type JointName, type Look, type PoseGuide, type Project, type VariationMode, type VariantVersion } from '../domain/types';
import type { RenderService } from '../render/service';
import { VariantArt } from './CastDrawer';
import { AssetImg, Modal, PanelThumb } from './common';

export function useCapabilities() {
  const [report, setReport] = useState<CapabilityReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    ai.capabilities().then(setReport, (e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);
  return { report, error };
}

export function CapabilityBanner({ report, error, need }: { report: CapabilityReport | null; error: string | null; need: keyof CapabilityReport['capabilities'] }) {
  if (error) return <div className="notice">{error}</div>;
  if (!report) return <div className="notice info">Checking the AI service…</div>;
  if (!report.enabled) return <div className="notice">AI is switched off on this deployment{report.reason ? `: ${report.reason}` : ''}. Manual drawing and the library keep working.</div>;
  const c = report.capabilities[need];
  if (!c) return <div className="notice">Update the local AI service to enable this feature.</div>;
  const quotaKind = need === 'novel.adapt' || need === 'script.suggest' ? 'text' : 'image';
  const quota = report.quota?.[quotaKind];
  return (
    <div className={`notice ${c.available ? 'ok' : ''}`}>
      {c.available ? <Check size={12} /> : <X size={12} />} {c.note}
      {quota && (
        <span className="faint">
          {' '}
          · Today: {quota.limit - quota.used} of {quota.limit} {quotaKind} requests left
        </span>
      )}
    </div>
  );
}

// ---------- Mannequin ----------

export function Mannequin({ guide, onChange }: { guide: PoseGuide; onChange: (g: PoseGuide) => void }) {
  const ref = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<JointName | null>(null);
  const move = (name: JointName, x: number, y: number) => onChange({ ...guide, preset: 'custom', joints: { ...guide.joints, [name]: { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) } } });
  const pt = (e: RPE) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  const j = guide.joints;
  const sx = (v: number) => v;
  const sy = (v: number) => v * 2;
  return (
    <svg
      ref={ref}
      className="mannequin checker"
      viewBox="0 0 1 2"
      role="group"
      aria-label="Pose guide. Focus a joint and use the arrow keys to move it."
      onPointerMove={(e) => drag && (() => { const p = pt(e); move(drag, p.x, p.y); })()}
      onPointerUp={() => setDrag(null)}
      onPointerLeave={() => setDrag(null)}
    >
      {BONES.map(([a, b]) => (
        <line key={a + b} className={`bone${a.startsWith('l') || b.startsWith('l') ? ' left' : ''}`} x1={sx(j[a].x)} y1={sy(j[a].y)} x2={sx(j[b].x)} y2={sy(j[b].y)} />
      ))}
      <circle className="head" cx={sx(j.head.x)} cy={sy(j.head.y)} r={0.07} />
      {JOINTS.map((n) => (
        <circle
          key={n}
          className="joint"
          cx={sx(j[n].x)}
          cy={sy(j[n].y)}
          r={0.028}
          tabIndex={0}
          role="slider"
          aria-label={`${n} joint`}
          aria-valuetext={`x ${Math.round(j[n].x * 100)}%, y ${Math.round(j[n].y * 100)}%`}
          onPointerDown={(e) => {
            (e.target as Element).setPointerCapture(e.pointerId);
            setDrag(n);
          }}
          onKeyDown={(e) => {
            const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
            if (!d) return;
            e.preventDefault();
            const k = e.shiftKey ? 0.05 : 0.01;
            move(n, j[n].x + d[0] * k, j[n].y + d[1] * k);
          }}
        >
          <title>{n}</title>
        </circle>
      ))}
    </svg>
  );
}

// ---------- Mask painter ----------

export function MaskPainter({ src, canvasRef }: { src: string; canvasRef: React.MutableRefObject<HTMLCanvasElement | null> }) {
  const [size, setSize] = useState(36);
  const [erase, setErase] = useState(false);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const drawing = useRef(false);
  useEffect(() => {
    const img = new Image();
    img.onload = () => setDims({ w: img.naturalWidth, h: img.naturalHeight });
    img.src = src;
  }, [src]);
  useEffect(() => {
    if (dims && canvasRef.current) {
      canvasRef.current.width = dims.w;
      canvasRef.current.height = dims.h;
    }
  }, [dims, canvasRef]);
  const paint = (e: RPE<HTMLCanvasElement>) => {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * c.width;
    const y = ((e.clientY - r.top) / r.height) * c.height;
    const ctx = c.getContext('2d')!;
    ctx.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
    ctx.fillStyle = 'rgba(255, 60, 90, 0.55)';
    ctx.beginPath();
    ctx.arc(x, y, (size * c.width) / r.width / 2, 0, Math.PI * 2);
    ctx.fill();
  };
  return (
    <div className="stack">
      <div className="row">
        <button className="btn sm" aria-pressed={!erase} onClick={() => setErase(false)}>
          <Brush size={12} /> Paint area to change
        </button>
        <button className="btn sm" aria-pressed={erase} onClick={() => setErase(true)}>
          <Eraser size={12} /> Erase
        </button>
        <label className="row small">
          Size <input type="range" min={6} max={120} value={size} onChange={(e) => setSize(Number(e.target.value))} />
        </label>
        <button className="btn sm ghost" onClick={() => canvasRef.current?.getContext('2d')?.clearRect(0, 0, 99999, 99999)}>
          Clear
        </button>
      </div>
      <div className="checker" style={{ position: 'relative', borderRadius: 8, overflow: 'hidden', aspectRatio: dims ? `${dims.w}/${dims.h}` : '3/4', width: dims ? 'min(100%, ' + (440 * dims.w / dims.h) + 'px)' : '100%', alignSelf: 'center' }}>
        <img src={src} alt="Source" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }} />
        <canvas
          ref={canvasRef}
          aria-label="Mask painting area"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', cursor: 'crosshair', touchAction: 'none' }}
          onPointerDown={(e) => {
            drawing.current = true;
            (e.target as Element).setPointerCapture(e.pointerId);
            paint(e);
          }}
          onPointerMove={(e) => drawing.current && paint(e)}
          onPointerUp={() => (drawing.current = false)}
        />
      </div>
      <p className="faint small">Pixels outside the painted area are kept exactly as they are.</p>
    </div>
  );
}

// ---------- Variation studio ----------

export interface VariationSeed {
  direction?: string;
  characterId: ID;
  sourceVariantId?: ID;
  target?: { panelId: ID; instanceId: ID };
  fromDraft?: Draft;
}

const MODES: { id: VariationMode; label: string; desc: string }[] = [
  { id: 'pose', label: 'New pose or view', desc: 'Guided by your references and the mannequin.' },
  { id: 'feature', label: 'Change a feature', desc: 'Edit one area; the rest stays.' },
  { id: 'combine', label: 'Combine changes', desc: 'New pose plus an intentional change.' },
];

export function VariationStudio({ store, seed, onClose }: { store: EditorStore; seed: VariationSeed; onClose: () => void }) {
  const project = useEditor(store, (s) => s.project);
  const { report, error } = useCapabilities();
  const c = project.characters[seed.characterId];
  const variants = useMemo(() => lineages(project, c.id).map((l) => l.head).filter((v) => !v.panelOnly), [project, c.id]);
  const placed = seed.target ? project.panels[seed.target.panelId]?.characters.find((i) => i.id === seed.target!.instanceId) : null;
  const placedVariant = placed && seed.target ? resolveInstance(project, placed, seed.target.panelId).variant : null;
  const startVariant = (seed.sourceVariantId && project.variants[seed.sourceVariantId]) || placedVariant || variants.find((v) => v.lineageId === c.defaultLineage) || variants[0] || null;
  const prev = seed.fromDraft?.request;
  const [mode, setMode] = useState<VariationMode>(prev?.mode && prev.mode !== 'generate' ? prev.mode : 'pose');
  const [source, setSource] = useState<VariantVersion | null>(startVariant);
  // Reference keys: "ref:<id>" for reference versions, "var:<id>" for approved variants (modular art is composited on send).
  const refOptions = [
    ...c.referenceIds.map((r) => ({ key: `ref:${r}`, hash: project.references[r].asset as string | null, variant: null as VariantVersion | null, label: `${project.references[r].view} reference` })),
    ...variants.map((v) => ({ key: `var:${v.id}`, hash: v.art.kind === 'figure' ? v.art.asset : null, variant: v, label: v.name })),
  ];
  const [refs, setRefs] = useState<string[]>(() => {
    if (prev) {
      const keys = refOptions.filter((o) => o.hash && seed.fromDraft!.inputAssets.includes(o.hash)).map((o) => o.key);
      if (keys.length) return keys;
    }
    const firstRef = refOptions.find((o) => o.key.startsWith('ref:'));
    return [...(firstRef ? [firstRef.key] : []), ...(startVariant ? [`var:${startVariant.id}`] : [])].slice(0, 2);
  });
  const [guide, setGuide] = useState<PoseGuide>(prev?.pose ?? presetGuide('standing', 'three-quarter'));
  const [prompt, setPrompt] = useState(prev?.prompt ?? seed.direction ?? '');
  const [preserve, setPreserve] = useState<string[]>(prev?.preserveTraits ?? c.traits);
  const [changes, setChanges] = useState(prev?.changeTraits.join('\n') ?? '');
  const [look, setLook] = useState<Look>(prev?.look ?? { ...(startVariant?.look ?? c.defaultLook), pose: 'custom pose' });
  const [prepared, setPrepared] = useState<PreparedRequest | null>(null);
  const [resolved, setResolved] = useState<{ hash: string; label: string }[]>([]);
  const sent = useRef(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const maskRef = useRef<HTMLCanvasElement | null>(null);
  const [sourceHash, setSourceHash] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (mode === 'pose' || !source) return setSourceHash(null);
    variantFigure(store, source.id).then((h) => alive && setSourceHash(h), (e) => alive && setErr(String(e)));
    return () => {
      alive = false;
    };
  }, [mode, source, store]);
  const sourceUrl = sourceHash ? store.assets.url(sourceHash) : undefined;
  const cap: keyof CapabilityReport['capabilities'] = mode === 'feature' && !refs.length ? 'image.edit' : 'character.variation';
  const available = !!report?.enabled && !!report.capabilities[cap]?.available;
  const traitsAll = [...new Set([...c.traits, ...preserve])];

  const resolveRefs = async () => {
    const out: { hash: string; label: string }[] = [];
    for (const k of refs) {
      const o = refOptions.find((x) => x.key === k);
      if (!o) continue;
      out.push({ hash: o.hash ?? (await variantFigure(store, o.variant!.id)), label: o.label });
    }
    return out;
  };
  const buildInput = (referenceAssets: { hash: string; label: string }[]): VariationInput => {
    const request: DraftRequest = {
      mode,
      prompt,
      preserveTraits: preserve,
      changeTraits: changes.split('\n').map((t) => t.trim()).filter(Boolean),
      look: { ...look, view: mode === 'feature' ? look.view : guide.view },
      pose: mode === 'feature' ? null : guide,
      maskAsset: null,
      sourceAsset: sourceHash,
    };
    return {
      characterId: c.id,
      sourceVariantId: source?.id ?? null,
      referenceAssets,
      request,
      maskCanvas: mode === 'feature' ? maskRef.current : null,
      target: seed.target ?? null,
    };
  };

  const review = async () => {
    setErr(null);
    setBusy(true);
    try {
      if (mode !== 'pose' && !sourceHash) throw new Error('Choose a source image to edit.');
      if (mode !== 'feature' && !refs.length) throw new Error('Select at least one reference.');
      const ra = await resolveRefs();
      setResolved(ra);
      setPrepared(await prepareVariation(store, buildInput(ra)));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const send = async () => {
    if (!prepared || sent.current) return;
    sent.current = true;
    setBusy(true);
    try {
      await startVariation(store, buildInput(resolved), prepared);
      store.toast('Draft requested. It will appear in the Draft tray.');
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      sent.current = false;
      setBusy(false);
    }
  };

  return (
    <Modal
      title={
        <span className="row">
          <Sparkles size={15} /> New variation of {c.name}
        </span>
      }
      onClose={onClose}
      size="full"
      footer={
        prepared ? (
          <>
            <button className="btn" onClick={() => setPrepared(null)}>
              Back to edit
            </button>
            <span className="spacer" />
            <button className="btn primary" disabled={!available || busy} onClick={send}>
              Send {prepared.images.length} image{prepared.images.length === 1 ? '' : 's'} and this text
            </button>
          </>
        ) : (
          <>
            <button className="btn" onClick={onClose}>
              Cancel
            </button>
            <span className="spacer" />
            <button className="btn primary" disabled={busy} onClick={review}>
              Review what will be sent…
            </button>
          </>
        )
      }
    >
      <CapabilityBanner report={report} error={error} need={cap} />
      {err && <div className="notice error">{err}</div>}
      {prepared ? (
        <div className="stack">
          <p className="muted small">Exactly this is sent to the AI service. Nothing else from your project or library is included. The result becomes a draft you can inspect, paint over, or discard.</p>
          <div className="card">
            <h3>Text</h3>
            <pre style={{ whiteSpace: 'pre-wrap', margin: 0, fontSize: 12 }}>{prepared.prompt}</pre>
          </div>
          <div className="compare">
            {prepared.images.map((im) => (
              <figure key={im.label}>
                <div className="imgbox checker">
                  <img src={im.url} alt={im.label} />
                </div>
                <figcaption>
                  {im.label} · {im.width}×{im.height} · {Math.round(im.bytes / 1024)} KB
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className="seg" role="tablist" aria-label="Variation mode">
            {MODES.map((m) => (
              <button key={m.id} role="tab" aria-selected={mode === m.id} aria-pressed={mode === m.id} onClick={() => setMode(m.id)} title={m.desc}>
                {m.label}
              </button>
            ))}
          </div>
          <div className="grid3" style={{ gridTemplateColumns: '1fr 1.1fr 1fr' }}>
            <div className="stack">
              <div className="section-title">References ({refs.length}/4)</div>
              <div className="cast-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(72px, 1fr))' }}>
                {refOptions.map((r) => (
                  <button
                    key={r.key}
                    className="cast-card"
                    aria-pressed={refs.includes(r.key)}
                    onClick={() => setRefs(refs.includes(r.key) ? refs.filter((x) => x !== r.key) : refs.length < 4 ? [...refs, r.key] : refs)}
                    title={r.label}
                  >
                    <div className="art checker">{r.variant ? <VariantArt v={r.variant} assets={store.assets} project={project} /> : <AssetImg assets={store.assets} hash={r.hash} alt={r.label} />}</div>
                    <span className="label truncate">{r.label}</span>
                  </button>
                ))}
              </div>
              {!refOptions.length && <p className="faint small">This character has no art yet. Add a reference from the character sheet.</p>}
              {mode !== 'pose' && (
                <>
                  <div className="section-title">Source to edit</div>
                  <select aria-label="Source variant" value={source?.id ?? ''} onChange={(e) => setSource(project.variants[e.target.value] ?? null)}>
                    {variants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                  {source && (
                    <div className="checker" style={{ height: 180, borderRadius: 8, overflow: 'hidden' }}>
                      <VariantArt v={source} assets={store.assets} project={project} />
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="stack">
              {mode !== 'feature' ? (
                <>
                  <div className="section-title">Pose guide</div>
                  <div className="row">
                    {Object.entries(POSE_PRESETS).map(([k, p]) => (
                      <button key={k} className="btn sm" aria-pressed={guide.preset === k} onClick={() => setGuide({ ...presetGuide(k, guide.view, guide.framing) })}>
                        {p.label}
                      </button>
                    ))}
                  </div>
                  <div className="row">
                    <label className="row small">
                      View
                      <select value={guide.view} onChange={(e) => setGuide({ ...guide, view: e.target.value })}>
                        {VIEWS.map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </select>
                    </label>
                    <label className="row small">
                      Framing
                      <select value={guide.framing} onChange={(e) => setGuide({ ...guide, framing: e.target.value as PoseGuide['framing'] })}>
                        <option value="wide">Full figure</option>
                        <option value="medium">Waist up</option>
                        <option value="close">Close-up</option>
                      </select>
                    </label>
                    <button className="btn sm ghost" onClick={() => setGuide(presetGuide(guide.preset in POSE_PRESETS ? guide.preset : 'standing', guide.view, guide.framing))} title="Reset joints">
                      <RotateCcw size={12} />
                    </button>
                  </div>
                  <div style={{ display: 'grid', placeItems: 'center' }}>
                    <Mannequin guide={guide} onChange={setGuide} />
                  </div>
                  <p className="faint small">Drag joints (or focus one and use the arrow keys). The guide is saved with the draft so you can revise it later. Generated joints and details can drift; compare carefully in review.</p>
                  <label className="muted small" htmlFor="var-dir">
                    {mode === 'combine' ? 'Intentional change' : 'Direction (optional)'}
                  </label>
                  <textarea id="var-dir" rows={2} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={mode === 'combine' ? 'e.g. in a heavy winter coat, ten years older' : 'e.g. looking back over the shoulder'} />
                </>
              ) : (
                <>
                  <div className="section-title">Describe the change and paint where it goes</div>
                  <textarea rows={2} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="e.g. a suspicious expression; a torn left sleeve; a red scarf" aria-label="Change to make" />
                  {sourceUrl ? <MaskPainter src={sourceUrl} canvasRef={maskRef} /> : <p className="faint small">Preparing the source image…</p>}
                </>
              )}
            </div>
            <div className="stack">
              <div className="section-title">Keep these traits</div>
              <ul className="checklist">
                {traitsAll.map((t) => (
                  <li key={t}>
                    <label>
                      <input type="checkbox" checked={preserve.includes(t)} onChange={(e) => setPreserve(e.target.checked ? [...preserve, t] : preserve.filter((x) => x !== t))} /> {t}
                    </label>
                  </li>
                ))}
              </ul>
              {!traitsAll.length && <p className="faint small">Add traits on the character sheet (e.g. “round glasses”).</p>}
              <label className="muted small" htmlFor="var-changes">
                Allowed to change (one per line)
              </label>
              <textarea id="var-changes" rows={2} value={changes} onChange={(e) => setChanges(e.target.value)} placeholder="e.g. hairstyle" />
              <div className="section-title">Name the result</div>
              {(['outfit', 'pose', 'expression'] as const).map((f) => (
                <div className="field" key={f}>
                  <label htmlFor={`var-${f}`} style={{ textTransform: 'capitalize' }}>
                    {f}
                  </label>
                  <input id={`var-${f}`} type="text" value={look[f]} onChange={(e) => setLook({ ...look, [f]: e.target.value })} />
                </div>
              ))}
              {seed.target && <div className="notice info small">Requested for a placement in panel {(locatePanel(project, seed.target.panelId)?.index ?? 0) + 1}. If that placement changes before you approve, you'll choose where the result goes.</div>}
            </div>
          </div>
        </>
      )}
    </Modal>
  );
}

// ---------- Draft review ----------

type ApproveMode = 'panel' | 'library' | 'replace';

export function DraftReview({ store, renderer, draftId, onClose, onEditRequest }: { store: EditorStore; renderer: RenderService; draftId: ID; onClose: () => void; onEditRequest: (seed: VariationSeed) => void }) {
  const project = useEditor(store, (s) => s.project);
  const currentPanel = useEditor(store, (s) => s.panelId);
  const draft = project.drafts[draftId];
  const [mode, setMode] = useState<ApproveMode>(draft?.target && project.beats[project.panels[draft.target.panelId]?.beatId]?.adaptation ? 'panel' : 'library');
  const [checked, setChecked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const c = draft?.characterId ? project.characters[draft.characterId] : null;
  const [name, setName] = useState(() => (draft ? `${draft.request.look.pose}, ${draft.request.look.expression}` : ''));
  const [look, setLook] = useState<Look | null>(draft?.request.look ?? null);
  // A new version keeps its lineage's look; default to a new variant whenever the requested look differs.
  const [lineageId, setLineageId] = useState<string>(() => {
    const sv = draft?.sourceVariantId ? project.variants[draft.sourceVariantId] : null;
    return sv && !sv.panelOnly && draft && lookKey(sv.look) === lookKey(draft.request.look) ? sv.lineageId : '__new';
  });
  const lineageLook = lineageId !== '__new' ? (lineages(project, draft?.characterId ?? '').find((l) => l.lineageId === lineageId)?.head.look ?? null) : null;
  const [placeNow, setPlaceNow] = useState(true);
  const [makeDefault, setMakeDefault] = useState(false);
  const targetValid = draft ? draftTargetValid(project, draft) : false;
  const [dest, setDest] = useState<{ panelId: ID; instanceId: ID } | null>(() => (draft?.target && targetValid ? { panelId: draft.target.panelId, instanceId: draft.target.instanceId } : null));
  const [scope, setScope] = useState<'scene' | 'chapter' | 'project' | 'panels'>('scene');
  const [pickedPanels, setPickedPanels] = useState<ID[]>([]);
  const sourceVariant = draft?.sourceVariantId ? project.variants[draft.sourceVariantId] : null;
  const resultUrl = draft?.resultAsset ? store.assets.url(draft.resultAsset) : null;
  const meta = draft?.resultAsset ? project.assets[draft.resultAsset] : null;
  const [opaque, setOpaque] = useState(false);
  useEffect(() => {
    if (!draft?.resultAsset) return;
    const b = store.assets.get(draft.resultAsset);
    if (!b) return;
    createImageBitmap(b).then((bmp) => {
      const cv = new OffscreenCanvas(8, 8);
      const ctx = cv.getContext('2d')!;
      ctx.drawImage(bmp, 0, 0, 8, 8);
      const d = ctx.getImageData(0, 0, 8, 8).data;
      setOpaque([0, 7, 56, 63].every((i) => d[i * 4 + 3] > 250));
    });
  }, [draft?.resultAsset, store.assets]);

  if (!draft) return null;
  const placements = c ? readingOrder(project).flatMap((pid) => project.panels[pid].characters.filter((i) => i.characterId === c.id).map((i) => ({ panelId: pid, instanceId: i.id }))) : [];
  const scenePanels = (() => {
    if (!dest && !currentPanel) return [];
    const loc = locatePanel(project, (dest?.panelId ?? currentPanel)!);
    if (!loc) return [];
    return scope === 'panels' ? pickedPanels : scope === 'scene' ? scopePanels(project, { kind: 'scene', sceneId: loc.sceneId }) : scope === 'chapter' ? scopePanels(project, { kind: 'chapter', chapterId: loc.chapterId }) : scopePanels(project, { kind: 'project' });
  })();
  const plan = c && lineageId !== '__new' ? replacementPlan(project, c.id, lineageId, scenePanels) : null;

  const feetOf = async () => {
    const b = store.assets.get(draft.resultAsset!)!;
    const bmp = await createImageBitmap(b);
    const cv = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = cv.getContext('2d')!;
    ctx.drawImage(bmp, 0, 0);
    const d = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
    let x0 = bmp.width,
      x1 = -1,
      y1 = -1;
    for (let y = 0; y < bmp.height; y++)
      for (let x = 0; x < bmp.width; x++)
        if (d[(y * bmp.width + x) * 4 + 3] > 16) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          y1 = y;
        }
    return x1 < 0 ? { x: bmp.width / 2, y: bmp.height } : { x: Math.round((x0 + x1) / 2), y: y1 };
  };

  const approve = async () => {
    if (!c || !draft.resultAsset || !look) return;
    setBusy(true);
    try {
      const feet = await feetOf();
      const vid = newId('var');
      const art = { kind: 'figure' as const, asset: draft.resultAsset, feet };
      const provenance = { kind: 'ai' as const, jobId: draft.provider?.jobId, model: draft.provider?.model || undefined, sourceIds: [draft.sourceVariantId, ...draft.sourceReferenceIds].filter(Boolean) as ID[], note: draft.request.prompt.slice(0, 400) };
      const cmds: Command[] = [];
      if (mode === 'panel') {
        if (!dest) throw new Error('Choose the placement this art is for.');
        cmds.push({ type: 'addVariant', variant: { id: vid, characterId: c.id, name: `${name} (panel)`, look, art, snapshot: null, provenance, panelOnly: dest.panelId } }, { type: 'setArtOverride', panelId: dest.panelId, instanceId: dest.instanceId, variantId: vid });
      } else if (mode === 'library') {
        const saveLook = lineageLook ?? look;
        cmds.push({ type: 'addVariant', variant: { id: vid, characterId: c.id, name, look: saveLook, art, snapshot: null, provenance, lineageId: lineageId === '__new' ? undefined : lineageId }, makeDefault });
        if (placeNow && currentPanel) {
          const inst = project.panels[currentPanel].characters.find((i) => i.characterId === c.id);
          if (inst) cmds.push({ type: 'setLook', panelId: currentPanel, instanceId: inst.id, look: { ...saveLook }, pin: vid });
          else cmds.push({ type: 'placeCharacter', panelId: currentPanel, characterId: c.id, variantId: vid });
        }
      } else {
        if (lineageId === '__new') throw new Error('Choose which saved variant this replaces.');
        const base = project.variants[Object.values(project.variants).find((v) => v.lineageId === lineageId)!.id];
        cmds.push({ type: 'addVariant', variant: { id: vid, characterId: c.id, name, look: base.look, art, snapshot: null, provenance, lineageId } }, { type: 'replaceInLinked', characterId: c.id, lineageId, variantId: vid, panelIds: scenePanels, baseRevision: project.revision });
      }
      const label = mode === 'panel' ? 'Use draft in this panel' : mode === 'library' ? 'Save draft to library' : `Replace in ${plan?.changed.length ?? 0} panels`;
      const r = store.dispatch({ type: 'batch', label, commands: cmds });
      if (r.ok) {
        store.toast(`${label}: done. The original art and earlier versions are kept.`);
        onClose();
      }
    } catch (e) {
      store.toast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const paintOver = () => {
    if (!currentPanel || !draft.resultAsset || !meta) return store.toast('Select a panel to paint in.', 'error');
    const gid = newId('ly');
    const s = Math.min(1, 560 / meta.height, 560 / meta.width);
    store.dispatch({
      type: 'addLayer',
      panelId: currentPanel,
      layer: groupLayer(gid, `Draft correction${c ? `: ${c.name}` : ''}`, [{ ...layerBase(newId('ly'), 'Draft'), kind: 'image', asset: draft.resultAsset, space: 'panel', x: 400, y: project.panels[currentPanel].height / 2, scale: +s.toFixed(4), rotation: 0, flipX: false }, paintLayer(newId('ly'), 'Corrections')]),
    });
    store.selectLayer(gid);
    store.set({ workspace: 'draw' });
    store.toast('Paint your corrections, then with the group selected use “+ Character → From selected layers” or the character sheet to save it as a version.');
    onClose();
  };

  const name2 = (pid: ID) => `Panel ${(locatePanel(project, pid)?.index ?? 0) + 1} (${project.scenes[locatePanel(project, pid)?.sceneId ?? '']?.title})`;
  const tempProject: Project | null = useMemo(() => {
    if (!dest || !draft.resultAsset || !c || !look) return null;
    const vid = '__preview_variant';
    return {
      ...project,
      variants: { ...project.variants, [vid]: { id: vid, characterId: c.id, lineageId: '__preview', version: 1, name: 'preview', look, art: { kind: 'figure', asset: draft.resultAsset, feet: { x: (meta?.width ?? 0) / 2, y: meta?.height ?? 0 } }, snapshot: null, provenance: { kind: 'ai' }, panelOnly: dest.panelId, supersedes: null, createdAt: 0 } },
      panels: { ...project.panels, [dest.panelId]: { ...project.panels[dest.panelId], characters: project.panels[dest.panelId].characters.map((i) => (i.id === dest.instanceId ? { ...i, artOverride: vid } : i)) } },
    };
  }, [dest, draft.resultAsset, c, look, project, meta]);

  return (
    <Modal title={<span className="row"><Sparkles size={15} /> Review draft{c ? ` · ${c.name}` : ''}</span>} onClose={onClose} size="full">
      {draft.status === 'pending' && (
        <div className="notice info">
          Working… <button className="link" onClick={() => cancelDraft(draft.id)}>Cancel request</button>
        </div>
      )}
      {draft.status === 'failed' && <div className="notice error">{draft.error}</div>}
      {draft.target && !targetValid && <div className="notice">The placement this was requested for has changed or been removed since. Nothing was redirected: choose a destination below.</div>}
      <div className="compare">
        <figure>
          <div className="imgbox checker">{sourceVariant ? <VariantArt v={sourceVariant} assets={store.assets} project={project} /> : draft.inputAssets[0] ? <AssetImg assets={store.assets} hash={draft.inputAssets[0]} alt="Reference" /> : <span className="faint">—</span>}</div>
          <figcaption>Original{sourceVariant ? `: ${sourceVariant.name} v${sourceVariant.version}` : ''}</figcaption>
        </figure>
        {draft.request.pose && (
          <figure>
            <div className="imgbox" style={{ background: '#fff' }}>
              <Mannequin guide={draft.request.pose} onChange={() => {}} />
            </div>
            <figcaption>Pose guide: {draft.request.pose.preset}, {draft.request.pose.view}</figcaption>
          </figure>
        )}
        {draft.request.maskAsset && (
          <figure>
            <div className="imgbox checker">
              <AssetImg assets={store.assets} hash={draft.request.maskAsset} alt="Mask" />
            </div>
            <figcaption>Edit mask (transparent = changed)</figcaption>
          </figure>
        )}
        <figure>
          <div className="imgbox checker">{resultUrl ? <img src={resultUrl} alt="Candidate" /> : <span className="faint">{draft.status}</span>}</div>
          <figcaption>
            Candidate{meta ? ` · ${meta.width}×${meta.height}` : ''}
            {opaque && <span className="chip warn"> opaque background</span>}
          </figcaption>
        </figure>
        {tempProject && dest && (
          <figure>
            <div className="imgbox" style={{ background: '#fff', aspectRatio: 'auto' }}>
              <PanelThumb project={tempProject} panelId={dest.panelId} renderer={renderer} width={320} alt="Candidate in panel" />
            </div>
            <figcaption>In {name2(dest.panelId)}</figcaption>
          </figure>
        )}
      </div>
      <div className="grid3" style={{ gridTemplateColumns: '1fr 1.4fr' }}>
        <div className="stack">
          <div className="section-title">Review checklist</div>
          <ul className="checklist">
            {[...draft.request.preserveTraits.map((t) => `Kept: ${t}`), ...draft.request.changeTraits.map((t) => `Changed as asked: ${t}`), ...(draft.request.pose ? ['Pose matches the guide'] : []), ...(draft.request.maskAsset ? ['Change stays inside the mask'] : []), 'Line style and colours match the references'].map((t) => (
              <li key={t}>
                <label>
                  <input type="checkbox" checked={checked.includes(t)} onChange={(e) => setChecked(e.target.checked ? [...checked, t] : checked.filter((x) => x !== t))} /> {t}
                </label>
              </li>
            ))}
          </ul>
          <p className="faint small">A successful request does not guarantee consistency. Check each item before approving.</p>
          <div className="card small">
            <h3>Request</h3>
            <div>{draft.request.prompt || <em className="faint">no extra text</em>}</div>
            <div className="faint">
              {draft.provider ? `Job ${draft.provider.jobId.slice(0, 10)}… ${draft.provider.model}` : 'Not sent yet'}
              {draft.provider?.capabilityNote ? ` · ${draft.provider.capabilityNote}` : ''}
            </div>
          </div>
          <div className="row">
            {c && (
              <button className="btn sm" onClick={() => onEditRequest({ characterId: c.id, sourceVariantId: draft.sourceVariantId ?? undefined, target: draft.target ?? undefined, fromDraft: draft })}>
                {draft.request.mode === 'feature' ? 'Edit mask / retry…' : 'Edit guide / retry…'}
              </button>
            )}
            <button className="btn sm" disabled={!draft.resultAsset} onClick={paintOver}>
              Paint over
            </button>
            {opaque && (
              <button
                className="btn sm"
                onClick={async () => {
                  const b = store.assets.get(draft.resultAsset!);
                  if (b) await draftFromBlob(store, draft.id, await removeBackground(b), 'Background removed');
                }}
              >
                Remove flat background
              </button>
            )}
            <button className="btn sm danger" onClick={() => (discardDraft(store, draft.id), onClose())}>
              Discard
            </button>
          </div>
        </div>
        {draft.status === 'ready' && c && look && (
          <div className="card stack">
            <div className="seg" role="tablist" aria-label="Approve as">
              <button aria-pressed={mode === 'panel'} onClick={() => setMode('panel')}>
                Use in this panel
              </button>
              <button aria-pressed={mode === 'library'} onClick={() => setMode('library')}>
                Save to Character Library
              </button>
              <button aria-pressed={mode === 'replace'} onClick={() => setMode('replace')}>
                Replace in linked panels
              </button>
            </div>
            {mode !== 'replace' && (
              <div className="field">
                <label htmlFor="dr-name">Name</label>
                <input id="dr-name" type="text" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
            )}
            {mode !== 'replace' && (
              <div className="row">
                {(['outfit', 'pose', 'expression', 'view'] as const).map((f) => (
                  <label key={f} className="row small">
                    {f}
                    <input type="text" value={(mode === 'library' && lineageLook ? lineageLook : look)[f]} disabled={mode === 'library' && !!lineageLook} onChange={(e) => setLook({ ...look, [f]: e.target.value })} style={{ width: 110 }} aria-label={f} />
                  </label>
                ))}
              </div>
            )}
            {mode === 'library' && lineageLook && <p className="faint small">A new version keeps the look of the variant it revises.</p>}
            {mode === 'panel' && (
              <>
                <div className="field">
                  <label htmlFor="dr-dest">Placement</label>
                  <select id="dr-dest" value={dest ? `${dest.panelId}|${dest.instanceId}` : ''} onChange={(e) => setDest(e.target.value ? { panelId: e.target.value.split('|')[0], instanceId: e.target.value.split('|')[1] } : null)}>
                    <option value="">Choose…</option>
                    {placements.map((pl) => (
                      <option key={pl.instanceId} value={`${pl.panelId}|${pl.instanceId}`}>
                        {name2(pl.panelId)}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="faint small">Creates panel-only art. The library, defaults and other panels are unchanged.</p>
              </>
            )}
            {mode === 'library' && (
              <>
                <div className="field">
                  <label htmlFor="dr-lin">Save as</label>
                  <select id="dr-lin" value={lineageId} onChange={(e) => setLineageId(e.target.value)}>
                    <option value="__new">A new variant</option>
                    {lineages(project, c.id)
                      .filter((l) => !l.head.panelOnly)
                      .map((l) => (
                        <option key={l.lineageId} value={l.lineageId}>
                          New version of “{l.head.name}”
                        </option>
                      ))}
                  </select>
                </div>
                <label className="row small">
                  <input type="checkbox" checked={placeNow} onChange={(e) => setPlaceNow(e.target.checked)} disabled={!currentPanel} /> Place it in the current panel now
                </label>
                <label className="row small">
                  <input type="checkbox" checked={makeDefault} onChange={(e) => setMakeDefault(e.target.checked)} /> Make it the default for new placements
                </label>
                <p className="faint small">Existing placements keep the version they show now.</p>
              </>
            )}
            {mode === 'replace' && (
              <>
                <div className="field">
                  <label htmlFor="dr-rlin">Replaces</label>
                  <select id="dr-rlin" value={lineageId} onChange={(e) => setLineageId(e.target.value)}>
                    <option value="__new">Choose a saved variant…</option>
                    {lineages(project, c.id)
                      .filter((l) => !l.head.panelOnly)
                      .map((l) => (
                        <option key={l.lineageId} value={l.lineageId}>
                          {l.head.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="field">
                  <span className="label">Scope</span>
                  <div className="seg">
                    {(['panels', 'scene', 'chapter', 'project'] as const).map((s) => (
                      <button key={s} aria-pressed={scope === s} onClick={() => setScope(s)}>
                        {s === 'panels' ? 'Selected panels' : s}
                      </button>
                    ))}
                  </div>
                </div>
                {scope === 'panels' && (
                  <div className="row">
                    {[...new Set(placements.map((p) => p.panelId))].map((pid) => (
                      <label key={pid} className="row small">
                        <input type="checkbox" checked={pickedPanels.includes(pid)} onChange={(e) => setPickedPanels(e.target.checked ? [...pickedPanels, pid] : pickedPanels.filter((x) => x !== pid))} />
                        {name2(pid)}
                      </label>
                    ))}
                  </div>
                )}
                {plan && (
                  <div className="stack">
                    <strong className="small">Will update ({plan.changed.length})</strong>
                    <div className="thumbs">
                      {plan.changed.map((it) => (
                        <figure className="thumb" key={it.instanceId}>
                          <PanelThumb project={project} panelId={it.panelId} renderer={renderer} width={128} alt={name2(it.panelId)} />
                          <figcaption>
                            {name2(it.panelId)}
                            {it.paintWarning && <span className="chip warn"> paint may not align</span>}
                          </figcaption>
                        </figure>
                      ))}
                    </div>
                    <strong className="small">Kept as they are ({plan.excluded.length})</strong>
                    <ul className="small">
                      {plan.excluded.map((x) => (
                        <li key={x.instanceId}>
                          {name2(x.panelId)}: {x.reason}
                        </li>
                      ))}
                    </ul>
                    <p className="faint small">Positions, camera, lettering and paint layers are kept. One undo restores every panel.</p>
                  </div>
                )}
              </>
            )}
            <div className="row">
              <span className="spacer" />
              <button className="btn primary" disabled={busy || (mode === 'panel' && !dest) || (mode === 'replace' && (!plan || !plan.changed.length))} onClick={approve}>
                {mode === 'panel' ? 'Use in this panel' : mode === 'library' ? 'Save to library' : `Replace in ${plan?.changed.length ?? 0} panel${plan?.changed.length === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

export function variantOf(p: Project, id: ID | null) {
  return id ? p.variants[id] ?? null : null;
}
