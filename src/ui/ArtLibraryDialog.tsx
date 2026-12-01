import { useEffect, useMemo, useState } from 'react';
import { useEditor, type EditorStore } from '../app/store';
import type { ArtKind, ArtPiece } from '../assets/art/backdrops';
import type { InsertMode } from '../assets/library';
import { Modal } from './common';

const TABS: { kind: ArtKind; label: string }[] = [
  { kind: 'backdrop', label: 'Backdrops' },
  { kind: 'effect', label: 'Panel effects' },
  { kind: 'overlay', label: 'Overlays' },
  { kind: 'prop', label: 'Props' },
  { kind: 'creature', label: 'Creatures' },
];

const MODE_TEXT: Record<InsertMode, string> = {
  'image-layer': 'Adds this artwork as a separate image layer in the selected panel.',
  'scene-backdrop': 'Sets the backdrop for every panel in this scene. It moves with each panel’s camera.',
  'panel-background': 'Fills this panel behind the characters, replacing the backdrop here only.',
  overlay: 'Adds a layer over the characters and under the lettering in this panel.',
  prop: 'Adds a tracked prop to the story, held by the first character in this panel.',
  creature: 'Adds a scene image you can move and scale in this panel.',
};

/** Built-in, original art (backdrops, effects, overlays, props) that any comic can use. */
export function ArtLibraryDialog({ store, initialKind = 'backdrop', onClose }: { store: EditorStore; initialKind?: ArtKind; onClose: () => void }) {
  const project = useEditor(store, (s) => s.project);
  const panelId = useEditor(store, (s) => s.panelId);
  const sceneId = useEditor(store, (s) => s.sceneId);
  const [kind, setKind] = useState<ArtKind>(initialKind);
  const [lib, setLib] = useState<typeof import('../assets/library') | null>(null);
  const [art, setArt] = useState<ArtPiece[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState<'panel' | 'scene' | 'layer'>(panelId ? 'panel' : 'scene');
  const [scope, setScope] = useState<'scene' | 'location'>('scene');
  const scene = project.scenes[sceneId];
  const location = scene?.locationId ? project.locations[scene.locationId] : null;
  const sharedWith = location ? Object.values(project.scenes).filter((x) => x.id !== sceneId && x.locationId === location.id) : [];
  useEffect(() => {
    void Promise.all([import('../assets/library'), import('../assets/art/backdrops')]).then(([l, b]) => {
      setLib(l);
      setArt(b.ART);
    });
  }, []);
  const thumbs = useMemo(() => new Map(art.map((a) => [a.key, URL.createObjectURL(new Blob([a.svg], { type: 'image/svg+xml' }))])), [art]);
  useEffect(() => () => thumbs.forEach((u) => URL.revokeObjectURL(u)), [thumbs]);
  const items = art.filter((a) => a.kind === kind);
  const piece = art.find((a) => a.key === picked) ?? null;
  const backdropModes = { panel: 'panel-background', scene: 'scene-backdrop', layer: 'image-layer' } as const;
  const mode = piece?.kind === 'backdrop' ? backdropModes[target] : piece && lib ? lib.defaultMode(piece) : null;
  const needsPanel = mode !== null && mode !== 'scene-backdrop' && !panelId;

  const insert = async () => {
    if (!piece || !lib || !mode) return;
    setError(null);
    try {
      const a = await lib.artAsset(piece.key);
      store.assets.add(a.meta.hash, a.blob);
      const { label, commands } = lib.insertArtCommands(project, piece, a.meta, { sceneId, panelId }, mode, { scope });
      const r = store.dispatch({ type: 'batch', label, commands });
      if (r.ok) {
        if (piece.kind === 'backdrop' && panelId && target === 'panel') store.selectBackground(panelId);
        if (mode === 'image-layer') {
          const added = commands.find((command) => command.type === 'addLayer');
          if (added && store.getState().panelId === added.panelId) store.selectLayer(added.layer.id);
        }
        store.toast(`${label}.`);
        onClose();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Modal
      title="Art library"
      size="wide"
      onClose={onClose}
      footer={
        <>
          <span className="small muted" style={{ flex: 1 }}>
            {mode ? MODE_TEXT[mode] : 'Original PanelCraft artwork, free to use in your comics.'}
          </span>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!piece || needsPanel} onClick={() => void insert()} title={needsPanel ? 'Select a panel first' : undefined}>
            {mode === 'scene-backdrop' ? 'Use as scene backdrop' : 'Insert'}
          </button>
        </>
      }
    >
      <div className="art-tabs" role="tablist" aria-label="Art type">
        {TABS.map((t) => (
          <button key={t.kind} role="tab" aria-selected={kind === t.kind} className={`btn sm ${kind === t.kind ? 'primary' : ''}`} onClick={() => (setKind(t.kind), setPicked(null))}>
            {t.label}
          </button>
        ))}
      </div>
      {piece?.kind === 'backdrop' && panelId && <label>Apply backdrop to
        <select value={target} onChange={(e) => setTarget(e.target.value as typeof target)}>
          <option value="panel">Selected panel</option>
          <option value="layer">New image layer</option>
          <option value="scene">Whole scene</option>
        </select>
      </label>}
      {mode === 'scene-backdrop' && location && sharedWith.length > 0 && (
        <fieldset className="card row" style={{ gap: 14 }} aria-label="Backdrop scope">
          <span className="small">“{location.name}” is also used by {sharedWith.map((x) => x.title).join(', ')}.</span>
          <label className="small">
            <input type="radio" name="bd-scope" checked={scope === 'scene'} onChange={() => setScope('scene')} /> Only “{scene.title}”
          </label>
          <label className="small">
            <input type="radio" name="bd-scope" checked={scope === 'location'} onChange={() => setScope('location')} /> All {sharedWith.length + 1} scenes at this location
          </label>
        </fieldset>
      )}
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {!art.length ? (
        <p className="muted">Loading the library…</p>
      ) : (
        <ul className="art-grid" aria-label={TABS.find((t) => t.kind === kind)?.label}>
          {items.map((a) => (
            <li key={a.key}>
              <button className="art-item" aria-pressed={picked === a.key} onClick={() => setPicked(a.key)} title={a.hint}>
                <span className={`art-thumb ${a.kind === 'overlay' ? 'overlay' : ''} ${a.kind === 'backdrop' || a.kind === 'effect' ? 'cover' : ''}`}>
                  <img src={thumbs.get(a.key)} alt="" />
                </span>
                <span>
                  <b>{a.name}</b>
                  <br />
                  <span className="faint" style={{ padding: 0 }}>
                    {a.hint}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
