import { ChevronDown, ChevronRight, Plus, Search, Sparkles, Star, Upload, Wand2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useEditor, type AssetStore, type EditorStore } from '../app/store';
import { lineages, lookLabel } from '../domain/resolve';
import { LOOK_FIELDS, type Character, type ID, type LookField, type Project, type VariantVersion } from '../domain/types';
import { AssetImg } from './common';

export interface CastActions {
  createCharacter: (from: 'layers' | 'crop' | 'import') => void;
  newVariation: (characterId: ID, opts?: { panelId?: ID; instanceId?: ID; variantId?: ID }) => void;
  openSheet: (characterId: ID) => void;
  openDraft: (draftId: ID) => void;
}

const recent: ID[] = [];
export function noteRecent(variantId: ID) {
  const i = recent.indexOf(variantId);
  if (i >= 0) recent.splice(i, 1);
  recent.unshift(variantId);
  recent.length = Math.min(recent.length, 24);
}

/** Thumbnail for a variant: figure art, or a body+head composite for modular art. */
export function VariantArt({ v, assets, project }: { v: VariantVersion; assets: AssetStore; project: Project }) {
  if (v.art.kind === 'figure') return <AssetImg assets={assets} hash={v.art.asset} alt={v.name} />;
  const body = project.assets[v.art.body];
  const head = project.assets[v.art.head];
  if (!body || !head) return null;
  const neck = body.anchors.neck ?? { x: body.width / 2, y: 0 };
  const hn = head.anchors.neck ?? { x: head.width / 2, y: head.height };
  const top = Math.min(0, neck.y - hn.y);
  const h = body.height - top;
  const w = body.width;
  return (
    <svg viewBox={`0 ${top} ${w} ${h}`} role="img" aria-label={v.name} style={{ width: '100%', height: '100%' }}>
      <image href={assets.url(body.hash)} width={body.width} height={body.height} />
      <image href={assets.url(head.hash)} x={neck.x - hn.x} y={neck.y - hn.y} width={head.width} height={head.height} />
    </svg>
  );
}

export function CastDrawer({ store, actions }: { store: EditorStore; actions: CastActions }) {
  const project = useEditor(store, (s) => s.project);
  const panelId = useEditor(store, (s) => s.panelId);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<ID | null>(() => Object.keys(project.characters)[0] ?? null);
  const [filters, setFilters] = useState<Partial<Record<LookField, string>>>({});
  const chars = Object.values(project.characters)
    .filter((c) => !q.trim() || c.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  const drafts = Object.values(project.drafts).filter((d) => d.status !== 'discarded').sort((a, b) => b.createdAt - a.createdAt);

  const summon = (c: Character, v: VariantVersion) => {
    if (!panelId) return store.toast('Select a panel to place a character in.', 'error');
    const panel = project.panels[panelId];
    const existing = panel.characters.find((i) => i.characterId === c.id);
    noteRecent(v.id);
    if (existing) {
      // Already on stage: switch art for this placement.
      const r = store.dispatch(
        v.panelOnly
          ? { type: 'setArtOverride', panelId, instanceId: existing.id, variantId: v.id }
          : { type: 'setLook', panelId, instanceId: existing.id, look: { ...v.look }, pin: v.id },
      );
      if (r.ok) store.toast(`${c.name} now shows “${v.name}” in this panel.`);
      return;
    }
    const r = store.dispatch({ type: 'placeCharacter', panelId, characterId: c.id, variantId: v.id });
    if (r.ok) store.toast(`Placed ${c.name} (${v.name}).`);
  };

  return (
    <div className="stack">
      <div className="row nowrap">
        <div style={{ position: 'relative', flex: 1 }}>
          <Search size={13} style={{ position: 'absolute', left: 8, top: 8, color: 'var(--faint)' }} />
          <input type="search" placeholder="Search cast…" aria-label="Search characters" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: '100%', paddingLeft: 26 }} />
        </div>
        <NewCharacterMenu actions={actions} />
      </div>
      {chars.length === 0 && (
        <div className="empty-state small">
          {Object.keys(project.characters).length ? 'No characters match.' : 'No characters yet. Paste a script in Write to create stand-in characters for each speaker, or create one from your drawing or an image.'}
        </div>
      )}
      {chars.map((c) => (
        <CharacterGroup
          key={c.id}
          c={c}
          project={project}
          assets={store.assets}
          open={open === c.id}
          onToggle={() => setOpen(open === c.id ? null : c.id)}
          filters={filters}
          setFilters={setFilters}
          onSummon={(v) => summon(c, v)}
          actions={actions}
          panelId={panelId}
        />
      ))}
      {drafts.length > 0 && (
        <div className="section">
          <div className="section-title">
            <Sparkles size={12} /> Draft tray ({drafts.length})
          </div>
          <div className="cast-grid">
            {drafts.map((d) => (
              <button key={d.id} className="cast-card" onClick={() => actions.openDraft(d.id)} aria-label={`Draft for ${d.characterId ? project.characters[d.characterId]?.name : 'asset'}: ${d.status}`}>
                <div className="art checker">{d.resultAsset ? <AssetImg assets={store.assets} hash={d.resultAsset} alt="Draft result" /> : <span className="small faint">{d.status === 'pending' ? 'Working…' : d.status}</span>}</div>
                <span className="label truncate">{d.characterId ? project.characters[d.characterId]?.name : 'Asset'}</span>
                <span className={`chip ${d.status === 'ready' ? 'accent' : d.status === 'failed' ? 'err' : ''}`}>{d.status === 'ready' ? 'Review' : d.status}</span>
              </button>
            ))}
          </div>
          <p className="faint small">Drafts are never placed in panels until you approve them.</p>
        </div>
      )}
    </div>
  );
}

function NewCharacterMenu({ actions }: { actions: CastActions }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="menu">
      <button className="btn sm primary" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Plus size={13} /> Character
      </button>
      {open && (
        <div className="menu-pop" role="menu" onMouseLeave={() => setOpen(false)}>
          {(
            [
              ['layers', 'From selected layers', 'Keeps the editable layers with the reference.'],
              ['crop', 'From a crop of this panel', 'Saves exactly what is inside the selection or chosen box.'],
              ['import', 'From an image file…', 'PNG, JPEG or WebP.'],
            ] as const
          ).map(([k, label, hint]) => (
            <button
              key={k}
              role="menuitem"
              onClick={() => {
                setOpen(false);
                actions.createCharacter(k);
              }}
            >
              {k === 'import' ? <Upload size={14} /> : <Sparkles size={14} />}
              <span className="stack" style={{ gap: 0 }}>
                <span>{label}</span>
                <span className="faint small">{hint}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

function CharacterGroup(props: {
  c: Character;
  project: Project;
  assets: AssetStore;
  open: boolean;
  onToggle: () => void;
  filters: Partial<Record<LookField, string>>;
  setFilters: (f: Partial<Record<LookField, string>>) => void;
  onSummon: (v: VariantVersion) => void;
  actions: CastActions;
  panelId: ID | null;
}) {
  const { c, project, assets, open, filters, setFilters, actions } = props;
  const all = useMemo(() => lineages(project, c.id).map((l) => l.head).filter((v) => !v.panelOnly), [project, c.id]);
  const opts = useMemo(() => {
    const o: Record<LookField, string[]> = { outfit: [], pose: [], expression: [], view: [] };
    for (const v of all) for (const f of LOOK_FIELDS) if (!o[f].includes(v.look[f])) o[f].push(v.look[f]);
    return o;
  }, [all]);
  const shown = all
    .filter((v) => LOOK_FIELDS.every((f) => !filters[f] || v.look[f] === filters[f]))
    .sort((a, b) => {
      const score = (v: VariantVersion) => (v.lineageId === c.defaultLineage ? -1000 : 0) + (recent.includes(v.id) ? recent.indexOf(v.id) - 100 : 0);
      return score(a) - score(b) || a.name.localeCompare(b.name);
    });
  const def = all.find((v) => v.lineageId === c.defaultLineage) ?? all[0];
  const ref = c.referenceIds.length ? project.references[c.referenceIds[0]] : null;
  return (
    <div>
      <div className="char-head" role="button" tabIndex={0} aria-expanded={open} onClick={props.onToggle} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), props.onToggle())}>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <span className="avatar checker">{def ? <VariantArt v={def} assets={assets} project={project} /> : ref ? <AssetImg assets={assets} hash={ref.asset} alt="" /> : null}</span>
        <span className="stack" style={{ gap: 0, minWidth: 0, flex: 1 }}>
          <strong className="truncate" title={c.name}>
            {c.name}
          </strong>
          <span className="faint small">
            {all.length} variant{all.length === 1 ? '' : 's'} · {c.referenceIds.length} reference{c.referenceIds.length === 1 ? '' : 's'}
          </span>
        </span>
        <button className="btn icon sm ghost" title="Character sheet" aria-label={`Open ${c.name}'s sheet`} onClick={(e) => (e.stopPropagation(), actions.openSheet(c.id))}>
          ⋯
        </button>
      </div>
      {open && (
        <div className="stack" style={{ padding: '6px 0 10px 4px' }}>
          <div className="row">
            {LOOK_FIELDS.map((f) =>
              opts[f].length > 1 ? (
                <select key={f} aria-label={`Filter by ${f}`} value={filters[f] ?? ''} onChange={(e) => setFilters({ ...filters, [f]: e.target.value || undefined })} style={{ height: 24, fontSize: 11, maxWidth: 110 }}>
                  <option value="">Any {f}</option>
                  {opts[f].map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              ) : null,
            )}
          </div>
          <div className="cast-grid" role="list" aria-label={`${c.name} variants`}>
            {shown.map((v) => (
              <button
                key={v.id}
                role="listitem"
                className="cast-card"
                aria-label={`${v.name}${v.version > 1 ? ` (v${v.version})` : ''}`}
                title={`${v.name}: ${lookLabel(v.look)}${props.panelId ? ' — click to place in this panel' : ''}`}
                onClick={() => props.onSummon(v)}
                draggable
                onDragStart={(e) => e.dataTransfer.setData('application/x-panelcraft-variant', v.id)}
              >
                <div className="art checker">
                  <VariantArt v={v} assets={assets} project={project} />
                </div>
                <span className="label truncate">{v.name}</span>
                {v.lineageId === c.defaultLineage && <Star size={12} className="star" aria-label="Default" />}
                {v.version > 1 && <span className="chip">v{v.version}</span>}
              </button>
            ))}
          </div>
          {shown.length === 0 && <p className="faint small">No variants match these filters.</p>}
          <button className="btn sm" onClick={() => actions.newVariation(c.id)}>
            <Wand2 size={13} /> New variation…
          </button>
        </div>
      )}
    </div>
  );
}
