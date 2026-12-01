import { Download, Heart, Loader2 } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import { useEditor, type EditorStore } from '../app/store';
import { catalogInsertCommands, downloadPack, entryArts, favorites, fetchArt, isPackOffline, loadManifest, thumbUrl, toggleFavorite } from '../catalog/client';
import { isShareAlike, type CatalogCategory, type CatalogEntry, type CatalogKitVariant, type CatalogManifest } from '../catalog/types';
import { HOME_ART } from '../assets/homeArt';
import { ChoiceTabs } from './ChoiceTabs';
import { Modal } from './common';

const CATEGORY_LABEL: Record<CatalogCategory, string> = {
  background: 'Backgrounds',
  character: 'Cast',
  creature: 'Creatures',
  prop: 'Props & weapons',
  effect: 'Effects & powers',
  lettering: 'Balloons & SFX',
  texture: 'Paper & texture',
};
const categoryChoices = [
  { value: 'all', label: 'All' },
  { value: 'favorites', label: 'Favorites' },
  ...(Object.keys(CATEGORY_LABEL) as CatalogCategory[]).map((value) => ({ value, label: CATEGORY_LABEL[value] })),
] as const;

const LICENSE_LABEL: Record<string, string> = { 'CC0-1.0': 'CC0 1.0', 'CC-BY-3.0': 'CC BY 3.0', 'CC-BY-4.0': 'CC BY 4.0', 'CC-BY-SA-3.0': 'CC BY-SA 3.0', 'CC-BY-SA-4.0': 'CC BY-SA 4.0', 'public-domain': 'Public domain' };

/** Open artwork catalog: human-made art under CC0, CC BY, CC BY-SA or public domain, with its licence record. */
export function CatalogDialog({
  store,
  initial, initialQuery, castTarget,
  keepOpen,
  backdropScope,
  onClose,
}: {
  store: EditorStore;
  initialQuery?: string; castTarget?: { characterId: string; instanceId: string };
  initial?: CatalogCategory | 'all';
  keepOpen?: boolean;
  backdropScope?: 'scene' | 'panel' | 'layer';
  onClose: () => void;
}) {
  const panelId = useEditor(store, (s) => s.panelId);
  const sceneId = useEditor(store, (s) => s.sceneId);
  return <CatalogBrowser initialQuery={initialQuery} initial={initial} onClose={onClose} editor={{ store, sceneId, panelId, keepOpen, backdropScope, castTarget }} />;
}

export function CatalogBrowser({
  initial,
  initialEntry, initialQuery,
  onClose,
  editor,
}: {
  initial?: CatalogCategory | 'all';
  initialEntry?: string; initialQuery?: string;
  onClose: () => void;
  editor?: { castTarget?: { characterId: string; instanceId: string }; store: EditorStore; sceneId: string; panelId: string | null; backdropScope?: 'scene' | 'panel' | 'layer'; keepOpen?: boolean };
}) {
  const panelId = editor?.panelId;
  const resultsId = useId();
  const [m, setM] = useState<CatalogManifest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<CatalogCategory | 'all' | 'favorites'>(initial ?? 'all');
  const [pack, setPack] = useState('all');
  const [color, setColor] = useState<'any' | 'color' | 'mono'>('any');
  const [genre, setGenre] = useState('any');
  const [license, setLicense] = useState<'any' | 'no-sa'>('any');
  const [style, setStyle] = useState('any');
  const [favs, setFavs] = useState(favorites);
  const [picked, setPicked] = useState<CatalogEntry | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [insertMessage, setInsertMessage] = useState('');
  const [darkPreview, setDarkPreview] = useState(false);
  const [scope, setScope] = useState<'scene' | 'panel' | 'layer'>(editor?.backdropScope ?? (panelId ? 'panel' : 'scene'));
  const [variant, setVariant] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [offline, setOffline] = useState<Record<string, boolean>>({});

  useEffect(() => {
    loadManifest()
      .then(async (mm) => {
        setM(mm);
        if (initialEntry) setPicked(mm.entries.find((entry) => entry.id === initialEntry) ?? null);
        const o: Record<string, boolean> = {};
        for (const p of mm.packs) o[p.id] = await isPackOffline(p.id);
        setOffline(o);
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [initialEntry]);

  const genres = useMemo(() => [...new Set(m?.entries.flatMap((e) => e.genres) ?? [])].sort(), [m]);
  const styles = useMemo(() => [...new Set(m?.entries.map((e) => e.style) ?? [])].sort(), [m]);
  const shown = useMemo(() => {
    if (!m) return [];
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const matches = m.entries.filter((e) => {
      if (cat === 'favorites' ? !favs.has(e.id) : cat !== 'all' && e.category !== cat) return false;
      if (pack !== 'all' && e.pack !== pack) return false;
      if (color !== 'any' && e.color !== color) return false;
      if (genre !== 'any' && !e.genres.includes(genre)) return false;
      if (style !== 'any' && e.style !== style) return false;
      if (license === 'no-sa' && isShareAlike(m.sources[e.sourceId]?.license ?? '')) return false;
      const hay = [e.name, ...e.tags, ...e.genres, e.style, ...(e.kit?.poses ?? []), ...(e.kit?.expressions ?? []), m.sources[e.sourceId]?.creator ?? '']
        .join(' ')
        .toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    if (!initialQuery || q.trim()) return matches;
    const terms = new Set(initialQuery.toLowerCase().match(/[\p{L}\p{N}]+/gu));
    const relevance = (e: CatalogEntry) => [e.name, ...e.tags].join(' ').toLowerCase()
      .split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 2 && terms.has(word)).length;
    return matches.map(entry => ({ entry, score: relevance(entry) }))
      .sort((a, b) => b.score - a.score).map(item => item.entry);
  }, [m, q, cat, pack, color, genre, style, favs, license, initialQuery]);

  useEffect(() => {
    if (picked && !shown.some((entry) => entry.id === picked.id)) {
      setPicked(null);
      setVariant(0);
    }
  }, [picked, shown]);
  const asImageLayer = editor?.backdropScope === 'layer';
  const needsPanel = asImageLayer || picked && !['background', 'prop', 'character'].includes(picked.category);
  const insert = async () => {
    if (!m || !picked || !editor) return;
    const { store, sceneId, panelId, keepOpen } = editor;
    setBusy('insert');
    setError(null);
    try {
      const v: CatalogKitVariant | undefined = picked.kit?.variants[variant];
      const assets = asImageLayer ? [v?.art ?? picked.art ?? picked.kit!.variants[0].art] : entryArts(picked);
      for (const a of assets) if (!store.assets.has(a.sha256)) store.assets.add(a.sha256, await fetchArt(a));
      const { label, commands } = catalogInsertCommands(store.project, m, picked, { sceneId, panelId, backdropScope: scope, asImageLayer, castTarget: editor.castTarget }, v);
      if (store.dispatch({ type: 'batch', label, commands }).ok) {
        if (picked.category === 'background' && scope === 'panel' && panelId) store.selectBackground(panelId);
        if (asImageLayer || (picked.category === 'background' && scope === 'layer')) {
          const added = commands.find((command) => command.type === 'addLayer');
          if (added && store.getState().panelId === added.panelId) {
            store.selectLayer(added.layer.id);
            if (asImageLayer) store.setTool({ tool: 'move' });
          }
        }
        store.toast(`${label}. Its licence record was copied into this comic.`);
        if (keepOpen) setInsertMessage(label + ' inserted');
        else onClose();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const galleryImage = editor ? undefined : HOME_ART.find((piece) => piece.id === picked?.id)?.image;
  const src = picked && m ? m.sources[picked.sourceId] : null;
  return (
    <Modal
      title="Artwork catalog"
      size="full"
      onClose={onClose}
      footer={
        <>
          {insertMessage && (
            <span className="small catalog-insert-status" role="status">
              {insertMessage}
            </span>
          )}
          <span className="small muted catalog-footnote" style={{ flex: 1 }}>
            {editor
              ? 'Catalog art uses CC0, CC BY, CC BY-SA, or public domain terms. Inserted art and its licence travel inside your comic and its .panelcraft file.'
              : 'Save favorites here, then insert them from the library while drawing.'}
          </span>
          <button className="btn" onClick={onClose}>
            Close
          </button>
          {editor && (
            <button
              className="btn primary"
              disabled={!picked || !!busy || (!!needsPanel && !panelId)}
              onClick={() => void insert()}
              title={needsPanel && !panelId ? 'Select a panel first' : undefined}
            >
              {busy === 'insert' ? <Loader2 size={13} className="spin" /> : null} {editor.castTarget ? 'Use for this character' : asImageLayer ? 'Add image layer' : 'Insert'}
            </button>
          )}
        </>
      }
    >
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {!m ? (
        <p className="muted">
          <Loader2 size={14} className="spin" /> Loading the catalog…
        </p>
      ) : (
        <div className="catalog" data-picked={!!picked}>
          <div className="catalog-filters row" data-open={filtersOpen}>
            <input
              type="search"
              aria-label="Search the catalog"
              placeholder="Search: sword, classroom, smile, lightning…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              style={{ flex: 1, minWidth: 220 }}
            />
            <button className="btn sm catalog-filter-toggle" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
              Filters
            </button>
            <select aria-label="Pack" value={pack} onChange={(e) => setPack(e.target.value)}>
              <option value="all">All packs</option>
              {m.packs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select aria-label="Genre" value={genre} onChange={(e) => setGenre(e.target.value)}>
              <option value="any">Any genre</option>
              {genres.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
            <select aria-label="Style" value={style} onChange={(e) => setStyle(e.target.value)}>
              <option value="any">Any style</option>
              {styles.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
            <select aria-label="Licence" value={license} onChange={(e) => setLicense(e.target.value as typeof license)}>
              <option value="any">Any open licence</option>
              <option value="no-sa">No ShareAlike</option>
            </select>
            <select aria-label="Colour" value={color} onChange={(e) => setColor(e.target.value as typeof color)}>
              <option value="any">Colour or mono</option>
              <option value="color">Colour</option>
              <option value="mono">Monochrome</option>
            </select>
          </div>
          <ChoiceTabs label="Category" panelId={resultsId} choices={editor?.castTarget ? categoryChoices.filter(c => c.value === 'character') : categoryChoices} selected={cat} onSelect={setCat} />
          <p className="catalog-count small muted" role="status">
            {initialQuery && !q.trim() && <>Setting: {initialQuery} · </>}{shown.length} of {m.entries.length} entries
          </p>
          <details className="offline-packs">
            <summary>Offline packs</summary>
            {m.packs.map((p) => (
              <div className="row small" key={p.id}>
                <span style={{ flex: 1 }}>
                  {p.name} · {p.entryIds.length} entries · {(p.bytes / 1e6).toFixed(1)} MB
                </span>
                {offline[p.id] ? (
                  <span className="chip">offline</span>
                ) : (
                  <button
                    className="btn sm"
                    disabled={!!busy}
                    aria-label={`Download ${p.name} for offline use`}
                    onClick={async () => {
                      setBusy(p.id);
                      try {
                        await downloadPack(m, p.id);
                        setOffline((o) => ({ ...o, [p.id]: true }));
                      } catch (e) {
                        setError(e instanceof Error ? e.message : String(e));
                      } finally {
                        setBusy(null);
                      }
                    }}
                  >
                    {busy === p.id ? <Loader2 size={12} className="spin" /> : <Download size={12} />}
                  </button>
                )}
              </div>
            ))}
          </details>
          <div className="catalog-body" id={resultsId} role="tabpanel" aria-label={categoryChoices.find((choice) => choice.value === cat)?.label}>
            <ul className="art-grid" aria-label="Catalog entries">
              {shown.map((e) => (
                <li key={e.id}>
                  <button className="art-item" aria-pressed={picked?.id === e.id} onClick={() => (setPicked(e), setVariant(0))} title={e.name}>
                    <span className="art-thumb">
                      <img src={thumbUrl(e)} alt="" loading="lazy" />
                    </span>
                    <span>
                      <b>{e.name}</b>
                      {favs.has(e.id) && <Heart size={11} fill="currentColor" style={{ marginLeft: 4 }} aria-label="Favorite" />}
                      <br />
                      <span className="faint" style={{ padding: 0 }}>
                        {LICENSE_LABEL[m.sources[e.sourceId]?.license] ?? ''} ·{' '}
                        {e.kit ? (e.kit.singlePose ? 'single pose' : `${e.kit.poses.length} poses`) : CATEGORY_LABEL[e.category]}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
              {!shown.length && <li className="muted small">Nothing matches these filters.</li>}
            </ul>
            <aside className="catalog-detail" aria-label="Entry details">
              {picked && (
                <button className="btn catalog-back" onClick={() => setPicked(null)}>
                  ‹ Browse entries
                </button>
              )}
              {picked && src ? (
                <div className="stack">
                  <div className={'large-preview' + (darkPreview ? ' dark' : '')}>
                    <img src={galleryImage ?? thumbUrl(picked)} alt={picked.name} />
                  </div>
                  <button className="btn sm" aria-pressed={darkPreview} onClick={() => setDarkPreview(!darkPreview)}>
                    Dark preview background
                  </button>
                  {picked.category === 'background' && panelId && !asImageLayer && (
                    <label>
                      Apply backdrop to{' '}
                      <select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}>
                        <option value="scene">Whole scene</option>
                        <option value="panel">Selected panel</option>
                        <option value="layer">New image layer</option>
                      </select>
                    </label>
                  )}
                  <div className="row">
                    <h3 style={{ margin: 0, flex: 1 }}>{picked.name}</h3>
                    <button
                      className="btn sm ghost"
                      aria-pressed={favs.has(picked.id)}
                      aria-label={favs.has(picked.id) ? 'Remove from favorites' : 'Add to favorites'}
                      onClick={() => setFavs(new Set(toggleFavorite(picked.id)))}
                    >
                      <Heart size={13} fill={favs.has(picked.id) ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                  {editor && picked.kit && (
                    <div className="field">
                      <label htmlFor="cat-variant">{picked.kit.singlePose ? 'Expression (single pose)' : 'Pose and expression'}</label>
                      <select id="cat-variant" value={variant} onChange={(e) => setVariant(Number(e.target.value))}>
                        {picked.kit.variants.map((v, i) => (
                          <option key={v.name} value={i}>
                            {v.name}
                          </option>
                        ))}
                      </select>
                      <p className="faint small">The whole kit joins your cast; this variant is placed in the panel.</p>
                    </div>
                  )}
                  <dl className="preset-facts">
                    <dt>Creator</dt>
                    <dd>{src.creator}</dd>
                    <dt>Licence</dt>
                    <dd>
                      <a href={src.licenseUrl} target="_blank" rel="noreferrer">
                        {LICENSE_LABEL[src.license]}
                      </a>
                      {picked.attributionRequired ? ' · credit required' : ''}
                    </dd>
                    {isShareAlike(src.license) && (
                      <>
                        <dt>ShareAlike</dt>
                        <dd className="small" role="note">
                          A comic that adapts this art must be published under {LICENSE_LABEL[src.license]} or a compatible licence. Use CC0 or CC BY art instead if you want to keep other rights.
                        </dd>
                      </>
                    )}
                    <dt>Source</dt>
                    <dd>
                      <a href={src.sourceUrl} target="_blank" rel="noreferrer">
                        {src.title}
                      </a>{' '}
                      ({src.published})
                    </dd>
                    <dt>Changes</dt>
                    <dd>{picked.modifications}</dd>
                    <dt>Made by hand</dt>
                    <dd className="small">{src.humanAuthorshipEvidence}</dd>
                  </dl>
                </div>
              ) : (
                <p className="muted small">Pick an entry to see its creator, licence and what was changed.</p>
              )}
            </aside>
          </div>
        </div>
      )}
    </Modal>
  );
}
