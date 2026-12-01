import { Plus, Star, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useEditor, type EditorStore } from '../app/store';
import { newId, type Command } from '../domain/commands';
import { cloneLayers, findLayer, groupLayer, paintLayer } from '../domain/layers';
import { lineages, lookLabel } from '../domain/resolve';
import { layerBase, LOOK_FIELDS, type AssetMeta, type ID, type Layer, type LayerSnapshot, type Look, type Point, type Rect } from '../domain/types';
import { layersBounds, renderRegion } from '../draw/ops';
import { sha256Hex } from '../persistence/hash';
import { decodeDimensions, validateUpload } from '../persistence/images';
import { AssetImg, Modal } from './common';
import { VariantArt } from './CastDrawer';

export type CreateSource = 'layers' | 'crop' | 'import';

/** Where the saved art goes: a new character, a new reference/variant on an existing one, or a new version of a variant. */
export type CreateTarget =
  | { kind: 'new' }
  | { kind: 'reference'; characterId: ID; supersedes?: ID }
  | { kind: 'variant'; characterId: ID; instanceId?: ID; lineageId?: ID; provenance?: 'drawn' | 'painted-over'; sourceIds?: ID[] };

const editableKinds = new Set<Layer['kind']>(['paint', 'image', 'shape', 'adjustment', 'group']);
function editableOnly(ls: Layer[]): Layer[] {
  return ls.flatMap((l): Layer[] => (!editableKinds.has(l.kind) ? [] : l.kind === 'group' ? [{ ...l, children: editableOnly(l.children) }] : [l]));
}

/** Most common opaque colours of an image (for the character's swatches). */
async function extractSwatches(blob: Blob, n = 6): Promise<string[]> {
  const bmp = await createImageBitmap(blob);
  const s = Math.min(1, 96 / Math.max(bmp.width, bmp.height));
  const c = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * s)), Math.max(1, Math.round(bmp.height * s)));
  const ctx = c.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  const counts = new Map<string, number>();
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 200) continue;
    const q = (v: number) => Math.min(255, Math.round(v / 24) * 24);
    const k = '#' + [q(d[i]), q(d[i + 1]), q(d[i + 2])].map((v) => v.toString(16).padStart(2, '0')).join('');
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
}

/** Bounding box of opaque pixels: used to suggest the feet anchor. */
async function opaqueBounds(blob: Blob): Promise<Rect | null> {
  const bmp = await createImageBitmap(blob);
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = c.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width,
    y0 = c.height,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x++)
      if (d[(y * c.width + x) * 4 + 3] > 16) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

export function CreateCharacterDialog({ store, source: initial, target, onClose, onDone }: { store: EditorStore; source: CreateSource; target: CreateTarget; onClose: () => void; onDone?: (characterId: ID) => void }) {
  const project = useEditor(store, (s) => s.project);
  const panelId = useEditor(store, (s) => s.panelId);
  const selection = useEditor(store, (s) => s.selection);
  const pixelSel = useEditor(store, (s) => s.pixelSelection);
  const [source, setSource] = useState<CreateSource>(initial);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [snapshot, setSnapshot] = useState<LayerSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const existing = target.kind !== 'new' ? project.characters[target.characterId] : null;
  const baseVariant = target.kind === 'variant' && target.lineageId ? lineages(project, target.characterId).find((l) => l.lineageId === target.lineageId)?.head : null;
  const [name, setName] = useState(existing?.name ?? 'New character');
  const [notes, setNotes] = useState('');
  const [traits, setTraits] = useState('');
  const [swatches, setSwatches] = useState<string[]>([]);
  const [view, setView] = useState('front');
  const [look, setLook] = useState<Look>(baseVariant?.look ?? existing?.defaultLook ?? { outfit: 'default', pose: 'standing', expression: 'neutral', view: 'front' });
  const [variantName, setVariantName] = useState(baseVariant?.name ?? 'Default');
  const [feet, setFeet] = useState<Point>({ x: 0, y: 0 });
  const [place, setPlace] = useState(target.kind === 'new' && source !== 'import');
  const [hideSource, setHideSource] = useState(false);
  const [makeDefault, setMakeDefault] = useState(target.kind === 'new');
  const selectedIds = selection?.kind === 'layer' ? [selection.layerId, ...selection.also] : [];
  const [cropBox, setCropBox] = useState<Rect>(() => (pixelSel?.bounds ? { x: pixelSel.bounds.x / project.canvas.density, y: pixelSel.bounds.y / project.canvas.density, w: pixelSel.bounds.w / project.canvas.density, h: pixelSel.bounds.h / project.canvas.density } : { x: 200, y: 40, w: 400, h: 520 }));

  // Build the preview: exactly the pixels that will be saved.
  useEffect(() => {
    let alive = true;
    (async () => {
      setError(null);
      if (source === 'import') return;
      if (!panelId) return setError('Select a panel first.');
      const panel = project.panels[panelId];
      let rect: Rect | null;
      let ids: ID[] | null = null;
      if (source === 'layers') {
        if (!selectedIds.length) return setError('Select one or more layers (paint, image, shape or group) in the Layers panel.');
        ids = selectedIds;
        rect = layersBounds(project, panelId, ids);
        if (!rect || rect.w < 2 || rect.h < 2) return setError('The selected layers are empty.');
        const layers = editableOnly(ids.map((id) => findLayer(panel.layers, id)?.layer).filter((l): l is Layer => !!l));
        setSnapshot(layers.length ? { layers: cloneLayers(layers, (p) => newId(p)), bounds: rect, density: project.canvas.density } : null);
      } else {
        rect = cropBox;
        const layers = editableOnly(panel.layers);
        setSnapshot(layers.length ? { layers: cloneLayers(layers, (p) => newId(p)), bounds: rect, density: project.canvas.density } : null);
      }
      const scale = Math.min(project.canvas.density, 2048 / Math.max(rect.w, rect.h));
      const b = await renderRegion(project, store.assets, panelId, rect, ids, scale);
      if (!alive) return;
      const d = await decodeDimensions(b);
      setBlob(b);
      setUrl(URL.createObjectURL(b));
      setDims({ w: d.width, h: d.height });
      const ob = await opaqueBounds(b);
      setFeet(ob ? { x: Math.round(ob.x + ob.w / 2), y: ob.y + ob.h - 1 } : { x: Math.round(d.width / 2), y: d.height - 1 });
      if (target.kind === 'new') setSwatches(await extractSwatches(b));
    })().catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, panelId, JSON.stringify(selectedIds), JSON.stringify(cropBox)]);

  const onFile = async (f?: File) => {
    if (!f) return;
    try {
      const v = await validateUpload(f);
      setBlob(v.blob);
      setUrl(URL.createObjectURL(v.blob));
      setDims({ w: v.width, h: v.height });
      setSnapshot(null);
      const ob = await opaqueBounds(v.blob);
      setFeet(ob ? { x: Math.round(ob.x + ob.w / 2), y: ob.y + ob.h - 1 } : { x: Math.round(v.width / 2), y: v.height - 1 });
      if (target.kind === 'new') {
        setSwatches(await extractSwatches(v.blob));
        setName(f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '));
      }
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const save = async () => {
    if (!blob || !dims) return;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const hash = await sha256Hex(bytes);
    const mime = (blob.type || 'image/png') as AssetMeta['mime'];
    store.assets.add(hash, new Blob([bytes], { type: mime }));
    const provenanceKind = target.kind === 'variant' ? (target.provenance ?? (source === 'import' ? 'uploaded' : 'drawn')) : source === 'import' ? 'uploaded' : 'drawn';
    const meta: AssetMeta = { hash, role: 'figure', mime, width: dims.w, height: dims.h, name: `${name} — ${variantName}`, provenance: provenanceKind === 'uploaded' ? 'Uploaded by the author' : 'Drawn in PanelCraft', facing: 'right', anchors: { feet } };
    const variantId = newId('var');
    const cmds: Command[] = [{ type: 'registerAsset', meta }];
    const art = { kind: 'figure' as const, asset: hash, feet };
    const charId = target.kind === 'new' ? newId('char') : target.characterId;
    if (target.kind === 'new')
      cmds.push({
        type: 'createCharacter',
        character: { id: charId, name, notes, traits: traits.split('\n').map((t) => t.trim()).filter(Boolean), swatches },
        reference: { view, name: `${view} view`, asset: hash, snapshot },
        variant: { name: variantName, look: { ...look, view }, art, snapshot, provenance: { kind: provenanceKind } },
      });
    else if (target.kind === 'reference') cmds.push({ type: 'addReference', characterId: charId, view, name: `${view} view`, asset: hash, snapshot, supersedes: target.supersedes ?? null });
    else cmds.push({ type: 'addVariant', variant: { id: variantId, characterId: charId, name: variantName, look: { ...look, view }, art, snapshot, provenance: { kind: provenanceKind, sourceIds: target.sourceIds }, lineageId: target.lineageId }, makeDefault });
    if (target.kind === 'variant' && target.instanceId && panelId) {
      cmds.push({ type: 'setLook', panelId, instanceId: target.instanceId, look: { ...look, view }, pin: variantId });
    }
    if (target.kind === 'new' && !makeDefault) cmds.push({ type: 'updateCharacter', characterId: charId, patch: { defaultLineage: null } });
    if (place && panelId && target.kind !== 'reference') {
      const panel = project.panels[panelId];
      const camRect = cropBox;
      void camRect;
      if (!panel.characters.some((c) => c.characterId === charId)) cmds.push({ type: 'placeCharacter', panelId, characterId: charId, x: 400 });
    }
    if (hideSource && panelId && source === 'layers') for (const id of selectedIds) cmds.push({ type: 'updateLayer', panelId, layerId: id, patch: { visible: false } });
    const label = target.kind === 'new' ? `Create ${name}` : target.kind === 'reference' ? 'Add reference' : target.lineageId ? 'Save new version' : 'Save variant';
    const r = store.dispatch({ type: 'batch', label, commands: cmds });
    if (r.ok) {
      store.toast(target.kind === 'new' ? `${name} is in your cast. Summon them from the Cast panel in any chapter.` : `${label}: saved.`);
      onDone?.(charId);
      onClose();
    }
  };

  const title = target.kind === 'new' ? 'Create character' : target.kind === 'reference' ? `Add reference to ${existing?.name}` : target.lineageId ? `New version of “${baseVariant?.name}”` : `New variant for ${existing?.name}`;
  return (
    <Modal
      title={title}
      onClose={onClose}
      size="wide"
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!blob || !name.trim()} onClick={save}>
            Save
          </button>
        </>
      }
    >
      <div className="seg" role="group" aria-label="Source">
        <button aria-pressed={source === 'layers'} onClick={() => setSource('layers')}>
          Selected layers
        </button>
        <button aria-pressed={source === 'crop'} onClick={() => setSource('crop')}>
          Crop of panel
        </button>
        <button aria-pressed={source === 'import'} onClick={() => setSource('import')}>
          Image file
        </button>
      </div>
      {error && <div className="notice error">{error}</div>}
      <div className="grid2">
        <div className="stack">
          {source === 'import' && <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Choose an image" onChange={(e) => onFile(e.target.files?.[0])} />}
          {source === 'crop' && (
            <div className="row">
              {(['x', 'y', 'w', 'h'] as const).map((k) => (
                <label key={k} className="row small">
                  {k}
                  <input type="number" value={Math.round(cropBox[k])} onChange={(e) => setCropBox({ ...cropBox, [k]: Math.max(k === 'w' || k === 'h' ? 8 : 0, Number(e.target.value) || 0) })} style={{ width: 70 }} aria-label={`Crop ${k}`} />
                </label>
              ))}
              <span className="faint small">panel units{pixelSel?.bounds ? ' (from your selection)' : ''}</span>
            </div>
          )}
          <div className="checker" style={{ borderRadius: 10, minHeight: 300, display: 'grid', placeItems: 'center', position: 'relative', overflow: 'hidden' }}>
            {url && dims ? (
              <div style={{ position: 'relative', maxWidth: '100%', maxHeight: 420, aspectRatio: `${dims.w} / ${dims.h}`, height: 420 }}>
                <img src={url} alt="Exactly what will be saved" style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
                <span title="Feet anchor" style={{ position: 'absolute', left: `${(feet.x / dims.w) * 100}%`, top: `${(feet.y / dims.h) * 100}%`, width: 12, height: 12, marginLeft: -6, marginTop: -6, borderRadius: 6, background: 'var(--accent)', border: '2px solid #fff' }} />
              </div>
            ) : (
              <span className="faint">Preview</span>
            )}
          </div>
          {dims && (
            <div className="row small">
              <span className="faint">
                {dims.w}×{dims.h}px · feet anchor
              </span>
              <input type="number" aria-label="Feet x" value={feet.x} onChange={(e) => setFeet({ ...feet, x: Number(e.target.value) })} style={{ width: 64 }} />
              <input type="number" aria-label="Feet y" value={feet.y} onChange={(e) => setFeet({ ...feet, y: Number(e.target.value) })} style={{ width: 64 }} />
            </div>
          )}
          {snapshot && <div className="notice ok small">The editable layers ({snapshot.layers.length}) are saved with this art, so it stays editable even if you change or delete the panel.</div>}
        </div>
        <div className="stack">
          {target.kind === 'new' && (
            <>
              <div className="field">
                <label htmlFor="cc-name">Name</label>
                <input id="cc-name" type="text" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <label className="muted small" htmlFor="cc-notes">
                Notes
              </label>
              <textarea id="cc-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Personality, history, how they carry themselves…" />
              <label className="muted small" htmlFor="cc-traits">
                Traits to carry forward (one per line)
              </label>
              <textarea id="cc-traits" rows={3} value={traits} onChange={(e) => setTraits(e.target.value)} placeholder={'scar under the left eye\nround glasses\namber eyes'} />
              <div className="row">
                <span className="muted small">Swatches</span>
                {swatches.map((s, i) => (
                  <input key={i} type="color" value={s} aria-label={`Swatch ${i + 1}`} onChange={(e) => setSwatches(swatches.map((x, k) => (k === i ? e.target.value : x)))} />
                ))}
              </div>
            </>
          )}
          {(target.kind === 'new' || target.kind === 'reference') && (
            <div className="field">
              <label htmlFor="cc-view">View</label>
              <select id="cc-view" value={view} onChange={(e) => setView(e.target.value)}>
                {['front', 'three-quarter', 'profile', 'back', 'expression sheet', 'outfit reference'].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </div>
          )}
          {target.kind !== 'reference' && (
            <>
              <div className="field">
                <label htmlFor="cc-vname">Variant name</label>
                <input id="cc-vname" type="text" value={variantName} onChange={(e) => setVariantName(e.target.value)} />
              </div>
              {(['outfit', 'pose', 'expression'] as const).map((f) => (
                <div className="field" key={f}>
                  <label htmlFor={`cc-${f}`} style={{ textTransform: 'capitalize' }}>
                    {f}
                  </label>
                  <input id={`cc-${f}`} type="text" value={look[f]} onChange={(e) => setLook({ ...look, [f]: e.target.value })} />
                </div>
              ))}
              {target.kind === 'variant' && (
                <div className="field">
                  <label htmlFor="cc-v-view">View</label>
                  <input id="cc-v-view" type="text" value={look.view} onChange={(e) => setLook({ ...look, view: e.target.value })} />
                </div>
              )}
              <label className="row small">
                <input type="checkbox" checked={makeDefault} onChange={(e) => setMakeDefault(e.target.checked)} /> Default for new placements
              </label>
              {panelId && (
                <label className="row small">
                  <input type="checkbox" checked={place} onChange={(e) => setPlace(e.target.checked)} /> Place in the current panel
                </label>
              )}
            </>
          )}
          {source === 'layers' && (
            <label className="row small">
              <input type="checkbox" checked={hideSource} onChange={(e) => setHideSource(e.target.checked)} /> Hide the source layers afterwards
            </label>
          )}
          {target.kind === 'variant' && target.lineageId && <p className="faint small">Panels already showing the previous version keep it. Use “Replace in linked panels” from a draft review to update them.</p>}
        </div>
      </div>
    </Modal>
  );
}

export function CharacterSheetDialog({ store, characterId, onClose, onCreate, onVariation }: { store: EditorStore; characterId: ID; onClose: () => void; onCreate: (t: CreateTarget, s: CreateSource) => void; onVariation: (variantId?: ID) => void }) {
  const project = useEditor(store, (s) => s.project);
  const panelId = useEditor(store, (s) => s.panelId);
  const c = project.characters[characterId];
  const [traitDraft, setTraitDraft] = useState('');
  const lins = useMemo(() => lineages(project, characterId), [project, characterId]);
  if (!c) return null;
  const up = (patch: Parameters<typeof store.dispatch>[0] extends never ? never : Record<string, unknown>) => store.dispatch({ type: 'updateCharacter', characterId, patch: patch as never }, { groupKey: `char:${characterId}:${Object.keys(patch)[0]}` });

  /** Put a variant's (or reference's) art into the current panel as an editable group to paint over. */
  const openForEditing = (art: { asset?: string; snapshot: LayerSnapshot | null; name: string }, versionOf: { lineageId?: ID; reference?: ID }) => {
    if (!panelId) return store.toast('Select a panel to edit in.', 'error');
    const gid = newId('ly');
    let children: Layer[];
    if (art.snapshot) children = cloneLayers(art.snapshot.layers, (p) => newId(p));
    else {
      const a = art.asset ? project.assets[art.asset] : null;
      if (!a) return;
      const s = Math.min(1, 560 / a.height, 560 / a.width);
      children = [{ ...layerBase(newId('ly'), art.name), kind: 'image', asset: a.hash, space: 'panel', x: 400, y: project.panels[panelId].height / 2, scale: +s.toFixed(4), rotation: 0, flipX: false }, paintLayer(newId('ly'), 'Paint over')];
    }
    const r = store.dispatch({ type: 'addLayer', panelId, layer: groupLayer(gid, `Editing: ${art.name}`, children) });
    if (r.ok) {
      store.selectLayer(gid);
      store.set({ workspace: 'draw' });
      store.toast(`Paint on the group, then choose “Save as new version” in the ${c.name} sheet with the group selected.`);
      pendingVersion.set(gid, versionOf);
      onClose();
    }
  };

  return (
    <Modal title={`${c.name} — character sheet`} onClose={onClose} size="full">
      <div className="grid3" style={{ gridTemplateColumns: '300px 1fr 1fr' }}>
        <div className="stack">
          <div className="field">
            <label htmlFor="cs-name">Name</label>
            <input id="cs-name" type="text" defaultValue={c.name} onBlur={(e) => e.target.value !== c.name && up({ name: e.target.value })} />
          </div>
          <label className="muted small" htmlFor="cs-notes">
            Notes
          </label>
          <textarea id="cs-notes" rows={4} defaultValue={c.notes} onBlur={(e) => e.target.value !== c.notes && up({ notes: e.target.value })} />
          <div className="section-title" style={{ marginTop: 6 }}>
            Traits to carry forward
          </div>
          <ul className="checklist">
            {c.traits.map((t, i) => (
              <li key={i} className="row nowrap">
                <span className="truncate" style={{ flex: 1 }}>
                  {t}
                </span>
                <button className="btn icon sm ghost" aria-label={`Remove trait ${t}`} onClick={() => up({ traits: c.traits.filter((_, k) => k !== i) })}>
                  <Trash2 size={12} />
                </button>
              </li>
            ))}
          </ul>
          <div className="row nowrap">
            <input type="text" value={traitDraft} placeholder="e.g. round glasses" aria-label="New trait" onChange={(e) => setTraitDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && traitDraft.trim() && (up({ traits: [...c.traits, traitDraft.trim()] }), setTraitDraft(''))} style={{ flex: 1 }} />
            <button className="btn sm" disabled={!traitDraft.trim()} onClick={() => (up({ traits: [...c.traits, traitDraft.trim()] }), setTraitDraft(''))}>
              Add
            </button>
          </div>
          <div className="section-title" style={{ marginTop: 6 }}>
            Swatches
          </div>
          <div className="row">
            {c.swatches.map((s, i) => (
              <span key={i} className="row nowrap" style={{ gap: 2 }}>
                <input type="color" value={s.slice(0, 7)} aria-label={`Swatch ${i + 1}`} onChange={(e) => up({ swatches: c.swatches.map((x, k) => (k === i ? e.target.value : x)) })} />
                <button className="btn icon sm ghost" aria-label="Use as brush colour" title="Use as brush colour" onClick={() => store.setTool({ color: s.slice(0, 7) })}>
                  ✎
                </button>
              </span>
            ))}
            <button className="btn icon sm" aria-label="Add swatch" onClick={() => up({ swatches: [...c.swatches, store.getState().tool.color] })}>
              <Plus size={12} />
            </button>
          </div>
        </div>
        <div className="stack">
          <div className="row">
            <div className="section-title" style={{ margin: 0 }}>
              References
            </div>
            <span className="spacer" />
            <button className="btn sm" onClick={() => onCreate({ kind: 'reference', characterId }, 'import')}>
              + From file
            </button>
            <button className="btn sm" onClick={() => onCreate({ kind: 'reference', characterId }, 'layers')}>
              + From layers
            </button>
          </div>
          <div className="cast-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))' }}>
            {c.referenceIds.map((rid) => {
              const r = project.references[rid];
              const versions: string[] = [];
              for (let cur: typeof r | undefined = r; cur; cur = cur.supersedes ? project.references[cur.supersedes] : undefined) versions.push(cur.id);
              return (
                <div key={rid} className="cast-card" style={{ cursor: 'default' }}>
                  <div className="art checker">
                    <AssetImg assets={store.assets} hash={r.asset} alt={r.name} />
                  </div>
                  <span className="label">{r.view}</span>
                  <span className="faint small">
                    v{versions.length}
                    {r.snapshot ? ' · editable layers' : ''}
                  </span>
                  <div className="row">
                    <button className="btn sm" onClick={() => onCreate({ kind: 'reference', characterId, supersedes: rid }, 'import')} title="Upload a new version of this reference">
                      New version
                    </button>
                    <button className="btn sm" onClick={() => openForEditing({ asset: r.asset, snapshot: r.snapshot, name: r.name }, { reference: rid })}>
                      Edit
                    </button>
                  </div>
                </div>
              );
            })}
            {!c.referenceIds.length && <p className="faint small">No references yet. Add a front view to start; more views give the variation studio better guidance.</p>}
          </div>
        </div>
        <div className="stack">
          <div className="row">
            <div className="section-title" style={{ margin: 0 }}>
              Approved variants ({lins.filter((l) => !l.head.panelOnly).length})
            </div>
            <span className="spacer" />
            <button className="btn sm" onClick={() => onCreate({ kind: 'variant', characterId }, 'layers')}>
              + From layers
            </button>
            <button className="btn sm" onClick={() => onCreate({ kind: 'variant', characterId }, 'import')}>
              + From file
            </button>
            <button className="btn sm primary" onClick={() => onVariation()}>
              New variation…
            </button>
          </div>
          {selectedGroupVersion(store) && (
            <div className="notice info">
              You are editing a copy of “{selectedGroupVersion(store)!.name}”.{' '}
              <button className="link" onClick={() => onCreate(selectedGroupVersion(store)!.target as CreateTarget, 'layers')}>
                Save the selected group as a new version
              </button>
            </div>
          )}
          <div className="stack" style={{ maxHeight: '60vh', overflow: 'auto' }}>
            {lins
              .filter((l) => !l.head.panelOnly)
              .map((l) => (
                <div key={l.lineageId} className="card row nowrap" style={{ alignItems: 'flex-start' }}>
                  <div className="checker" style={{ width: 64, height: 86, borderRadius: 6, flex: '0 0 auto', overflow: 'hidden' }}>
                    <VariantArt v={l.head} assets={store.assets} project={project} />
                  </div>
                  <div className="stack" style={{ gap: 3, minWidth: 0, flex: 1 }}>
                    <strong className="truncate">
                      {l.head.name} {l.lineageId === c.defaultLineage && <Star size={12} style={{ color: 'var(--warn)' }} aria-label="Default" />}
                    </strong>
                    <span className="faint small">{lookLabel(l.head.look)}</span>
                    <span className="faint small">
                      v{l.head.version} · {l.head.provenance.kind}
                      {l.versions.length > 1 ? ` · ${l.versions.length} versions kept` : ''}
                    </span>
                    <div className="row">
                      {l.lineageId !== c.defaultLineage && (
                        <button className="btn sm" onClick={() => up({ defaultLineage: l.lineageId })}>
                          Make default
                        </button>
                      )}
                      <button className="btn sm" onClick={() => onVariation(l.head.id)}>
                        Vary…
                      </button>
                      <button className="btn sm" onClick={() => openForEditing({ asset: l.head.art.kind === 'figure' ? l.head.art.asset : undefined, snapshot: l.head.snapshot, name: l.head.name }, { lineageId: l.lineageId })} disabled={l.head.art.kind !== 'figure' && !l.head.snapshot}>
                        Paint over
                      </button>
                    </div>
                  </div>
                </div>
              ))}
          </div>
          <p className="faint small">Every edit is saved as a new version. Earlier versions stay available, and panels keep the version they were placed with.</p>
        </div>
      </div>
      <div className="row">
        <span className="faint small">Looks available: {LOOK_FIELDS.map((f) => `${f} ${new Set(lins.map((l) => l.head.look[f])).size}`).join(' · ')}</span>
      </div>
    </Modal>
  );
}

/** Editing sessions opened from a character sheet: group layer id → what to save it as. Editor state only. */
const pendingVersion = new Map<ID, { lineageId?: ID; reference?: ID }>();

function selectedGroupVersion(store: EditorStore): { name: string; target: CreateTarget } | null {
  const s = store.getState();
  if (s.selection?.kind !== 'layer' || !s.panelId) return null;
  const v = pendingVersion.get(s.selection.layerId);
  if (!v) return null;
  const p = s.project;
  for (const c of Object.values(p.characters)) {
    if (v.reference && c.referenceIds.includes(v.reference)) return { name: p.references[v.reference].name, target: { kind: 'reference', characterId: c.id, supersedes: v.reference } };
    if (v.lineageId) {
      const head = lineages(p, c.id).find((l) => l.lineageId === v.lineageId)?.head;
      if (head) return { name: head.name, target: { kind: 'variant', characterId: c.id, lineageId: v.lineageId, provenance: 'painted-over', sourceIds: [head.id] } };
    }
  }
  return null;
}

export function versionTargetForSelection(store: EditorStore) {
  return selectedGroupVersion(store);
}
