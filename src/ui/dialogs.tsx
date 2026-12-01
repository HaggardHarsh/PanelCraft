import { useEffect, useMemo, useState } from 'react';
import { useEditor, type EditorStore } from '../app/store';
import { newId, previewContinuityEvent, previewDeletePanel, previewSceneChange, type Command } from '../domain/commands';
import { artInsertIndex, findLayer, panelImageLayer } from '../domain/layers';
import { type AssetMeta, type ID, type LookField, type Project } from '../domain/types';
import { evaluateContinuity, locatePanel, type ContinuityIssue } from '../domain/resolve';
import { validateUpload, type ValidatedImage } from '../persistence/images';
import { autoMapSpeakers, parseScript, previewToBeats, SAMPLE_SCRIPT, unresolvedCount, type ImportPreview, type PreviewLine } from '../script/parse';
import type { RenderService } from '../render/service';
import { Modal, PanelThumb } from './common';

const num = (p: Project, id: ID) => (locatePanel(p, id)?.index ?? -1) + 1;
/** Speaker mapping value meaning “create a stand-in character with this name”. */
const NEW_CAST = 'new:';

// ---------- Paste / import script ----------

export function ImportDialog({ store, renderer, onClose }: { store: EditorStore; renderer: RenderService; onClose: () => void }) {
  const project = useEditor(store, (s) => s.project);
  const sceneId = useEditor(store, (s) => s.sceneId);
  const scene = project.scenes[sceneId];
  const [text, setText] = useState(scene.beatIds.length ? '' : SAMPLE_SCRIPT);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [map, setMap] = useState<Record<string, ID>>({});
  const [error, setError] = useState<string | null>(null);
  const chars = Object.values(project.characters);
  void renderer;

  const makePreview = () => {
    const pv = parseScript(text);
    if (!pv.beats.length) return setError('No script content was found.');
    setError(null);
    setPreview(pv);
    // Unknown speakers default to a new stand-in character, so a pasted chat becomes a comic in one step.
    const auto = autoMapSpeakers(pv, project);
    for (const sp of pv.speakers) auto[sp] ??= NEW_CAST + sp;
    setMap(auto);
  };
  const classify = (bi: number, li: number, value: string) => {
    if (!preview) return;
    const next: ImportPreview = structuredClone(preview);
    const line = next.beats[bi].lines[li];
    if (value === 'remove') next.beats[bi].lines.splice(li, 1);
    else if (value === 'direction' || value === 'caption' || value === 'sfx') next.beats[bi].lines[li] = { kind: value, text: line.text };
    else {
      const name = project.characters[value].name;
      next.beats[bi].lines[li] = { kind: 'dialogue', speaker: name, text: line.text };
      if (!next.speakers.includes(name)) next.speakers.push(name);
      setMap((m) => ({ ...m, [name]: value }));
    }
    next.beats = next.beats.filter((b) => b.lines.length);
    setPreview(next);
  };
  const unresolved = preview ? unresolvedCount(preview, map) : 0;
  const [busy, setBusy] = useState(false);
  const approve = async () => {
    if (!preview) return;
    const at = scene.beatIds.length;
    const resolved = { ...map };
    const cast: Command[] = [];
    const created: string[] = [];
    setBusy(true);
    try {
      const { buildCharacter } = await import('../assets/library');
      const { standInDesign } = await import('../assets/art/cast');
      let n = Object.keys(project.characters).length;
      for (const [speaker, v] of Object.entries(map)) {
        if (!v.startsWith(NEW_CAST) || !preview.speakers.includes(speaker)) continue;
        const built = await buildCharacter(standInDesign(n++), { name: speaker, notes: 'Stand-in figure created from a pasted script. Replace the art from the Cast panel.', traits: [], outfit: 'stand-in' });
        built.blobs.forEach((b, h) => store.assets.add(h, b));
        cast.push(...built.commands);
        resolved[speaker] = built.characterId;
        created.push(speaker);
      }
    } catch (e) {
      setBusy(false);
      return setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
    const importCmd: Command = { type: 'importBeats', sceneId, beats: previewToBeats(preview, resolved), atIndex: at };
    const r = store.dispatch(cast.length ? { type: 'batch', label: `Stage ${preview.beats.length} panels with ${created.length} new character${created.length === 1 ? '' : 's'}`, commands: [...cast, importCmd] } : importCmd);
    if (!r.ok) return setError(r.error);
    const first = r.project.scenes[sceneId].beatIds[at];
    if (first) store.selectPanel(r.project.beats[first].panelId);
    onClose();
  };
  const lineView = (l: PreviewLine, bi: number, li: number) => {
    if (l.kind === 'dialogue')
      return (
        <div className={`preview-line${map[l.speaker] ? '' : ' bad'}`} key={li}>
          <strong className="truncate" title={l.speaker}>
            {l.speaker}
          </strong>
          <span>{l.text}</span>
        </div>
      );
    if (l.kind === 'unclassified')
      return (
        <div className="preview-line bad" key={li}>
          <select aria-label={`Classify “${l.text}”`} defaultValue="" onChange={(e) => classify(bi, li, e.target.value)}>
            <option value="" disabled>
              Classify…
            </option>
            <option value="direction">Stage direction</option>
            <option value="caption">Caption</option>
            <option value="sfx">Sound effect</option>
            {chars.map((c) => (
              <option key={c.id} value={c.id}>
                Dialogue by {c.name}
              </option>
            ))}
            <option value="remove">Remove line</option>
          </select>
          <span>{l.text}</span>
        </div>
      );
    return (
      <div className="preview-line" key={li}>
        <span className="chip">{l.kind === 'direction' ? 'note' : l.kind}</span>
        {l.kind === 'direction' ? <em>[{l.text}]</em> : <span>{l.text}</span>}
      </div>
    );
  };
  return (
    <Modal
      title={preview ? 'Review proposed panels' : `Paste a script into “${scene.title}”`}
      onClose={onClose}
      size="wide"
      footer={
        preview ? (
          <>
            <button className="btn" onClick={() => setPreview(null)}>
              Back to text
            </button>
            <span className="spacer" />
            {unresolved > 0 && <span className="chip warn">{unresolved} line(s) need attention</span>}
            <button className="btn" onClick={onClose}>
              Cancel
            </button>
            <button className="btn primary" disabled={busy || unresolved > 0 || !preview.beats.length} onClick={() => void approve()}>
              Stage {preview.beats.length} panel{preview.beats.length === 1 ? '' : 's'}
            </button>
          </>
        ) : (
          <>
            <button className="btn" onClick={onClose}>
              Cancel
            </button>
            <button className="btn primary" onClick={makePreview}>
              Preview panels
            </button>
          </>
        )
      }
    >
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {!preview ? (
        <>
          <p className="muted small">
            Blank lines separate beats. <code>Name: text</code> is dialogue, <code>CAPTION: text</code> and <code>SFX: text</code> are lettered, <code>[text]</code> is a stage direction kept as an author note. More than two lines of dialogue in a beat are proposed as extra panels. Speakers are matched to your saved cast by name.
          </p>
          <textarea aria-label="Script text" rows={16} value={text} onChange={(e) => setText(e.target.value)} style={{ fontFamily: 'ui-monospace, monospace' }} />
        </>
      ) : (
        <>
          {preview.speakers.length > 0 && (
            <div className="card stack">
              <strong>Cast</strong>
              {preview.speakers.map((s) => (
                <div className="row" key={s}>
                  <span style={{ width: 140 }} className="truncate" title={s}>
                    {s}
                  </span>
                  <select aria-label={`Character for speaker ${s}`} value={map[s] ?? ''} onChange={(e) => setMap({ ...map, [s]: e.target.value })}>
                    <option value="" disabled>
                      Choose a character…
                    </option>
                    <option value={NEW_CAST + s}>Create “{s}” with a stand-in figure</option>
                    {chars.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  {map[s]?.startsWith(NEW_CAST) && <span className="chip">new character</span>}
                </div>
              ))}
              <p className="faint small">Speakers not in your cast get a neutral stand-in figure with expressions and poses. Replace its art later from the Cast panel, or map the speaker to a saved character instead.</p>
            </div>
          )}
          {preview.beats.map((b, bi) => (
            <div className="preview-beat" key={bi}>
              <div className="faint small" style={{ marginBottom: 4 }}>
                Panel {scene.beatIds.length + bi + 1}
                {b.lines.every((l) => l.kind !== 'dialogue') ? ' (silent)' : ''}
              </div>
              {b.lines.map((l, li) => lineView(l, bi, li))}
            </div>
          ))}
        </>
      )}
    </Modal>
  );
}

// ---------- Scene-wide change ----------

export function ScenePreviewDialog({ store, renderer, change, onClose }: { store: EditorStore; renderer: RenderService; change: { sceneId: ID; characterId: ID; field: LookField; value: string }; onClose: () => void }) {
  const project = useEditor(store, (s) => s.project);
  const [pv, setPv] = useState(() => previewSceneChange(project, change));
  const stale = pv.baseRevision !== project.revision;
  const c = project.characters[change.characterId];
  return (
    <Modal
      title={`Scene default: ${c.name}'s ${change.field} → “${change.value}”`}
      onClose={onClose}
      size="wide"
      footer={
        <>
          {stale && (
            <button className="btn" onClick={() => setPv(previewSceneChange(project, change))}>
              Refresh preview
            </button>
          )}
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={stale || pv.unavailable.length > 0 || !pv.result} onClick={() => store.dispatch(pv.command).ok && onClose()}>
            Apply to {pv.changed.length} panel{pv.changed.length === 1 ? '' : 's'}
          </button>
        </>
      }
    >
      {stale && <div className="notice">The document changed since this preview was made. Refresh it before applying.</div>}
      {pv.unavailable.length > 0 && (
        <div className="notice error">
          This needs artwork that does not exist:
          <ul>
            {pv.unavailable.map((u) => (
              <li key={u.panelId}>
                Panel {u.index + 1}: {u.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="muted">Only this scene. Dialogue, order, framing, placement and paint are untouched. Panels with their own choice, panel-specific art, independent copies or a story change keep them.</p>
      <h3 className="small">Will change ({pv.changed.length})</h3>
      <div className="thumbs">
        {pv.changed.map((id) => (
          <figure className="thumb" key={id}>
            <PanelThumb project={pv.result ?? project} panelId={id} renderer={renderer} alt={`Panel ${num(project, id)} after`} width={128} />
            <figcaption>Panel {num(project, id)}</figcaption>
          </figure>
        ))}
        {!pv.changed.length && <span className="faint">No panels inherit this value.</span>}
      </div>
      <h3 className="small">Preserved ({pv.preserved.length})</h3>
      <div className="thumbs">
        {pv.preserved.map((x) => (
          <figure className="thumb" key={x.panelId}>
            <PanelThumb project={project} panelId={x.panelId} renderer={renderer} alt={`Panel ${num(project, x.panelId)}`} width={128} />
            <figcaption>
              Panel {num(project, x.panelId)}: {x.reason}
            </figcaption>
          </figure>
        ))}
      </div>
    </Modal>
  );
}

// ---------- Deletions ----------

export function DeletePanelDialog({ store, panelId, onClose }: { store: EditorStore; panelId: ID; onClose: () => void }) {
  const project = useEditor(store, (s) => s.project);
  const pv = useMemo(() => (project.panels[panelId] ? previewDeletePanel(project, panelId) : null), [project, panelId]);
  if (!pv) return null;
  const speaker = (id: ID) => project.characters[id]?.name ?? '?';
  return (
    <Modal
      title={`Delete panel ${num(project, panelId)}?`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={() => { if (store.dispatch({ type: 'deletePanel', panelId }).ok) onClose(); }}>
            Delete panel
          </button>
        </>
      }
    >
      <strong>Script lines removed</strong>
      {pv.lines.length ? (
        <ul>
          {pv.lines.map((l) => (
            <li key={l.id}>{l.kind === 'dialogue' ? `${speaker(l.speakerId)}: ${l.text}` : <em>[{l.text}]</em>}</li>
          ))}
        </ul>
      ) : (
        <p className="muted">None. This is a silent panel.</p>
      )}
      <strong>Artwork removed</strong>
      {pv.artwork.length ? (
        <ul>
          {pv.artwork.map((a, i) => (
            <li key={i}>{a}</li>
          ))}
        </ul>
      ) : (
        <p className="muted">No painted, image or shape layers.</p>
      )}
      <strong>Story events removed</strong>
      {pv.events.length ? (
        <ul>
          {pv.events.map((e) => (
            <li key={e.id}>{describeEvent(project, e)}</li>
          ))}
        </ul>
      ) : (
        <p className="muted">None.</p>
      )}
      {pv.downstream.length > 0 && <div className="notice">The expected story state changes in {pv.downstream.length} later panel(s).</div>}
      <p className="faint small">You can undo this.</p>
    </Modal>
  );
}

export function RemoveLineDialog({ store, lineId, onClose }: { store: EditorStore; lineId: ID; onClose: () => void }) {
  const project = useEditor(store, (s) => s.project);
  const line = project.lines[lineId];
  if (!line) return null;
  const beat = Object.values(project.beats).find((b) => b.lineIds.includes(lineId))!;
  const bubble = project.panels[beat.panelId].bubbles.find((b) => b.lineId === lineId);
  return (
    <Modal
      title="Remove this line?"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={() => (store.dispatch({ type: 'removeLine', lineId }), onClose())}>
            Remove line
          </button>
        </>
      }
    >
      <p>“{line.text}”</p>
      {bubble ? <div className="notice">Its lettering in panel {num(project, beat.panelId)} (position, width, style and tail) will be removed too.</div> : <p className="muted">It has no lettering.</p>}
    </Modal>
  );
}

export function DeleteSceneDialog({ store, sceneId, onClose }: { store: EditorStore; sceneId: ID; onClose: () => void }) {
  const project = useEditor(store, (s) => s.project);
  const s = project.scenes[sceneId];
  if (!s) return null;
  const art = s.beatIds.flatMap((b) => previewDeletePanel(project, project.beats[b].panelId).artwork);
  return (
    <Modal
      title={`Delete scene “${s.title}”?`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={() => store.dispatch({ type: 'deleteScene', sceneId }).ok && onClose()}>
            Delete scene
          </button>
        </>
      }
    >
      <p>
        {s.beatIds.length} panel{s.beatIds.length === 1 ? '' : 's'} and their script lines will be removed.
      </p>
      {art.length > 0 && <div className="notice">Painted, image and shape layers removed: {art.join(', ')}</div>}
      <p className="faint small">Characters stay in the library. You can undo this.</p>
    </Modal>
  );
}

// ---------- Continuity ----------

export function describeEvent(p: Project, e: Project['continuity'][string]) {
  const at = `before panel ${num(p, e.panelId)} of “${p.scenes[e.sceneId]?.title}”`;
  if (e.fact.kind === 'outfit') return `${p.characters[e.fact.characterId]?.name} changes into “${e.value}” ${at}${e.note ? ` — ${e.note}` : ''}`;
  return `${p.props[e.fact.propId]?.name} passes to ${e.value ? p.characters[e.value]?.name : 'nobody'} ${at}${e.note ? ` — ${e.note}` : ''}`;
}

export function ResolveIssueDialog({ store, renderer, issueId, onClose }: { store: EditorStore; renderer: RenderService; issueId: string; onClose: () => void }) {
  const project = useEditor(store, (s) => s.project);
  const issue = evaluateContinuity(project).find((i) => i.id === issueId) as ContinuityIssue | undefined;
  const [note, setNote] = useState('');
  const [pv, setPv] = useState<ReturnType<typeof previewContinuityEvent> | null>(null);
  if (!issue)
    return (
      <Modal title="Continuity" onClose={onClose} footer={<button className="btn" onClick={onClose}>Close</button>}>
        <p>This warning has already been resolved.</p>
      </Modal>
    );
  const panel = project.panels[issue.panelId];
  const name = (id: ID | null) => (id ? project.characters[id]?.name : 'nobody');
  const fact = issue.kind === 'outfit' ? { kind: 'outfit' as const, characterId: issue.characterId } : { kind: 'propHolder' as const, propId: issue.propId };
  const desc =
    issue.kind === 'outfit'
      ? `${name(issue.characterId)} wears “${issue.explicit}” in panel ${issue.index + 1}, but the story says “${issue.expected}”.`
      : `${project.props[issue.propId]?.name} is held by ${name(issue.explicit)} in panel ${issue.index + 1}, but the story says ${name(issue.expected)}.`;
  const stale = pv && pv.baseRevision !== project.revision;
  const matchStory = () => {
    let cmd: Command;
    if (issue.kind === 'outfit') {
      const inst = panel.characters.find((c) => c.characterId === issue.characterId)!;
      cmd = { type: 'setLookOverride', panelId: panel.id, instanceId: inst.id, field: 'outfit', value: undefined };
    } else cmd = { type: 'setProp', panelId: panel.id, propId: issue.propId, holder: 'inherit' };
    if (store.dispatch(cmd).ok) onClose();
  };
  return (
    <Modal title="Continuity warning" onClose={onClose} size="wide">
      <p>{desc}</p>
      {!pv ? (
        <div className="stack">
          <button className="btn" onClick={matchStory}>
            Match the story: {issue.kind === 'outfit' ? `use “${issue.expected}” here` : `let ${name(issue.expected)} hold it here`}
          </button>
          <button className="btn" onClick={() => setPv(previewContinuityEvent(project, issue.panelId, fact, issue.explicit))}>
            Record intentional change at panel {issue.index + 1}…
          </button>
          <p className="faint small">Warnings come only from values you set. They never block export.</p>
        </div>
      ) : (
        <div className="stack">
          {stale && (
            <div className="notice">
              The document changed.{' '}
              <button className="link" onClick={() => setPv(previewContinuityEvent(project, issue.panelId, fact, issue.explicit))}>
                Refresh preview
              </button>
            </div>
          )}
          <p>
            From panel {issue.index + 1} on, the story expects {issue.kind === 'outfit' ? `“${issue.explicit}”` : name(issue.explicit as ID | null)}. Expected state changes in {pv.affected.length} panel{pv.affected.length === 1 ? '' : 's'}.
          </p>
          <div className="thumbs">
            {pv.result &&
              pv.affected.map((id) => (
                <figure className="thumb" key={id}>
                  <PanelThumb project={pv.result!} panelId={id} renderer={renderer} alt={`Panel ${num(project, id)} after`} width={128} />
                  <figcaption>Panel {num(project, id)} after</figcaption>
                </figure>
              ))}
          </div>
          <label htmlFor="event-note">Author note (optional)</label>
          <input id="event-note" type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. She hands over the letter" />
          <div className="row">
            <button className="btn" onClick={() => setPv(null)}>
              Back
            </button>
            <span className="spacer" />
            <button className="btn primary" disabled={!!stale} onClick={() => store.dispatch({ ...pv.command, note }).ok && onClose()}>
              Record story event
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function ContinuityDialog({ store, onResolve, onClose }: { store: EditorStore; onResolve: (id: string) => void; onClose: () => void }) {
  const project = useEditor(store, (s) => s.project);
  const [propName, setPropName] = useState('');
  const issues = evaluateContinuity(project);
  const events = Object.values(project.continuity);
  const name = (id: ID | null) => (id ? project.characters[id]?.name : 'nobody');
  return (
    <Modal title="Story continuity" onClose={onClose} size="wide" footer={<button className="btn" onClick={onClose}>Close</button>}>
      <p className="muted small">PanelCraft tracks each character's outfit and who holds each named prop, scene by scene. Warnings come only from values you set; nothing is detected from the artwork.</p>
      <div className="grid2">
        <div>
          <h3 className="small">Warnings ({issues.length})</h3>
          {issues.length === 0 && <p className="faint">No contradictions.</p>}
          {issues.map((i) => (
            <div className="notice" key={i.id} style={{ marginBottom: 6 }}>
              {project.scenes[i.sceneId].title}, panel {i.index + 1}: {i.kind === 'outfit' ? `${name(i.characterId)} wears “${i.explicit}”, story says “${i.expected}”.` : `${project.props[i.propId]?.name} held by ${name(i.explicit)}, story says ${name(i.expected)}.`}{' '}
              <button className="link" onClick={() => onResolve(i.id)}>
                Resolve…
              </button>
            </div>
          ))}
          <h3 className="small" style={{ marginTop: 12 }}>
            Story events ({events.length})
          </h3>
          <ul>
            {events.map((e) => (
              <li key={e.id}>
                {describeEvent(project, e)}{' '}
                <button className="link" onClick={() => store.dispatch({ type: 'removeContinuityEvent', eventId: e.id })}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="small">Tracked props</h3>
          <ul>
            {Object.values(project.props).map((p) => (
              <li key={p.id}>{p.name}</li>
            ))}
          </ul>
          <div className="row">
            <input type="text" placeholder="New prop name" aria-label="New prop name" value={propName} onChange={(e) => setPropName(e.target.value)} />
            <button
              className="btn sm"
              disabled={!propName.trim()}
              onClick={() => {
                store.dispatch({ type: 'addProp', name: propName, asset: null });
                setPropName('');
              }}
            >
              Add prop
            </button>
          </div>
          <p className="faint small">Give a prop art with “Add asset → Prop”, then place it from a panel's cast list.</p>
        </div>
      </div>
    </Modal>
  );
}

// ---------- Split ----------

export function SplitDialog({ store, lineId, onClose }: { store: EditorStore; lineId: ID; onClose: () => void }) {
  const project = useEditor(store, (s) => s.project);
  const text = project.lines[lineId]?.text ?? '';
  const suggested = useMemo(() => {
    const mid = text.length / 2;
    let best = -1;
    for (const m of text.matchAll(/[.!?…;,]\s+/g)) {
      const at = m.index! + m[0].length;
      if (best < 0 || Math.abs(at - mid) < Math.abs(best - mid)) best = at;
    }
    if (best < 0) best = text.lastIndexOf(' ', Math.floor(mid));
    return Math.max(1, best);
  }, [text]);
  const [at, setAt] = useState(suggested);
  const first = text.slice(0, at).trim();
  const second = text.slice(at).trim();
  return (
    <Modal
      title="Split line into two balloons"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!first || !second} onClick={() => store.dispatch({ type: 'splitLine', lineId, at }).ok && onClose()}>
            Split
          </button>
        </>
      }
    >
      <label htmlFor="split-at">Split after character {at}</label>
      <input id="split-at" type="range" min={1} max={Math.max(1, text.length - 1)} value={at} onChange={(e) => setAt(Number(e.target.value))} />
      <div className="preview-beat">
        <p>
          <strong>1:</strong> {first || <em className="faint">(empty)</em>}
        </p>
        <p>
          <strong>2:</strong> {second || <em className="faint">(empty)</em>}
        </p>
      </div>
    </Modal>
  );
}

// ---------- Assets (backgrounds, props, image layers) ----------

export function AssetDialog({ store, imagesOnly, background, onClose, onCatalog }: {
  store: EditorStore; imagesOnly?: boolean; background?: boolean; onClose: () => void; onCatalog: () => void;
}) {
  const project = useEditor(store, (s) => s.project);
  const panelId = useEditor(store, (s) => s.panelId);
  const sceneId = useEditor(store, (s) => s.sceneId);
  const [images, setImages] = useState<(ValidatedImage & { name: string })[]>([]);
  const [loading, setLoading] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [role, setRole] = useState<'background' | 'prop' | 'image'>(background ? 'background' : 'image');
  const [name, setName] = useState('');
  const [propId, setPropId] = useState<string>('__new');
  const [backdropScope, setBackdropScope] = useState(panelId ? 'panel' : 'scene');
  const img = images.length === 1 ? images[0] : null;

  useEffect(() => {
    if (!img) { setUrl(null); return; }
    const preview = URL.createObjectURL(img.blob);
    setUrl(preview);
    return () => URL.revokeObjectURL(preview);
  }, [img]);

  const onFiles = async (files: File[]) => {
    setImages([]);
    setError(null);
    setLoading(true);
    try {
      const validated = [];
      for (const file of files) {
        const image = await validateUpload(file);
        validated.push({ ...image, name: file.name.replace(/\.[^.]+$/, '').trim().slice(0, 200) || 'Image' });
      }
      if (validated.length > 1) setRole('image');
      setName(validated[0]?.name ?? '');
      setImages(validated);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };
  const add = () => {
    if (!images.length || (role === 'image' && !panelId)) return;
    const panel = panelId ? project.panels[panelId] : null;
    const selection = store.getState().selection;
    const active = panel && selection?.kind === 'layer' ? findLayer(panel.layers, selection.layerId) : null;
    const index = active ? active.index + 1 : panel ? artInsertIndex(panel.layers) : 0;
    const commands: Command[] = [];
    let lastLayerId: ID | undefined;
    for (const [i, image] of images.entries()) {
      const meta: AssetMeta = {
        hash: image.hash, role, mime: image.mime as AssetMeta['mime'], width: image.width, height: image.height,
        name: img ? name.trim() || 'Image' : image.name, provenance: 'Uploaded by the author',
        anchors: role === 'prop' ? { hand: { x: image.width / 2, y: image.height / 2 } } : {},
      };
      store.assets.add(image.hash, image.blob);
      commands.push({ type: 'registerAsset', meta });
      if (role === 'image' && panel) {
        const offset = Math.min(i, 5) * 12;
        const layer = panelImageLayer(newId('ly'), meta, panel.height, offset);
        commands.push({ type: 'addLayer', panelId: panel.id, layer, parentId: active?.parentId, index: index + i });
        lastLayerId = layer.id;
      } else if (role === 'background') {
        if (panelId && backdropScope === 'panel') commands.push({ type: 'setPanelBackdrop', panelId, asset: image.hash });
        else commands.push({ type: 'setSceneBackdrop', sceneId, backgroundAsset: image.hash, scope: 'scene' });
      } else if (role === 'prop') {
        if (propId === '__new') commands.push({ type: 'addProp', name: meta.name, asset: image.hash });
        else commands.push({ type: 'updateProp', propId, patch: { asset: image.hash } });
      }
    }
    const label = images.length > 1 ? `Add ${images.length} image layers` : 'Add artwork';
    const result = store.dispatch({ type: 'batch', label, commands });
    if (!result.ok) { setError(result.error); return; }
    if (lastLayerId) {
      store.selectLayer(lastLayerId);
      if (imagesOnly) store.setTool({ tool: 'move' });
    }
    if (role === 'background' && panelId && backdropScope === 'panel') store.selectBackground(panelId);
    onClose();
  };
  return (
    <Modal
      title={imagesOnly ? "Add image layers" : "Add artwork"}
      onClose={onClose}
      size="wide"
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!images.length || loading || (role === 'image' && !panelId)} onClick={add}>
            {images.length > 1 ? `Add ${images.length} layers` : 'Add'}
          </button>
        </>
      }
    >
      <p className="muted small">Choose one or more PNG, JPEG or WebP files. Select multiple files to add each one on its own layer. Up to 8 MiB and 4096 pixels per side per file.</p>
      <div className="row">
        <input type="file" multiple accept="image/png,image/jpeg,image/webp" aria-label="Choose image files" disabled={loading}
          onChange={(e) => { const files = Array.from(e.currentTarget.files ?? []); e.currentTarget.value = ''; void onFiles(files); }} />
        {imagesOnly && !images.length && !loading && <button className="btn sm" onClick={onCatalog}>Browse artwork catalog…</button>}
      </div>
      {loading && <p role="status">Reading images…</p>}
      {error && <div className="notice error" role="alert">{error}</div>}
      {images.length > 1 && <ul aria-label="Image layers to add">{images.map((image, i) => <li key={i}>{image.name} · {image.width}×{image.height}</li>)}</ul>}
      {img && url && (
        <div className="grid2">
          <div className="checker" style={{ borderRadius: 8, display: 'grid', placeItems: 'center', minHeight: 240 }}>
            <img src={url} alt="Uploaded preview" style={{ maxWidth: '100%', maxHeight: 360 }} />
          </div>
          <div>
            <p className="faint small">
              {img.width}×{img.height}, {img.mime}
            </p>
            <div className="field">
              <label htmlFor="as-name">Name</label>
              <input id="as-name" maxLength={200} type="text" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            {!imagesOnly && <div className="field">
              <label htmlFor="as-role">Use as</label>
              <select id="as-role" value={role} onChange={(e) => setRole(e.target.value as typeof role)}>
                <option value="image">Image layer in this panel</option>
                <option value="background">Background</option>
                <option value="prop">Prop art</option>
              </select>
            </div>}
            {role === 'background' && panelId && <label>Apply backdrop to
              <select value={backdropScope} onChange={(e) => setBackdropScope(e.target.value)}><option value="panel">Selected panel</option><option value="scene">Whole scene</option></select>
            </label>}
            {role === 'prop' && (
              <div className="field">
                <label htmlFor="as-prop">Prop</label>
                <select id="as-prop" value={propId} onChange={(e) => setPropId(e.target.value)}>
                  <option value="__new">New prop</option>
                  {Object.values(project.props).map((p) => (
                    <option key={p.id} value={p.id}>
                      Replace art of {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
