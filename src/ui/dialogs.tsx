import { useMemo, useState } from 'react';
import { computeLayouts, layoutFor } from '../app/layouts';
import { useEditor, type AssetStore, type EditorStore } from '../app/store';
import { previewContinuityEvent, previewDeletePanel, previewSceneChange, type Command } from '../domain/commands';
import { evaluateContinuity, panelIndex, panelOrder, type ContinuityIssue } from '../domain/resolve';
import type { AssetMeta, AssetRole, ID, Look, LookField, Point, Project } from '../domain/types';
import { validateUpload, type ValidatedImage } from '../persistence/images';
import { autoMapSpeakers, parseScript, previewToBeats, SAMPLE_SCRIPT, unresolvedCount, type ImportPreview, type PreviewLine } from '../script/parse';
import { Modal } from './Modal';
import { PanelSvg } from './PanelSvg';

function Thumb({ project, panelId, assets, caption }: { project: Project; panelId: ID; assets: AssetStore; caption: string }) {
  const layout = useMemo(() => layoutFor(project, panelId), [project, panelId]);
  return (
    <figure className="thumb" style={{ margin: 0 }}>
      <PanelSvg layout={layout} assets={assets} label={caption} />
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

// ---------- Script import ----------

export function ImportDialog({ store, onClose }: { store: EditorStore; onClose: () => void }) {
  const project = useEditor(store, (s) => s.project);
  const [text, setText] = useState(project.scene.beatIds.length ? '' : SAMPLE_SCRIPT);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [map, setMap] = useState<Record<string, ID>>({});
  const [error, setError] = useState<string | null>(null);
  const chars = Object.values(project.characters);

  const makePreview = () => {
    const pv = parseScript(text);
    if (!pv.beats.length) {
      setError('No script content was found.');
      return;
    }
    setError(null);
    setPreview(pv);
    setMap(autoMapSpeakers(pv, project));
  };
  const classify = (bi: number, li: number, value: string) => {
    if (!preview) return;
    const next: ImportPreview = structuredClone(preview);
    const line = next.beats[bi].lines[li];
    if (value === 'remove') next.beats[bi].lines.splice(li, 1);
    else if (value === 'direction') next.beats[bi].lines[li] = { kind: 'direction', text: line.text };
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
  const approve = () => {
    if (!preview) return;
    const r = store.dispatch({ type: 'importBeats', beats: previewToBeats(preview, map), atIndex: project.scene.beatIds.length });
    if (r.ok) {
      const first = r.project.scene.beatIds[project.scene.beatIds.length];
      if (first) store.selectPanel(r.project.beats[first].panelId);
      onClose();
    } else setError(r.error);
  };
  const lineView = (l: PreviewLine, bi: number, li: number) => {
    if (l.kind === 'direction')
      return (
        <div className="preview-line" key={li}>
          <span className="badge">note</span>
          <em>[{l.text}]</em>
        </div>
      );
    if (l.kind === 'dialogue')
      return (
        <div className={`preview-line${map[l.speaker] ? '' : ' bad'}`} key={li}>
          <strong className="truncate" title={l.speaker}>
            {l.speaker}
          </strong>
          <span>{l.text}</span>
        </div>
      );
    return (
      <div className="preview-line bad" key={li}>
        <select aria-label={`Classify “${l.text}”`} defaultValue="" onChange={(e) => classify(bi, li, e.target.value)}>
          <option value="" disabled>
            Classify…
          </option>
          <option value="direction">Stage direction</option>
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
  };

  return (
    <Modal
      title={preview ? 'Review proposed beats' : 'Paste a script'}
      onClose={onClose}
      wide
      footer={
        preview ? (
          <>
            <button onClick={() => setPreview(null)}>Back to text</button>
            <span className="spacer" />
            {unresolved > 0 && <span className="badge warn">{unresolved} line(s) need attention</span>}
            <button onClick={onClose}>Cancel</button>
            <button className="primary" disabled={unresolved > 0 || !preview.beats.length} onClick={approve}>
              Add {preview.beats.length} panel{preview.beats.length === 1 ? '' : 's'}
            </button>
          </>
        ) : (
          <>
            <button onClick={onClose}>Cancel</button>
            <button className="primary" onClick={makePreview}>
              Preview beats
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
          <p className="muted">
            Blank lines separate beats. <code>Name: text</code> is dialogue. <code>[text]</code> is a stage direction, kept as an author note.
            Groups with more than two lines of dialogue are proposed as extra panels.
          </p>
          <textarea aria-label="Script text" rows={14} value={text} onChange={(e) => setText(e.target.value)} />
        </>
      ) : (
        <>
          {preview.speakers.some((s) => !map[s]) && (
            <div className="stack">
              <strong>Map speakers to characters</strong>
              {preview.speakers.map((s) => (
                  <div className="row" key={s}>
                    <span style={{ width: 140 }} className="truncate" title={s}>
                      {s}
                    </span>
                    <select aria-label={`Character for speaker ${s}`} value={map[s] ?? ''} onChange={(e) => setMap({ ...map, [s]: e.target.value })}>
                      <option value="" disabled>
                        Choose a character…
                      </option>
                      {chars.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
            </div>
          )}
          {preview.beats.map((b, bi) => (
            <div className="preview-beat" key={bi}>
              <div className="muted" style={{ marginBottom: 4 }}>
                Panel {project.scene.beatIds.length + bi + 1}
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

// ---------- Scene-wide change preview ----------

export function ScenePreviewDialog({
  store,
  change,
  onClose,
}: {
  store: EditorStore;
  change: { characterId: ID; field: LookField; value: string };
  onClose: () => void;
}) {
  const project = useEditor(store, (s) => s.project);
  const [pv, setPv] = useState(() => previewSceneChange(project, change));
  const stale = pv.baseRevision !== project.revision;
  const c = project.characters[change.characterId];
  const apply = () => {
    const r = store.dispatch(pv.command);
    if (r.ok) onClose();
  };
  return (
    <Modal
      title={`Scene default: ${c.name}'s ${change.field} → “${change.value}”`}
      onClose={onClose}
      wide
      footer={
        <>
          {stale && <button onClick={() => setPv(previewSceneChange(project, change))}>Refresh preview</button>}
          <span className="spacer" />
          <button onClick={onClose}>Cancel</button>
          <button className="primary" disabled={stale || pv.unavailable.length > 0 || !pv.result} onClick={apply}>
            Apply to {pv.changed.length} panel{pv.changed.length === 1 ? '' : 's'}
          </button>
        </>
      }
    >
      {stale && (
        <div className="notice" role="alert">
          The document changed since this preview was made. Refresh it before applying.
        </div>
      )}
      {pv.unavailable.length > 0 && (
        <div className="notice error" role="alert">
          This change needs artwork that does not exist:
          <ul>
            {pv.unavailable.map((u) => (
              <li key={u.panelId}>
                Panel {u.index + 1}: {u.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p>
        Dialogue, panel order, framing and placement are not touched. Panels with their own value or a later story event keep them.
      </p>
      <h3>Will change ({pv.changed.length})</h3>
      <div className="thumbs">
        {pv.changed.map((id) => (
          <Thumb key={id} project={pv.result ?? project} panelId={id} assets={store.assets} caption={`Panel ${panelIndex(project, id) + 1}`} />
        ))}
        {!pv.changed.length && <span className="muted">No panels inherit this value.</span>}
      </div>
      <h3>Preserved ({pv.preserved.length})</h3>
      <div className="thumbs">
        {pv.preserved.map((x) => (
          <Thumb key={x.panelId} project={project} panelId={x.panelId} assets={store.assets} caption={`Panel ${panelIndex(project, x.panelId) + 1}: ${x.reason}`} />
        ))}
        {!pv.preserved.length && <span className="muted">None.</span>}
      </div>
    </Modal>
  );
}

// ---------- Delete panel ----------

export function DeletePanelDialog({ store, panelId, onClose }: { store: EditorStore; panelId: ID; onClose: () => void }) {
  const project = useEditor(store, (s) => s.project);
  const pv = useMemo(() => (project.panels[panelId] ? previewDeletePanel(project, panelId) : null), [project, panelId]);
  if (!pv) return null;
  const idx = panelIndex(project, panelId);
  const speaker = (id: ID) => project.characters[id]?.name ?? '?';
  return (
    <Modal
      title={`Delete panel ${idx + 1}?`}
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose}>Cancel</button>
          <button
            className="primary"
            onClick={() => {
              store.dispatch({ type: 'deletePanel', panelId });
              onClose();
            }}
          >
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
      {pv.downstream.length > 0 && (
        <div className="notice">
          Expected story state changes in panel{pv.downstream.length === 1 ? '' : 's'}{' '}
          {pv.downstream.map((id) => panelIndex(project, id)).map((i) => (i > idx ? i : i + 1)).join(', ')} (numbered after deletion).
        </div>
      )}
      <p className="muted">You can undo this.</p>
    </Modal>
  );
}

export function describeEvent(p: Project, e: Project['continuity'][string]) {
  const at = `before panel ${panelIndex(p, e.panelId) + 1}`;
  if (e.fact.kind === 'outfit') return `${p.characters[e.fact.characterId]?.name} changes into “${e.value}” ${at}${e.note ? ` — ${e.note}` : ''}`;
  return `${p.scene.propName} passes to ${e.value ? p.characters[e.value]?.name : 'nobody'} ${at}${e.note ? ` — ${e.note}` : ''}`;
}

// ---------- Continuity ----------

export function ResolveIssueDialog({ store, issue, onClose }: { store: EditorStore; issue: ContinuityIssue; onClose: () => void }) {
  const project = useEditor(store, (s) => s.project);
  const [note, setNote] = useState('');
  const [pv, setPv] = useState<ReturnType<typeof previewContinuityEvent> | null>(null);
  const panel = project.panels[issue.panelId];
  const name = (id: ID | null) => (id ? project.characters[id]?.name : 'nobody');
  const desc =
    issue.kind === 'outfit'
      ? `${name(issue.characterId)} wears “${issue.explicit}” in panel ${issue.index + 1}, but the story says “${issue.expected}”.`
      : `${project.scene.propName} is held by ${name(issue.explicit)} in panel ${issue.index + 1}, but the story says ${name(issue.expected)}.`;
  const fact = issue.kind === 'outfit' ? { kind: 'outfit' as const, characterId: issue.characterId } : { kind: 'propHolder' as const };
  const stale = pv && pv.baseRevision !== project.revision;

  const matchStory = () => {
    if (!panel) return;
    let cmd: Command;
    if (issue.kind === 'outfit') {
      const inst = panel.characters.find((c) => c.characterId === issue.characterId)!;
      cmd = { type: 'setLookOverride', panelId: panel.id, instanceId: inst.id, field: 'outfit', value: undefined };
    } else cmd = { type: 'setProp', panelId: panel.id, holder: 'inherit' };
    if (store.dispatch(cmd).ok) onClose();
  };
  const confirm = () => {
    if (!pv) return;
    const r = store.dispatch({ ...pv.command, note });
    if (r.ok) onClose();
  };

  return (
    <Modal title="Continuity warning" onClose={onClose}>
      <p>{desc}</p>
      {!pv ? (
        <div className="stack">
          <button onClick={matchStory}>
            Match the story — {issue.kind === 'outfit' ? `use “${issue.expected}” here` : `let ${name(issue.expected)} hold it here`}
          </button>
          <button onClick={() => setPv(previewContinuityEvent(project, issue.panelId, fact, issue.explicit))}>
            Make this change intentional — record it as a story event at panel {issue.index + 1}…
          </button>
          <p className="muted">Warnings are advisory. They never block export.</p>
        </div>
      ) : (
        <div className="stack">
          {stale && (
            <div className="notice" role="alert">
              The document changed. <button className="link" onClick={() => setPv(previewContinuityEvent(project, issue.panelId, fact, issue.explicit))}>Refresh preview</button>
            </div>
          )}
          <p>
            From panel {issue.index + 1} onward, the story will expect{' '}
            {issue.kind === 'outfit' ? `“${issue.explicit}”` : name(issue.explicit as ID | null)}. Expected state changes in{' '}
            {pv.affected.length} panel{pv.affected.length === 1 ? '' : 's'}
            {pv.affected.length ? `: ${pv.affected.map((id) => panelIndex(project, id) + 1).join(', ')}` : ''}.
          </p>
          <div className="thumbs">
            {pv.result &&
              pv.affected.map((id) => (
                <Thumb key={id} project={pv.result!} panelId={id} assets={store.assets} caption={`Panel ${panelIndex(project, id) + 1} after`} />
              ))}
          </div>
          <label htmlFor="event-note">Author note (optional)</label>
          <input id="event-note" type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Arun hands over the letter" />
          <div className="row">
            <button onClick={() => setPv(null)}>Back</button>
            <span className="spacer" />
            <button className="primary" disabled={!!stale} onClick={confirm}>
              Record story event
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function ContinuityDialog({
  store,
  onResolve,
  onClose,
}: {
  store: EditorStore;
  onResolve: (i: ContinuityIssue) => void;
  onClose: () => void;
}) {
  const project = useEditor(store, (s) => s.project);
  const issues = evaluateContinuity(project);
  const events = Object.values(project.continuity).sort((a, b) => panelIndex(project, a.panelId) - panelIndex(project, b.panelId));
  const name = (id: ID | null) => (id ? project.characters[id]?.name : 'nobody');
  return (
    <Modal title="Story continuity" onClose={onClose} footer={<button onClick={onClose}>Close</button>}>
      <p className="muted">
        PanelCraft tracks each character's outfit and who holds the {project.scene.propName.toLowerCase()}. Warnings come only from values you set;
        nothing is detected from the artwork.
      </p>
      <h3>Warnings ({issues.length})</h3>
      {issues.length === 0 && <p className="muted">No contradictions.</p>}
      {issues.map((i) => (
        <div className="issue" key={i.id}>
          Panel {i.index + 1}:{' '}
          {i.kind === 'outfit'
            ? `${name(i.characterId)} wears “${i.explicit}”, story says “${i.expected}”.`
            : `held by ${name(i.explicit)}, story says ${name(i.expected)}.`}{' '}
          <button className="small" onClick={() => onResolve(i)}>
            Resolve…
          </button>
        </div>
      ))}
      <h3>Story events ({events.length})</h3>
      {events.length === 0 && <p className="muted">None. The story uses the scene's starting values throughout.</p>}
      <ul>
        {events.map((e) => (
          <li key={e.id}>
            {describeEvent(project, e)}{' '}
            <button className="small" onClick={() => store.dispatch({ type: 'removeContinuityEvent', eventId: e.id })}>
              Remove
            </button>
          </li>
        ))}
      </ul>
      <p className="muted">Starting state: {project.scene.propName} held by {name(project.scene.initialPropHolder)}.</p>
    </Modal>
  );
}

// ---------- Split dialogue ----------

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
      title="Split dialogue"
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose}>Cancel</button>
          <button
            className="primary"
            disabled={!first || !second}
            onClick={() => {
              if (store.dispatch({ type: 'splitLine', lineId, at }).ok) onClose();
            }}
          >
            Split into two bubbles
          </button>
        </>
      }
    >
      <label htmlFor="split-at">Split after character {at}</label>
      <input id="split-at" type="range" min={1} max={Math.max(1, text.length - 1)} value={at} onChange={(e) => setAt(Number(e.target.value))} />
      <div className="preview-beat">
        <p>
          <strong>1:</strong> {first || <em className="muted">(empty)</em>}
        </p>
        <p>
          <strong>2:</strong> {second || <em className="muted">(empty)</em>}
        </p>
      </div>
    </Modal>
  );
}

// ---------- Upload ----------

type Slot = 'background' | 'prop' | 'head' | 'body' | 'complete';

export function UploadDialog({ store, onClose }: { store: EditorStore; onClose: () => void }) {
  const project = useEditor(store, (s) => s.project);
  const chars = Object.values(project.characters);
  const [img, setImg] = useState<ValidatedImage | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [role, setRole] = useState<Slot>('background');
  const [charId, setCharId] = useState(chars[0]?.id ?? '');
  const c = project.characters[charId];
  const [look, setLook] = useState<Look>(() => ({ ...(c?.defaultLook ?? { outfit: '', pose: '', expression: '' }) }));
  const [name, setName] = useState('');
  const [anchors, setAnchors] = useState<Record<string, Point>>({});

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    try {
      const v = await validateUpload(f);
      setImg(v);
      setUrl(URL.createObjectURL(v.blob));
      setName(f.name.replace(/\.[^.]+$/, ''));
      setAnchors({
        feet: { x: Math.round(v.width / 2), y: v.height },
        neck: { x: Math.round(v.width / 2), y: Math.round(v.height * (0.0)) },
        hand: { x: Math.round(v.width * 0.75), y: Math.round(v.height * 0.55) },
        headNeck: { x: Math.round(v.width / 2), y: v.height },
      });
    } catch (e) {
      setImg(null);
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const anchorKeys = role === 'head' ? ['headNeck'] : role === 'body' ? ['feet', 'neck', 'hand'] : role === 'complete' ? ['feet', 'hand'] : role === 'prop' ? ['hand'] : [];
  const anchorLabel: Record<string, string> = { feet: 'Feet', neck: 'Neck (head attaches)', hand: role === 'prop' ? 'Grip point' : 'Hand (props)', headNeck: 'Neck (bottom of head)' };

  const register = () => {
    if (!img) return;
    store.assets.add(img.hash, img.blob);
    const meta: AssetMeta = {
      hash: img.hash,
      role: role as AssetRole,
      mime: img.mime,
      width: img.width,
      height: img.height,
      name: name.trim() || 'Uploaded image',
      provenance: 'Uploaded by the author',
      facing: role === 'head' || role === 'body' || role === 'complete' ? 'right' : undefined,
      anchors:
        role === 'head'
          ? { neck: anchors.headNeck }
          : role === 'body'
            ? { feet: anchors.feet, neck: anchors.neck, hand: anchors.hand }
            : role === 'complete'
              ? { feet: anchors.feet, hand: anchors.hand }
              : role === 'prop'
                ? { hand: anchors.hand }
                : {},
    };
    const cmds: Command[] = [{ type: 'registerAsset', meta }];
    if (role === 'background') cmds.push({ type: 'setScene', patch: { backgroundAsset: img.hash } });
    if (role === 'prop') cmds.push({ type: 'setScene', patch: { propAsset: img.hash } });
    if (role === 'head') cmds.push({ type: 'setCharacterArt', characterId: charId, slot: { kind: 'head', expression: look.expression.trim() }, asset: img.hash });
    if (role === 'body')
      cmds.push({ type: 'setCharacterArt', characterId: charId, slot: { kind: 'body', outfit: look.outfit.trim(), pose: look.pose.trim() }, asset: img.hash });
    if (role === 'complete')
      cmds.push({
        type: 'setCharacterArt',
        characterId: charId,
        slot: { kind: 'complete', look: { outfit: look.outfit.trim(), pose: look.pose.trim(), expression: look.expression.trim() } },
        asset: img.hash,
      });
    if (store.dispatch({ type: 'batch', label: 'Add artwork', commands: cmds }).ok) onClose();
  };

  const variantInput = (field: LookField, list: string[]) => (
    <div className="field" key={field}>
      <label htmlFor={`up-${field}`} style={{ textTransform: 'capitalize' }}>
        {field}
      </label>
      <input
        id={`up-${field}`}
        type="text"
        list={`up-${field}-list`}
        value={look[field]}
        onChange={(e) => setLook({ ...look, [field]: e.target.value })}
      />
      <datalist id={`up-${field}-list`}>
        {list.map((v) => (
          <option key={v} value={v} />
        ))}
      </datalist>
    </div>
  );
  const needsFields = role === 'head' ? ['expression'] : role === 'body' ? ['outfit', 'pose'] : role === 'complete' ? ['outfit', 'pose', 'expression'] : [];
  const valid = !!img && needsFields.every((f) => look[f as LookField]?.trim());
  const scale = img ? Math.min(1, 260 / img.width, 260 / img.height) : 1;

  return (
    <Modal
      title="Add artwork"
      onClose={onClose}
      wide
      footer={
        <>
          <button onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!valid} onClick={register}>
            Add to project
          </button>
        </>
      }
    >
      <p className="muted">
        PNG, JPEG or WebP, up to 8 MiB and 4096 pixels per side. A character image is used only for the exact variant you register it as; PanelCraft
        does not create other poses or expressions from it. Replacing artwork adds a new image and leaves the old one untouched.
      </p>
      <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Choose an image file" onChange={(e) => onFile(e.target.files?.[0])} />
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {img && url && (
        <div className="row" style={{ alignItems: 'flex-start', gap: 16 }}>
          <div style={{ position: 'relative', width: img.width * scale, height: img.height * scale, background: 'repeating-conic-gradient(#eee 0 25%, #fff 0 50%) 0 0/16px 16px', border: '1px solid var(--line)' }}>
            <img src={url} alt="Uploaded preview" style={{ width: '100%', height: '100%' }} />
            {anchorKeys.map((k) => (
              <span
                key={k}
                title={anchorLabel[k]}
                style={{ position: 'absolute', left: anchors[k].x * scale - 6, top: anchors[k].y * scale - 6, width: 12, height: 12, borderRadius: 6, background: '#2f6fdf', border: '2px solid #fff' }}
              />
            ))}
          </div>
          <div style={{ flex: 1 }}>
            <p className="muted">
              {img.width}×{img.height}, {img.mime}
            </p>
            <div className="field">
              <label htmlFor="up-name">Name</label>
              <input id="up-name" type="text" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="up-role">Use as</label>
              <select id="up-role" value={role} onChange={(e) => setRole(e.target.value as Slot)}>
                <option value="background">Scene background</option>
                <option value="prop">Prop (replaces the letter art)</option>
                <option value="head">Character head (one expression)</option>
                <option value="body">Character body (one outfit + pose)</option>
                <option value="complete">Complete character (one exact look)</option>
              </select>
            </div>
            {needsFields.length > 0 && (
              <div className="field">
                <label htmlFor="up-char">Character</label>
                <select id="up-char" value={charId} onChange={(e) => setCharId(e.target.value)}>
                  {chars.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {c && needsFields.includes('outfit') && variantInput('outfit', c.variants.outfits)}
            {c && needsFields.includes('pose') && variantInput('pose', c.variants.poses)}
            {c && needsFields.includes('expression') && variantInput('expression', c.variants.expressions)}
            {anchorKeys.length > 0 && <strong>Alignment points (image pixels; draw characters facing right)</strong>}
            {anchorKeys.map((k) => (
              <div className="field" key={k}>
                <span className="label">{anchorLabel[k]}</span>
                <div className="row">
                  {(['x', 'y'] as const).map((axis) => (
                    <input
                      key={axis}
                      type="number"
                      aria-label={`${anchorLabel[k]} ${axis}`}
                      value={anchors[k][axis]}
                      min={0}
                      max={axis === 'x' ? img.width : img.height}
                      onChange={(e) => setAnchors({ ...anchors, [k]: { ...anchors[k], [axis]: Math.max(0, Number(e.target.value) || 0) } })}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}

// ---------- Export progress ----------

export function BusyDialog({ title, message, onCancel }: { title: string; message: string; onCancel?: () => void }) {
  return (
    <Modal title={title} onClose={onCancel ?? (() => {})} footer={onCancel && <button onClick={onCancel}>Cancel</button>}>
      <p role="status">{message}</p>
    </Modal>
  );
}

export function MessageDialog({ title, message, onClose }: { title: string; message: string; onClose: () => void }) {
  return (
    <Modal title={title} onClose={onClose} footer={<button className="primary" onClick={onClose}>OK</button>}>
      <p role="alert">{message}</p>
    </Modal>
  );
}

// ---------- Onboarding / About ----------

export function AboutContent() {
  return (
    <>
      <p>
        In 1996 Microsoft released <strong>Comic Chat</strong>, a chat client developed by David Kurlander's team at Microsoft Research, with artwork by Jim Woodring. It turned a
        live text conversation into comic panels automatically: it chose characters, poses, expressions and balloon layouts as people typed.
      </p>
      <p>
        PanelCraft brings back that idea, that typing a conversation should give you a comic straight away, and adds what Comic Chat never had: the ability to
        revise. Every bubble, pose, outfit and prop stays an independent, editable element. Change a scene default and only the panels that inherit it change.
        Your own panel choices are kept.
      </p>
      <p className="muted">
        PanelCraft runs entirely in your browser. Projects are saved in this browser's local storage; use “Download project” for a portable backup. No account,
        no network service, no AI.
      </p>
      <p className="muted">
        Artwork: original PanelCraft vector art. Lettering font: Comic Neue (SIL Open Font License,{' '}
        <a href="/licenses/ComicNeue-OFL.txt" target="_blank" rel="noreferrer">
          license text
        </a>
        ).
      </p>
    </>
  );
}

export function AboutDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="About PanelCraft" onClose={onClose} footer={<button onClick={onClose}>Close</button>}>
      <AboutContent />
    </Modal>
  );
}

export function OnboardingDialog({
  demo,
  assets,
  onDemo,
  onNew,
  onClose,
}: {
  demo: Project | null;
  assets: AssetStore;
  onDemo: () => void;
  onNew: () => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState(0);
  const first = demo ? computeLayouts(demo)[0] : null;
  const firstPanel = demo ? panelOrder(demo)[0] : null;
  const script = demo && firstPanel ? demo.beats[firstPanel.beatId].lineIds.map((l) => {
    const line = demo.lines[l];
    return line.kind === 'dialogue' ? `${demo.characters[line.speakerId].name}: ${line.text}` : `[${line.text}]`;
  }).join('\n') : '';
  return (
    <Modal
      title={step === 0 ? 'Welcome to PanelCraft' : 'Dialogue in, comic out'}
      onClose={onClose}
      wide
      footer={
        <>
          <button onClick={onClose}>Skip</button>
          <span className="spacer" />
          {step === 0 ? (
            <button className="primary" onClick={() => setStep(1)}>
              Next
            </button>
          ) : (
            <>
              <button onClick={() => setStep(0)}>Back</button>
              <button onClick={onNew}>Start an empty project</button>
              <button className="primary" onClick={onDemo}>
                Open the railway-station demo
              </button>
            </>
          )}
        </>
      }
    >
      {step === 0 ? (
        <AboutContent />
      ) : (
        <>
          <div className="onboard-demo">
            <pre aria-label="Script">{script}</pre>
            {first && <PanelSvg layout={first} assets={assets} label="The script above rendered as a panel" />}
          </div>
          <ul>
            <li>Paste or type a conversation on the left; each beat becomes a panel.</li>
            <li>Select a character, bubble or the letter in the panel to direct it on the right.</li>
            <li>Change an outfit for “This panel” or as the “Scene default”; panel choices survive scene changes.</li>
            <li>Ctrl/Cmd+Z undoes any change. Work saves automatically in this browser.</li>
          </ul>
        </>
      )}
    </Modal>
  );
}
