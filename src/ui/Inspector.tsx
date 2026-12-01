import { Link2Off, Sparkles, Wand2 } from 'lucide-react';
import { useState } from 'react';
import { useEditor, type EditorStore } from '../app/store';
import { BUILTIN_STYLES } from '../domain/defaults';
import type { LayerPatch } from '../domain/commands';
import { findLayer } from '../domain/layers';
import { evaluateContinuity, expectedPropHolder, lineages, lookOptions, resolvePanel, type LookSource, type ResolvedInstance } from '../domain/resolve';
import {
  BLEND_MODES,
  GAP_MAX,
  GAP_MIN,
  LOOK_FIELDS,
  PANEL_HEIGHT_MAX,
  PANEL_HEIGHT_MIN,
  POSITION_MAX,
  POSITION_MIN,
  SCALE_MAX,
  SCALE_MIN,
  type BubbleKind,
  type Effects,
  type Framing,
  type ID,
  type Layer,
  type LookField,
  type Project,
} from '../domain/types';
import { buildRenderPlan, pacingFlags } from '../render/plan';
import { metrics } from '../render/service';
import { NumberField, Slider } from './common';
import { CharacterCrop, ImageCrop } from './CharacterCrop';

export interface InspectorActions {
  previewScene: (change: { sceneId: ID; characterId: ID; field: LookField; value: string }) => void;
  deletePanel: (panelId: ID) => void;
  split: (lineId: ID) => void;
  resolveIssue: (issueId: string) => void;
  detach: (panelId: ID, instanceId: ID) => void;
  reviseArtwork: (panelId: ID, layerId: ID, hash: string) => void;
  newVariation: (characterId: ID, opts?: { panelId?: ID; instanceId?: ID }) => void;
  createCharacter: (from: 'layers' | 'crop' | 'import') => void;
  browseArt: (initial?: 'backdrop' | 'effect' | 'overlay' | 'prop' | 'creature', scope?: 'scene' | 'panel') => void;
}

const SOURCE_LABEL: Record<LookSource, string> = { override: 'this panel', continuity: 'story event', scene: 'scene default', character: 'character default' };
const KIND_LABEL: Record<BubbleKind, string> = { speech: 'Speech', thought: 'Thought', whisper: 'Whisper', shout: 'Shout', caption: 'Caption', sfx: 'Sound effect' };

export function Inspector({ store, actions }: { store: EditorStore; actions: InspectorActions }) {
  const project = useEditor(store, (s) => s.project);
  const panelId = useEditor(store, (s) => s.panelId);
  const selection = useEditor(store, (s) => s.selection);
  if (!panelId || !project.panels[panelId]) return <p className="muted">Select a panel.</p>;
  const panel = project.panels[panelId];
  const layer = selection?.kind === 'layer' ? findLayer(panel.layers, selection.layerId)?.layer : null;
  if (!layer) return <PanelProps store={store} project={project} panelId={panelId} actions={actions} />;
  return (
    <div>
      <LayerContent store={store} project={project} panelId={panelId} layer={layer} actions={actions} />
      <LayerCommon store={store} panelId={panelId} layer={layer} />
    </div>
  );
}

function Issues({ store, project, panelId, actions }: { store: EditorStore; project: Project; panelId: ID; actions: InspectorActions }) {
  const issues = evaluateContinuity(project).filter((i) => i.panelId === panelId);
  const plan = buildRenderPlan(project, panelId, metrics());
  const flags = pacingFlags(plan);
  const panel = project.panels[panelId];
  if (!issues.length && !flags.length && !plan.missing.length) return null;
  const name = (id: ID | null) => (id ? project.characters[id]?.name : 'nobody');
  return (
    <div className="stack" style={{ marginBottom: 10 }}>
      {plan.missing.map((m) => (
        <div className="notice error" key={m.instanceId}>
          {m.reason}
        </div>
      ))}
      {issues.map((i) => (
        <div className="notice" key={i.id} role="status">
          <strong>Continuity:</strong>{' '}
          {i.kind === 'outfit'
            ? `${project.characters[i.characterId].name} wears “${i.explicit}”, the story says “${i.expected}”.`
            : `${project.props[i.propId]?.name} is held by ${name(i.explicit)}, the story says ${name(i.expected)}.`}{' '}
          <button className="link" onClick={() => actions.resolveIssue(i.id)}>
            Resolve…
          </button>
        </div>
      ))}
      {flags.map((f, k) => {
        const b = panel.bubbles.find((x) => x.id === f.bubbleIds[0]);
        const lb = plan.bubbles.find((x) => x.bubbleId === f.bubbleIds[0]);
        return (
          <div className="notice" key={k}>
            <strong>{f.kind === 'overflow' ? 'Lettering overflow' : 'Crowded panel'}:</strong> {f.message}
            <div className="row" style={{ marginTop: 6 }}>
              {b && f.kind === 'overflow' && b.width < 760 && (
                <button className="btn sm" onClick={() => store.dispatch({ type: 'setBubble', panelId, bubbleId: b.id, patch: { width: Math.min(784, b.width + 100) } })}>
                  Widen to {Math.min(784, b.width + 100)}
                </button>
              )}
              {f.kind === 'overflow' && panel.height < PANEL_HEIGHT_MAX && (
                <button className="btn sm" onClick={() => store.dispatch({ type: 'setPanel', panelId, patch: { height: Math.min(PANEL_HEIGHT_MAX, panel.height + 150) } })}>
                  Panel height {Math.min(PANEL_HEIGHT_MAX, panel.height + 150)}
                </button>
              )}
              {b && f.kind === 'overflow' && (
                <button className="btn sm" onClick={() => actions.split(b.lineId)}>
                  Split line…
                </button>
              )}
              {f.kind === 'crowded' && lb && (() => {
                const b2 = panel.bubbles.find((x) => x.id === f.bubbleIds[1]);
                const y = Math.round(lb.y + lb.h + 16);
                return b2 ? (
                  <button className="btn sm" onClick={() => store.dispatch({ type: 'setBubble', panelId, bubbleId: b2.id, patch: { y } })}>
                    Move second balloon to y={y}
                  </button>
                ) : null;
              })()}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function PanelProps({ store, project, panelId, actions }: { store: EditorStore; project: Project; panelId: ID; actions: InspectorActions }) {
  const r = resolvePanel(project, panelId);
  const panel = r.panel;
  const scene = r.scene;
  const count = scene.beatIds.length;
  const offStage = Object.values(project.characters).filter((c) => !panel.characters.some((i) => i.characterId === c.id));
  const unplacedProps = Object.values(project.props).filter((pr) => !panel.props[pr.id]);
  return (
    <div>
      <div className="section">
        <div className="section-title">
          Panel {r.index + 1} of {count} · {scene.title}
        </div>
        <Issues store={store} project={project} panelId={panelId} actions={actions} />
        <div className="field">
          <span className="label">Framing</span>
          <div className="seg" role="group" aria-label="Framing">
            {(['wide', 'medium', 'close'] as Framing[]).map((f) => (
              <button key={f} aria-pressed={panel.framing === f} onClick={() => store.dispatch({ type: 'setPanel', panelId, patch: { framing: f } })}>
                {f === 'close' ? 'close-up' : f}
              </button>
            ))}
          </div>
        </div>
        <NumberField label="Height" value={panel.height} min={PANEL_HEIGHT_MIN} max={PANEL_HEIGHT_MAX} step={10} onCommit={(height) => store.dispatch({ type: 'setPanel', panelId, patch: { height } })} />
        <NumberField label="Gap after" value={panel.gap} min={GAP_MIN} max={GAP_MAX} step={4} onCommit={(gap) => store.dispatch({ type: 'setPanel', panelId, patch: { gap } })} />
        <div className="row">
          <button className="btn sm" disabled={r.index === 0} onClick={() => store.dispatch({ type: 'movePanel', panelId, toIndex: r.index - 1 })} aria-label="Move panel earlier">
            ↑ Earlier
          </button>
          <button className="btn sm" disabled={r.index === count - 1} onClick={() => store.dispatch({ type: 'movePanel', panelId, toIndex: r.index + 1 })} aria-label="Move panel later">
            ↓ Later
          </button>
          <button
            className="btn sm"
            onClick={() => {
              const res = store.dispatch({ type: 'duplicatePanel', panelId });
              if (res.ok) store.selectPanel(res.project.beats[res.project.scenes[scene.id].beatIds[r.index + 1]].panelId);
            }}
          >
            Duplicate
          </button>
          <button className="btn sm danger" onClick={() => actions.deletePanel(panelId)}>
            Delete panel…
          </button>
        </div>
      </div>
      <div className="section">
        <div className="section-title">Cast in this panel</div>
        <div className="stack">
          {r.characters.map((c) => (
            <button key={c.instance.id} className="btn sm" style={{ justifyContent: 'flex-start' }} onClick={() => selectInstanceLayer(store, panelId, c.instance.id)}>
              {c.character.name} · {c.variant?.name ?? c.look.expression}
            </button>
          ))}
          {r.props.map((p) => (
            <button key={p.propId} className="btn sm" style={{ justifyContent: 'flex-start' }} onClick={() => selectWhere(store, panelId, (l) => l.kind === 'prop' && l.propId === p.propId)}>
              {p.prop.name}: {p.holder ? `held by ${project.characters[p.holder]?.name}` : 'unheld'}
              {p.placement.visible ? '' : ' (hidden)'}
            </button>
          ))}
          <div className="row">
            {offStage.map((c) => (
              <button key={c.id} className="btn sm ghost" onClick={() => store.dispatch({ type: 'placeCharacter', panelId, characterId: c.id })}>
                + {c.name}
              </button>
            ))}
            {unplacedProps.map((p) => (
              <button key={p.id} className="btn sm ghost" onClick={() => store.dispatch({ type: 'placeProp', panelId, propId: p.id })}>
                + {p.name}
              </button>
            ))}
          </div>
        </div>
      </div>
      <SceneProps store={store} project={project} sceneId={scene.id} actions={actions} />
    </div>
  );
}

export function SceneProps({ store, project, sceneId, actions }: { store: EditorStore; project: Project; sceneId: ID; actions: InspectorActions }) {
  const scene = project.scenes[sceneId];
  const backgrounds = Object.values(project.assets).filter((a) => a.role === 'background');
  const sharedWith = scene.locationId ? Object.values(project.scenes).filter((x) => x.id !== sceneId && x.locationId === scene.locationId).length : 0;
  const [allAtLocation, setAllAtLocation] = useState(false);
  return (
    <div className="section">
      <div className="section-title">Scene: {scene.title}</div>
      <div className="field">
        <label htmlFor="scene-loc">Location</label>
        <select id="scene-loc" value={scene.locationId ?? ''} onChange={(e) => store.dispatch({ type: 'updateScene', sceneId, patch: { locationId: e.target.value || null } })}>
          <option value="">None</option>
          {Object.values(project.locations).map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </div>
      {scene.locationId && (
        <div className="field">
          <label htmlFor="scene-bg">Backdrop</label>
          <select
            id="scene-bg"
            value={project.locations[scene.locationId]?.backgroundAsset ?? ''}
            onChange={(e) => store.dispatch({ type: 'setSceneBackdrop', sceneId, backgroundAsset: e.target.value || null, scope: allAtLocation ? 'location' : 'scene' })}
          >
            <option value="">None</option>
            {backgrounds.map((a) => (
              <option key={a.hash} value={a.hash}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {sharedWith > 0 && (
        <label className="small muted" style={{ display: 'block', marginBottom: 6 }}>
          <input type="checkbox" checked={allAtLocation} onChange={(e) => setAllAtLocation(e.target.checked)} /> Backdrop changes apply to all {sharedWith + 1} scenes at this location
        </label>
      )}
      <button className="btn sm" style={{ alignSelf: 'flex-start', marginBottom: 6 }} onClick={() => actions.browseArt('backdrop', 'scene')}>
        Browse backdrops…
      </button>
      {Object.values(project.props).map((pr) => (
        <div className="field" key={pr.id}>
          <label htmlFor={`init-${pr.id}`} className="truncate" title={pr.name}>
            {pr.name} starts
          </label>
          <select
            id={`init-${pr.id}`}
            value={pr.id in scene.initialProps ? (scene.initialProps[pr.id] ?? '__none') : '__untracked'}
            onChange={(e) => {
              const v = e.target.value;
              store.dispatch({ type: 'setInitialProp', sceneId, propId: pr.id, holder: v === '__untracked' ? 'untracked' : v === '__none' ? null : v });
            }}
          >
            <option value="__untracked">Not tracked in this scene</option>
            <option value="__none">Unheld</option>
            {Object.values(project.characters).map((c) => (
              <option key={c.id} value={c.id}>
                With {c.name}
              </option>
            ))}
          </select>
        </div>
      ))}
      {Object.values(project.characters).map((c) => {
        const opts = lookOptions(project, c.id).outfit;
        const cur = scene.defaultLooks[c.id]?.outfit ?? c.defaultLook.outfit;
        if (opts.length < 2) return null;
        return (
          <div className="field" key={c.id}>
            <label htmlFor={`sc-outfit-${c.id}`} className="truncate" title={c.name}>
              {c.name} outfit
            </label>
            <select id={`sc-outfit-${c.id}`} value={cur} onChange={(e) => actions.previewScene({ sceneId, characterId: c.id, field: 'outfit', value: e.target.value })}>
              {opts.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </div>
        );
      })}
    </div>
  );
}

function selectWhere(store: EditorStore, panelId: ID, pred: (l: Layer) => boolean) {
  const find = (ls: Layer[]): Layer | null => {
    for (const l of ls) {
      if (pred(l)) return l;
      if (l.kind === 'group') {
        const h = find(l.children);
        if (h) return h;
      }
    }
    return null;
  };
  const l = find(store.project.panels[panelId].layers);
  if (l) store.selectLayer(l.id);
}
export const selectInstanceLayer = (store: EditorStore, panelId: ID, instanceId: ID) => selectWhere(store, panelId, (l) => l.kind === 'character' && l.instanceId === instanceId);

function LayerContent({ store, project, panelId, layer, actions }: { store: EditorStore; project: Project; panelId: ID; layer: Layer; actions: InspectorActions }) {
  const r = resolvePanel(project, panelId);
  if (layer.kind === 'character') {
    const ri = r.characters.find((c) => c.instance.id === layer.instanceId);
    if (!ri) return null;
    return <CharacterProps store={store} project={project} panelId={panelId} r={ri} actions={actions} />;
  }
  if (layer.kind === 'lettering') {
    const b = r.bubbles.find((x) => x.bubble.id === layer.bubbleId);
    if (!b) return null;
    const lb = buildRenderPlan(project, panelId, metrics()).bubbles.find((x) => x.bubbleId === b.bubble.id);
    const line = b.line;
    const setB = (patch: Parameters<typeof store.dispatch>[0] extends never ? never : Record<string, unknown>) => store.dispatch({ type: 'setBubble', panelId, bubbleId: b.bubble.id, patch: patch as never });
    const kinds: BubbleKind[] = line.kind === 'dialogue' ? ['speech', 'thought', 'whisper', 'shout'] : [b.bubble.kind];
    const styles = Object.values(project.styles);
    return (
      <div className="section">
        <div className="section-title">
          {KIND_LABEL[b.bubble.kind]}
          {line.kind === 'dialogue' ? ` · ${project.characters[line.speakerId]?.name}` : ''}
        </div>
        <label className="muted small" htmlFor="balloon-text">
          Text (edits the script line)
        </label>
        <textarea
          id="balloon-text"
          rows={4}
          value={line.text}
          onChange={(e) => store.dispatch({ type: 'editLineText', lineId: line.id, text: e.target.value }, { groupKey: `line:${line.id}` })}
          onBlur={() => store.endTypingGroup()}
        />
        {line.kind === 'dialogue' && (
          <div className="field" style={{ marginTop: 8 }}>
            <label htmlFor="balloon-speaker">Speaker</label>
            <select id="balloon-speaker" value={line.speakerId} onChange={(e) => store.dispatch({ type: 'setLineSpeaker', lineId: line.id, speakerId: e.target.value })}>
              {Object.values(project.characters).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        )}
        {kinds.length > 1 && (
          <div className="field">
            <span className="label">Balloon</span>
            <div className="seg" role="group" aria-label="Balloon type">
              {kinds.map((k) => (
                <button key={k} aria-pressed={b.bubble.kind === k} onClick={() => setB({ kind: k })}>
                  {KIND_LABEL[k]}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="field">
          <label htmlFor="balloon-style">Style</label>
          <select id="balloon-style" value={b.style.id} onChange={(e) => setB({ styleId: e.target.value })}>
            {styles.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <NumberField label="X" value={b.bubble.x} min={-100} max={900} onCommit={(x) => setB({ x })} />
        <NumberField label="Y" value={b.bubble.y} min={-100} max={1300} onCommit={(y) => setB({ y })} />
        <NumberField label="Width" value={b.bubble.width} min={60} max={800} step={10} onCommit={(width) => setB({ width })} />
        <NumberField label="Rotation" value={b.bubble.rotation} min={-180} max={180} suffix="°" onCommit={(rotation) => setB({ rotation })} />
        <div className="row">
          {b.bubble.tail && (
            <button className="btn sm" onClick={() => setB({ tail: null })}>
              Aim tail at speaker
            </button>
          )}
          {line.kind !== 'direction' && (
            <button className="btn sm" onClick={() => actions.split(line.id)}>
              Split line…
            </button>
          )}
          <StyleEditor store={store} project={project} styleId={b.style.id} />
        </div>
        {lb && (
          <p className="faint small">
            {lb.fontSize}px “{b.style.font}”, {lb.lines.length} line{lb.lines.length === 1 ? '' : 's'}. Drag with the balloon tool (K) to aim the tail.
          </p>
        )}
        {lb?.overflow && <div className="notice error">{lb.overflowReason} Export is blocked until this fits.</div>}
      </div>
    );
  }
  if (layer.kind === 'prop') {
    const rp = r.props.find((p) => p.propId === layer.propId);
    if (!rp) return null;
    const pl = rp.placement;
    const expected = expectedPropHolder(project, r.scene.id, rp.propId, r.index);
    const name = (id: ID | null) => (id ? project.characters[id]?.name ?? '?' : 'nobody');
    const holderValue = pl.holderOverride === undefined ? 'inherit' : (pl.holderOverride ?? 'none');
    return (
      <div className="section">
        <div className="section-title">{rp.prop.name}</div>
        <div className="field">
          <label htmlFor="prop-visible">Visible</label>
          <input id="prop-visible" type="checkbox" checked={pl.visible} onChange={(e) => store.dispatch({ type: 'setProp', panelId, propId: rp.propId, patch: { visible: e.target.checked } })} />
        </div>
        <div className="field">
          <label htmlFor="prop-holder">Held by</label>
          <select
            id="prop-holder"
            value={holderValue}
            onChange={(e) => {
              const v = e.target.value;
              store.dispatch({ type: 'setProp', panelId, propId: rp.propId, holder: v === 'inherit' ? 'inherit' : v === 'none' ? null : v });
            }}
          >
            <option value="inherit">Follow the story ({name(expected)})</option>
            {Object.values(project.characters).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} (this panel)
              </option>
            ))}
            <option value="none">Nobody (this panel)</option>
          </select>
        </div>
        {rp.holder && !rp.drawn && pl.visible && <p className="muted small">{name(rp.holder)} is off-screen here, so {rp.prop.name.toLowerCase()} is not drawn. That is not a contradiction.</p>}
        {rp.holder === null && (
          <>
            <NumberField label="X (scene)" value={pl.x} min={POSITION_MIN} max={POSITION_MAX} onCommit={(x) => store.dispatch({ type: 'setProp', panelId, propId: rp.propId, patch: { x } })} />
            <NumberField label="Y (scene)" value={pl.y} min={POSITION_MIN} max={POSITION_MAX} onCommit={(y) => store.dispatch({ type: 'setProp', panelId, propId: rp.propId, patch: { y } })} />
          </>
        )}
        <NumberField label="Scale" value={pl.scale} min={SCALE_MIN} max={SCALE_MAX} step={0.05} onCommit={(scale) => store.dispatch({ type: 'setProp', panelId, propId: rp.propId, patch: { scale } })} />
        <button className="btn sm danger" onClick={() => store.dispatch({ type: 'removePropFromPanel', panelId, propId: rp.propId })}>
          Remove from panel
        </button>
        <Issues store={store} project={project} panelId={panelId} actions={actions} />
      </div>
    );
  }
  if (layer.kind === 'image') {
    const up = (patch: LayerPatch) => store.dispatch({ type: 'updateLayer', panelId, layerId: layer.id, patch });
    return (
      <div className="section">
        <div className="section-title">Image · {project.assets[layer.asset]?.name}</div>
        <button className="btn sm" disabled={layer.locked} onClick={() => actions.reviseArtwork(panelId, layer.id, layer.asset)}>Revise artwork…</button>
        <NumberField label="X" value={layer.x} min={POSITION_MIN} max={POSITION_MAX} onCommit={(x) => up({ x })} />
        <NumberField label="Y" value={layer.y} min={POSITION_MIN} max={POSITION_MAX} onCommit={(y) => up({ y })} />
        <NumberField label="Scale" value={layer.scale} min={0.01} max={20} step={0.05} onCommit={(scale) => up({ scale })} />
        {project.assets[layer.asset] && <ImageCrop store={store} asset={project.assets[layer.asset]} crop={layer.crop} onChange={(crop) => up({ crop })} />}
        <NumberField label="Rotation" value={layer.rotation} min={-360} max={360} suffix="°" onCommit={(rotation) => up({ rotation })} />
        <div className="field">
          <label htmlFor="img-flip">Flip</label>
          <input id="img-flip" type="checkbox" checked={layer.flipX} onChange={(e) => up({ flipX: e.target.checked })} />
        </div>
        <p className="faint small">{layer.space === 'scene' ? 'Moves with the panel camera (framing).' : 'Fixed to the panel.'}</p>
      </div>
    );
  }
  if (layer.kind === 'shape') {
    const s = layer.shape;
    const up = (patch: Partial<typeof s>) => store.dispatch({ type: 'updateLayer', panelId, layerId: layer.id, patch: { shape: { ...s, ...patch } } });
    return (
      <div className="section">
        <div className="section-title">Shape · {s.type}</div>
        <div className="field">
          <label>Fill</label>
          <div className="row">
            <input type="checkbox" aria-label="Fill enabled" checked={!!s.fill} onChange={(e) => up({ fill: e.target.checked ? '#ffffff' : null })} />
            {s.fill && <input type="color" aria-label="Fill colour" value={s.fill.slice(0, 7)} onChange={(e) => up({ fill: e.target.value })} />}
          </div>
        </div>
        <div className="field">
          <label>Stroke</label>
          <div className="row">
            <input type="checkbox" aria-label="Stroke enabled" checked={!!s.stroke} onChange={(e) => up({ stroke: e.target.checked ? '#1d1a24' : null })} />
            {s.stroke && <input type="color" aria-label="Stroke colour" value={s.stroke.slice(0, 7)} onChange={(e) => up({ stroke: e.target.value })} />}
          </div>
        </div>
        <NumberField label="Stroke width" value={s.strokeWidth} min={0} max={200} onCommit={(strokeWidth) => up({ strokeWidth })} />
        {s.type === 'rect' && <NumberField label="Corner radius" value={s.radius} min={0} max={400} onCommit={(radius) => up({ radius })} />}
      </div>
    );
  }
  if (layer.kind === 'adjustment') return <AdjustmentProps store={store} panelId={panelId} layer={layer} />;
  if (layer.kind === 'paint') {
    const inst = layer.detachedFrom ? r.panel.characters.find((c) => c.id === layer.detachedFrom) : null;
    return (
      <div className="section">
        <div className="section-title">Paint layer</div>
        <p className="faint small">{Object.keys(layer.tiles).length} painted tiles. Paint with B, erase with E, fill with G.</p>
        {inst && (
          <div className="notice info">
            Independent copy of {project.characters[inst.characterId]?.name}. Library updates no longer affect it.{' '}
            <button className="link" onClick={() => store.dispatch({ type: 'reattachInstance', panelId, instanceId: inst.id })}>
              Relink to library art
            </button>
          </div>
        )}
        <button className="btn sm" onClick={() => actions.createCharacter('layers')}>
          <Sparkles size={13} /> Create character from selected layers…
        </button>
      </div>
    );
  }
  if (layer.kind === 'background') {
    const hash = layer.asset ?? r.location?.backgroundAsset;
    const asset = hash ? project.assets[hash] : null;
    const up = (patch: LayerPatch) => store.dispatch({ type: 'updateLayer', panelId, layerId: layer.id, patch });
    return (
      <div className="section">
        <div className="section-title">Panel background</div>
        {hash && <button className="btn sm" disabled={layer.locked} onClick={() => actions.reviseArtwork(panelId, layer.id, hash)}>Revise artwork…</button>}
        <div className="field">
          <label htmlFor="panel-backdrop">Artwork</label>
          <select id="panel-backdrop" value={layer.asset ?? ''} onChange={(e) => store.dispatch({ type: 'setPanelBackdrop', panelId, asset: e.target.value || null })}>
            <option value="">Use scene backdrop</option>
            {Object.values(project.assets).filter((a) => a.role === 'background' || a.hash === layer.asset).map((a) => <option key={a.hash} value={a.hash}>{a.name}</option>)}
          </select>
        </div>
        {asset && <>
          <Slider label="Zoom" min={0.05} max={Math.max(4, layer.scale ?? 1)} step={0.01} value={layer.scale ?? 1}
            format={(scale) => Math.round(scale * 100) + '%'}
            onChange={(scale) => store.dispatch({ type: 'updateLayer', panelId, layerId: layer.id, patch: { scale } }, { groupKey: 'backdrop-zoom-' + layer.id })}
            onCommit={() => store.endTypingGroup()} />
          <NumberField label="Scale" value={layer.scale ?? 1} min={0.01} max={20} step={0.05} onCommit={(scale) => up({ scale })} />
          <NumberField label="Offset X" value={layer.x ?? 0} min={-8000} max={8000} onCommit={(x) => up({ x })} />
          <NumberField label="Offset Y" value={layer.y ?? 0} min={-8000} max={8000} onCommit={(y) => up({ y })} />
          <ImageCrop store={store} asset={asset} crop={layer.crop} onChange={(crop) => up({ crop })} />
        </>}
        <p className="muted small">Edits here apply to this panel.</p>
        <button className="btn sm" onClick={() => actions.browseArt('backdrop', 'panel')}>Choose panel background…</button>
      </div>
    );
  }
  if (layer.kind === 'group')
    return (
      <div className="section">
        <div className="section-title">Group</div>
        <p className="faint small">{layer.children.length} layers. Groups composite their children before blending.</p>
        <button className="btn sm" onClick={() => actions.createCharacter('layers')}>
          <Sparkles size={13} /> Create character from this group…
        </button>
      </div>
    );
  return null;
}

function StyleEditor({ store, project, styleId }: { store: EditorStore; project: Project; styleId: ID }) {
  const [open, setOpen] = useState(false);
  const s = project.styles[styleId] ?? BUILTIN_STYLES.style_speech;
  if (!open)
    return (
      <button className="btn sm" onClick={() => setOpen(true)}>
        Edit style…
      </button>
    );
  const up = (patch: Partial<typeof s>) => store.dispatch({ type: 'upsertStyle', style: { ...s, ...patch } });
  return (
    <div className="card" style={{ width: '100%' }}>
      <h3>Style: {s.name}</h3>
      <div className="field">
        <label htmlFor="st-font">Font</label>
        <select id="st-font" value={s.font} onChange={(e) => up({ font: e.target.value })}>
          {['Comic Neue', 'Bangers', 'Patrick Hand'].map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
      </div>
      <NumberField label="Size" value={s.size} min={8} max={200} onCommit={(size) => up({ size })} />
      <div className="field">
        <span className="label">Weight</span>
        <div className="seg">
          {[400, 700].map((w) => (
            <button key={w} aria-pressed={s.weight === w} onClick={() => up({ weight: w })}>
              {w === 700 ? 'Bold' : 'Regular'}
            </button>
          ))}
        </div>
      </div>
      <div className="row">
        <label className="row small">
          <input type="checkbox" checked={s.italic} onChange={(e) => up({ italic: e.target.checked })} /> Italic
        </label>
        <label className="row small">
          <input type="checkbox" checked={s.uppercase} onChange={(e) => up({ uppercase: e.target.checked })} /> All caps
        </label>
      </div>
      <div className="row" style={{ marginTop: 6 }}>
        <label className="row small">
          Text <input type="color" value={s.color.slice(0, 7)} onChange={(e) => up({ color: e.target.value })} />
        </label>
        <label className="row small">
          Fill <input type="color" value={s.fill.slice(0, 7)} onChange={(e) => up({ fill: e.target.value })} />
        </label>
        <label className="row small">
          Outline <input type="color" value={s.outline.slice(0, 7)} onChange={(e) => up({ outline: e.target.value })} />
        </label>
      </div>
      <p className="faint small">Changes apply to every balloon using this style.</p>
      <button className="btn sm" onClick={() => setOpen(false)}>
        Done
      </button>
    </div>
  );
}

function CharacterProps({ store, project, panelId, r, actions }: { store: EditorStore; project: Project; panelId: ID; r: ResolvedInstance; actions: InspectorActions }) {
  const inst = r.instance;
  const c = r.character;
  const [pendingOutfit, setPendingOutfit] = useState<string | null>(null);
  const sceneId = resolvePanel(project, panelId).scene.id;
  const options = lookOptions(project, c.id);
  const setI = (patch: Record<string, unknown>) => store.dispatch({ type: 'setInstance', panelId, instanceId: inst.id, patch: patch as never });
  const setLook = (field: LookField, value: string | undefined) => store.dispatch({ type: 'setLookOverride', panelId, instanceId: inst.id, field, value });
  const allVariants = lineages(project, c.id).map((l) => l.head);
  const panelOnly = Object.values(project.variants).filter((v) => v.characterId === c.id && v.panelOnly === panelId);
  if (inst.detachedLayerId)
    return (
      <div className="section">
        <div className="section-title">{c.name} · independent copy</div>
        <p className="muted small">This placement is now a paint layer you can edit freely. Library changes and scene-wide updates skip it.</p>
        <div className="row">
          <button className="btn sm" onClick={() => store.selectLayer(inst.detachedLayerId!)}>
            Select the copy
          </button>
          <button className="btn sm" onClick={() => store.dispatch({ type: 'reattachInstance', panelId, instanceId: inst.id })}>
            Relink to library
          </button>
        </div>
      </div>
    );
  return (
    <div className="section">
      <div className="section-title">
        {c.name}
        {r.variant && <span className="chip accent">{r.variant.name} · v{r.variant.version}</span>}
      </div>
      <Issues store={store} project={project} panelId={panelId} actions={actions} />
      {r.artwork.kind === 'unavailable' && !inst.artOverride && <div className="notice error">{r.artwork.reason}</div>}
      {inst.artOverride ? (
        <div className="notice info">
          Using panel-specific art “{r.variant?.name}”. Look controls are paused.{' '}
          <button className="link" onClick={() => store.dispatch({ type: 'setArtOverride', panelId, instanceId: inst.id, variantId: null })}>
            Follow the library
          </button>
        </div>
      ) : (
        LOOK_FIELDS.map((f) => {
          const opts = options[f];
          if (opts.length <= 1 && f === 'view') return null;
          const source = r.sources[f];
          return (
            <div key={f}>
              <div className="field">
                <label htmlFor={`look-${f}`} style={{ textTransform: 'capitalize' }}>
                  {f}
                </label>
                <div className="row nowrap">
                  <select id={`look-${f}`} value={f === 'outfit' && pendingOutfit ? pendingOutfit : r.look[f]} onChange={(e) => (f === 'outfit' ? setPendingOutfit(e.target.value) : setLook(f, e.target.value))} style={{ flex: 1 }}>
                    {[...new Set([...opts, r.look[f]])].map((o) => {
                      const ok = !!lineages(project, c.id).some((l) => !l.head.panelOnly && LOOK_FIELDS.every((ff) => (ff === f ? o : r.look[ff]) === l.head.look[ff]));
                      return (
                        <option key={o} value={o} disabled={!ok && o !== r.look[f]}>
                          {o}
                          {ok ? '' : ' (no art)'}
                        </option>
                      );
                    })}
                  </select>
                  <span className={`chip ${source === 'override' ? 'accent' : source === 'continuity' ? 'ok' : ''}`} title={`From: ${SOURCE_LABEL[source]}`}>
                    {SOURCE_LABEL[source]}
                  </span>
                </div>
              </div>
              {f === 'outfit' && pendingOutfit && (
                <div className="notice info" role="group" aria-label="Choose where the outfit change applies">
                  Change {c.name}'s outfit to “{pendingOutfit}” in:
                  <div className="row" style={{ marginTop: 6 }}>
                    <button
                      className="btn sm primary"
                      onClick={() => {
                        setLook('outfit', pendingOutfit);
                        setPendingOutfit(null);
                      }}
                    >
                      This panel
                    </button>
                    <button
                      className="btn sm"
                      onClick={() => {
                        actions.previewScene({ sceneId, characterId: c.id, field: 'outfit', value: pendingOutfit });
                        setPendingOutfit(null);
                      }}
                    >
                      Scene default…
                    </button>
                    <button className="btn sm ghost" onClick={() => setPendingOutfit(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              {source === 'override' && (
                <div style={{ marginLeft: 90, marginTop: -2, marginBottom: 6 }}>
                  <button className="link" onClick={() => setLook(f, undefined)}>
                    Use scene value
                  </button>
                </div>
              )}
            </div>
          );
        })
      )}
      <div className="field">
        <label htmlFor="art-pick">Art</label>
        <select
          id="art-pick"
          value={inst.artOverride ?? ''}
          onChange={(e) => store.dispatch({ type: 'setArtOverride', panelId, instanceId: inst.id, variantId: e.target.value || null })}
        >
          <option value="">Follow look ({r.variant?.name ?? 'none'})</option>
          {panelOnly.length > 0 && (
            <optgroup label="This panel only">
              {panelOnly.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Library">
            {allVariants.filter((v) => !v.panelOnly).map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </optgroup>
        </select>
      </div>
      <div className="field">
        <span className="label">Flip left/right</span>
        <div className="seg" role="group" aria-label="Facing">
          {(['left', 'right'] as const).map((f) => (
            <button key={f} aria-pressed={inst.facing === f} onClick={() => setI({ facing: f })}>
              {f}
            </button>
          ))}
        </div>
      </div>
      <NumberField label="X (scene)" value={inst.x} min={POSITION_MIN} max={POSITION_MAX} onCommit={(x) => setI({ x })} />
      <NumberField label="Y (feet)" value={inst.y} min={POSITION_MIN} max={POSITION_MAX} onCommit={(y) => setI({ y })} />
      <NumberField label="Scale" value={inst.scale} min={SCALE_MIN} max={SCALE_MAX} step={0.05} onCommit={(scale) => setI({ scale })} />
      <CharacterCrop key={inst.id} store={store} project={project} panelId={panelId} instance={inst} name={c.name} onChange={(crop) => setI({ crop })} />
      <div className="stack" style={{ marginTop: 8 }}>
        <button className="btn sm" onClick={() => actions.newVariation(c.id, { panelId, instanceId: inst.id })}>
          <Wand2 size={13} /> New variation of {c.name}…
        </button>
        <button className="btn sm" onClick={() => actions.detach(panelId, inst.id)} title="Convert this placement to a panel-only paint layer">
          <Link2Off size={13} /> Edit as independent copy
        </button>
        <button className="btn sm danger" onClick={() => store.dispatch({ type: 'removeCharacterFromPanel', panelId, instanceId: inst.id })}>
          Remove {c.name} from panel
        </button>
      </div>
      <p className="faint small">Arrow keys nudge (Shift: ×10). Positions are in the 800-wide staging space, so framing never moves them.</p>
    </div>
  );
}

function AdjustmentProps({ store, panelId, layer }: { store: EditorStore; panelId: ID; layer: Extract<Layer, { kind: 'adjustment' }> }) {
  // Always read the document: undo/redo must move the sliders with it.
  const cur = layer.adjust;
  const commit = (next: typeof cur) => store.dispatch({ type: 'updateLayer', panelId, layerId: layer.id, patch: { adjust: next } }, { groupKey: `adj:${layer.id}` });
  const set = (patch: Record<string, number>) => commit({ ...cur, ...patch } as typeof cur);
  return (
    <div className="section">
      <div className="section-title">Adjustment</div>
      {cur.type === 'brightnessContrast' && (
        <>
          <Slider label="Brightness" min={-100} max={100} value={cur.brightness} onChange={(v) => set({ brightness: v })} />
          <Slider label="Contrast" min={-100} max={100} value={cur.contrast} onChange={(v) => set({ contrast: v })} />
        </>
      )}
      {cur.type === 'levels' && (
        <>
          <Slider label="In black" min={0} max={254} value={cur.inBlack} onChange={(v) => set({ inBlack: Math.min(v, cur.inWhite - 1) })} />
          <Slider label="In white" min={1} max={255} value={cur.inWhite} onChange={(v) => set({ inWhite: Math.max(v, cur.inBlack + 1) })} />
          <Slider label="Gamma" min={0.1} max={4} step={0.05} value={cur.gamma} onChange={(v) => set({ gamma: v })} format={(v) => v.toFixed(2)} />
          <Slider label="Out black" min={0} max={255} value={cur.outBlack} onChange={(v) => set({ outBlack: v })} />
          <Slider label="Out white" min={0} max={255} value={cur.outWhite} onChange={(v) => set({ outWhite: v })} />
        </>
      )}
      {cur.type === 'hueSaturation' && (
        <>
          <Slider label="Hue" min={-180} max={180} value={cur.hue} onChange={(v) => set({ hue: v })} />
          <Slider label="Saturation" min={-100} max={100} value={cur.saturation} onChange={(v) => set({ saturation: v })} />
          <Slider label="Lightness" min={-100} max={100} value={cur.lightness} onChange={(v) => set({ lightness: v })} />
        </>
      )}
      {cur.type === 'curves' && (
        <>
          {cur.points.map((pt, i) => (
            <Slider
              key={i}
              label={`In ${pt[0]}`}
              min={0}
              max={255}
              value={pt[1]}
              onChange={(v) => {
                const points = cur.points.map((q, k) => (k === i ? ([q[0], v] as [number, number]) : q));
                commit({ ...cur, points });
              }}
            />
          ))}
          <p className="faint small">Each slider sets the output for one input level.</p>
        </>
      )}
      <p className="faint small">Adjusts everything below it in the same group. Clip it (below) to affect one layer only.</p>
    </div>
  );
}

function LayerCommon({ store, panelId, layer }: { store: EditorStore; panelId: ID; layer: Layer }) {
  const up = (patch: Record<string, unknown>) => store.dispatch({ type: 'updateLayer', panelId, layerId: layer.id, patch: patch as never }, { groupKey: `ly:${layer.id}:${Object.keys(patch)[0]}` });
  const fx = layer.effects;
  const setFx = (patch: Partial<Effects>) => up({ effects: { ...fx, ...patch } });
  const maskEdit = useEditor(store, (s) => s.maskEdit);
  return (
    <div className="section">
      <div className="section-title">Layer</div>
      <div className="field">
        <label htmlFor="ly-name">Name</label>
        <input id="ly-name" type="text" defaultValue={layer.name} key={layer.id + layer.name} onBlur={(e) => e.target.value !== layer.name && up({ name: e.target.value })} />
      </div>
      <Slider label="Opacity" min={0} max={100} value={Math.round(layer.opacity * 100)} format={(v) => `${v}%`} onChange={(v) => up({ opacity: v / 100 })} />
      <div className="field" style={{ marginTop: 6 }}>
        <label htmlFor="ly-blend">Blend</label>
        <select id="ly-blend" value={layer.blend} onChange={(e) => up({ blend: e.target.value })}>
          {BLEND_MODES.map((b) => (
            <option key={b}>{b}</option>
          ))}
        </select>
      </div>
      <div className="row" style={{ marginBottom: 6 }}>
        <label className="row small">
          <input type="checkbox" checked={layer.clip} onChange={(e) => up({ clip: e.target.checked })} /> Clip to layer below
        </label>
        <label className="row small">
          <input type="checkbox" checked={layer.locked} onChange={(e) => up({ locked: e.target.checked })} /> Lock
        </label>
        {layer.kind === 'paint' && (
          <label className="row small">
            <input type="checkbox" checked={layer.alphaLock} onChange={(e) => up({ alphaLock: e.target.checked })} /> Lock transparency
          </label>
        )}
      </div>
      <div className="row" style={{ marginBottom: 8 }}>
        {layer.mask ? (
          <>
            <label className="row small">
              <input type="checkbox" checked={layer.mask.enabled} onChange={(e) => up({ mask: { ...layer.mask!, enabled: e.target.checked } })} /> Mask on
            </label>
            <button className="btn sm" aria-pressed={maskEdit} onClick={() => store.set({ maskEdit: !maskEdit })}>
              {maskEdit ? 'Painting mask' : 'Paint mask'}
            </button>
            <button className="btn sm ghost danger" onClick={() => up({ mask: null })}>
              Remove mask
            </button>
          </>
        ) : (
          <button className="btn sm" onClick={() => up({ mask: { tiles: {}, fill: 255, enabled: true } })}>
            Add mask
          </button>
        )}
      </div>
      <details>
        <summary className="small muted">Effects</summary>
        <div className="stack" style={{ marginTop: 6 }}>
          <label className="row small">
            <input type="checkbox" checked={!!fx.stroke?.enabled} onChange={(e) => setFx({ stroke: { size: fx.stroke?.size ?? 3, color: fx.stroke?.color ?? '#ffffff', enabled: e.target.checked } })} /> Stroke
            {fx.stroke?.enabled && (
              <>
                <input type="color" aria-label="Stroke colour" value={fx.stroke.color.slice(0, 7)} onChange={(e) => setFx({ stroke: { ...fx.stroke!, color: e.target.value } })} />
                <NumberField compact label="Stroke size" value={fx.stroke.size} min={0} max={64} onCommit={(size) => setFx({ stroke: { ...fx.stroke!, size } })} />
              </>
            )}
          </label>
          <label className="row small">
            <input
              type="checkbox"
              checked={!!fx.shadow?.enabled}
              onChange={(e) => setFx({ shadow: { dx: fx.shadow?.dx ?? 4, dy: fx.shadow?.dy ?? 6, blur: fx.shadow?.blur ?? 6, color: fx.shadow?.color ?? '#000000', opacity: fx.shadow?.opacity ?? 0.5, enabled: e.target.checked } })}
            />{' '}
            Drop shadow
            {fx.shadow?.enabled && <input type="color" aria-label="Shadow colour" value={fx.shadow.color.slice(0, 7)} onChange={(e) => setFx({ shadow: { ...fx.shadow!, color: e.target.value } })} />}
          </label>
          {fx.shadow?.enabled && (
            <>
              <Slider label="Offset X" min={-60} max={60} value={fx.shadow.dx} onChange={(v) => setFx({ shadow: { ...fx.shadow!, dx: v } })} />
              <Slider label="Offset Y" min={-60} max={60} value={fx.shadow.dy} onChange={(v) => setFx({ shadow: { ...fx.shadow!, dy: v } })} />
              <Slider label="Blur" min={0} max={60} value={fx.shadow.blur} onChange={(v) => setFx({ shadow: { ...fx.shadow!, blur: v } })} />
              <Slider label="Opacity" min={0} max={100} value={Math.round(fx.shadow.opacity * 100)} onChange={(v) => setFx({ shadow: { ...fx.shadow!, opacity: v / 100 } })} />
            </>
          )}
          <label className="row small">
            <input type="checkbox" checked={!!fx.blur?.enabled} onChange={(e) => setFx({ blur: { radius: fx.blur?.radius ?? 3, enabled: e.target.checked } })} /> Blur
          </label>
          {fx.blur?.enabled && <Slider label="Radius" min={0} max={60} value={fx.blur.radius} onChange={(v) => setFx({ blur: { ...fx.blur!, radius: v } })} />}
        </div>
      </details>
    </div>
  );
}
