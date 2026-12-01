import { BookOpen, Image as ImageIcon, ChevronDown, ChevronUp, Clapperboard, FilePlus2, LayoutTemplate, Plus, Scissors, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useEditor, type EditorStore } from '../app/store';
import { newId, type Command } from '../domain/commands';
import { MAX_PANELS_PER_SCENE, type Framing, type ID, type LineKind, type ScriptLine } from '../domain/types';
import { Modal } from './common';

export function Navigator({ store, onDeleteScene }: { store: EditorStore; onDeleteScene: (sceneId: ID) => void }) {
  const project = useEditor(store, (s) => s.project);
  const sceneId = useEditor(store, (s) => s.sceneId);
  const [editing, setEditing] = useState<ID | null>(null);
  return (
    <div className="stack">
      <div className="row nowrap">
        <div className="section-title" style={{ margin: 0 }}>
          <BookOpen size={12} /> Story
        </div>
        <span className="spacer" />
        <button
          className="btn sm"
          onClick={() => {
            const r = store.dispatch({ type: 'addChapter', title: `Chapter ${project.chapterOrder.length + 1}` });
            if (r.ok) store.selectScene(r.project.chapters[r.project.chapterOrder.at(-1)!].sceneIds[0]);
          }}
        >
          <Plus size={12} /> Chapter
        </button>
      </div>
      <ul className="nav-tree" aria-label="Chapters and scenes">
        {project.chapterOrder.map((cid, ci) => {
          const ch = project.chapters[cid];
          const count = ch.sceneIds.reduce((n, s) => n + project.scenes[s].beatIds.length, 0);
          return (
            <li key={cid} className="nav-chapter">
              <div className="nav-row">
                {editing === cid ? (
                  <input
                    autoFocus
                    type="text"
                    defaultValue={ch.title}
                    aria-label="Chapter title"
                    onBlur={(e) => {
                      store.dispatch({ type: 'renameChapter', chapterId: cid, title: e.target.value });
                      setEditing(null);
                    }}
                    onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                    style={{ flex: 1 }}
                  />
                ) : (
                  <span className="truncate" style={{ flex: 1 }} title={ch.title} onDoubleClick={() => setEditing(cid)}>
                    {ch.title}
                  </span>
                )}
                <span className="faint small">{count}</span>
                <button className="btn icon sm ghost" aria-label={`Move ${ch.title} up`} disabled={ci === 0} onClick={() => store.dispatch({ type: 'moveChapter', chapterId: cid, toIndex: ci - 1 })}>
                  <ChevronUp size={12} />
                </button>
                <button className="btn icon sm ghost" aria-label={`Move ${ch.title} down`} disabled={ci === project.chapterOrder.length - 1} onClick={() => store.dispatch({ type: 'moveChapter', chapterId: cid, toIndex: ci + 1 })}>
                  <ChevronDown size={12} />
                </button>
                <button className="btn icon sm ghost" aria-label={`Rename ${ch.title}`} onClick={() => setEditing(cid)}>
                  ✎
                </button>
              </div>
              <ul className="nav-scenes">
                {ch.sceneIds.map((sid) => {
                  const s = project.scenes[sid];
                  return (
                    <li key={sid}>
                      <div className="nav-row" aria-current={sid === sceneId} role="button" tabIndex={0} onClick={() => store.selectScene(sid)} onKeyDown={(e) => e.key === 'Enter' && store.selectScene(sid)}>
                        <Clapperboard size={12} />
                        {editing === sid ? (
                          <input
                            autoFocus
                            type="text"
                            defaultValue={s.title}
                            aria-label="Scene title"
                            onClick={(e) => e.stopPropagation()}
                            onBlur={(e) => {
                              store.dispatch({ type: 'updateScene', sceneId: sid, patch: { title: e.target.value } });
                              setEditing(null);
                            }}
                            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                            style={{ flex: 1 }}
                          />
                        ) : (
                          <span className="truncate" style={{ flex: 1 }} title={s.title} onDoubleClick={() => setEditing(sid)}>
                            {s.title}
                          </span>
                        )}
                        <span className="faint small">{s.beatIds.length}</span>
                        <button className="btn icon sm ghost" aria-label={`Delete scene ${s.title}`} onClick={(e) => (e.stopPropagation(), onDeleteScene(sid))}>
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </li>
                  );
                })}
                <li>
                  <button
                    className="btn sm ghost"
                    onClick={() => {
                      const id = newId('sc');
                      if (store.dispatch({ type: 'addScene', chapterId: cid, title: `Scene ${ch.sceneIds.length + 1}`, sceneId: id }).ok) store.selectScene(id);
                    }}
                  >
                    <Plus size={12} /> Scene
                  </button>
                </li>
              </ul>
            </li>
          );
        })}
      </ul>
      {project.chapterOrder.length > 1 && (
        <button
          className="btn sm ghost danger"
          onClick={() => {
            const cid = project.scenes[sceneId].chapterId;
            if (confirm(`Delete “${project.chapters[cid].title}” and all its panels? You can undo this.`)) store.dispatch({ type: 'deleteChapter', chapterId: cid });
          }}
        >
          Delete current chapter
        </button>
      )}
    </div>
  );
}

const KIND_OPTS: { value: LineKind; label: string }[] = [
  { value: 'dialogue', label: 'Dialogue' },
  { value: 'direction', label: 'Direction' },
  { value: 'caption', label: 'Caption' },
  { value: 'sfx', label: 'SFX' },
];

export function ScriptEditor({ store, onImport, onRemoveLine, onCatalog, onResizePanel, onDeletePanel }: { onDeletePanel: (panelId: ID) => void; onResizePanel?: (panelId: ID) => void; store: EditorStore; onImport: () => void; onRemoveLine: (lineId: ID) => void; onCatalog?: () => void }) {
  const project = useEditor(store, (s) => s.project);
  const sceneId = useEditor(store, (s) => s.sceneId);
  const panelId = useEditor(store, (s) => s.panelId);
  const [templates, setTemplates] = useState(false);
  const scene = project.scenes[sceneId];
  const chapter = project.chapters[scene.chapterId];
  const chars = Object.values(project.characters);
  const full = scene.beatIds.length >= MAX_PANELS_PER_SCENE;

  const row = (line: ScriptLine, beatId: ID, li: number, panelOf: ID) => {
    const common = {
      value: line.text,
      rows: 1,
      onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => store.dispatch({ type: 'editLineText', lineId: line.id, text: e.target.value }, { groupKey: `line:${line.id}` }),
      onFocus: () => {
        const p = project.panels[panelOf];
        const bubble = p.bubbles.find(b => b.lineId === line.id);
        const layer = p.layers.find(l => l.kind === 'lettering' && l.bubbleId === bubble?.id);
        store.selectPanel(panelOf, layer ? { kind:'layer',layerId:layer.id,also:[] } : { kind:'panel' });
      },
      onBlur: () => store.endTypingGroup(),
    };
    const lettered = project.panels[panelOf].bubbles.some((b) => b.lineId === line.id);
    return (
      <div className={`line-row ${line.kind}`} key={line.id}>
        <div className="stack" style={{ gap: 3 }}>
          <select aria-label="Line type" value={line.kind} onChange={(e) => store.dispatch({ type: 'setLineKind', lineId: line.id, kind: e.target.value as LineKind, speakerId: chars[0]?.id })} style={{ height: 24, fontSize: 11 }}>
            {KIND_OPTS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {line.kind === 'dialogue' && (
            <select aria-label="Speaker" value={line.speakerId} onChange={(e) => store.dispatch({ type: 'setLineSpeaker', lineId: line.id, speakerId: e.target.value })} style={{ height: 24, fontSize: 11 }}>
              {chars.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </div>
        <textarea {...common} aria-label={line.kind === 'dialogue' ? `Dialogue for ${project.characters[line.speakerId]?.name}` : `${line.kind} text`} placeholder={line.kind === 'direction' ? 'Stage direction (author note)' : 'Text'} />
        <div className="stack" style={{ gap: 2 }}>
          <button className="btn icon sm ghost" aria-label="Remove line" title="Remove line" onClick={() => onRemoveLine(line.id)}>
            ✕
          </button>
          {li > 0 && (
            <button className="btn icon sm ghost" aria-label="Split beat here" title="Start a new panel from this line" onClick={() => store.dispatch({ type: 'splitBeat', beatId, atLine: li })}>
              <Scissors size={12} />
            </button>
          )}
          {!lettered && line.kind !== 'direction' && (
            <button className="btn icon sm ghost" aria-label="Letter this line" title="Add lettering for this line" onClick={() => store.dispatch({ type: 'letterLine', panelId: panelOf, lineId: line.id })}>
              <Plus size={12} />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="stack">
      <div className="row script-heading">
        <div className="stack script-location" style={{ gap: 0, minWidth: 0 }}>
          <span className="faint small truncate">{chapter.title}</span>
          <h2 className="truncate">{scene.title}</h2>
        </div>
        <span className="spacer" />
        {onCatalog && (
          <button className="btn sm" onClick={onCatalog} title={panelId ? "Choose a background for the selected panel" : "Choose a scene backdrop"}>
            <ImageIcon size={13} /> {panelId ? 'Panel background' : 'Scene backdrop'}
          </button>
        )}
        <button className="btn sm" onClick={() => setTemplates(true)} title="Add a set of storyboard panels">
          <LayoutTemplate size={13} /> Template
        </button>
        <button className="btn sm primary" onClick={onImport}>
          <FilePlus2 size={13} /> Paste script…
        </button>
      </div>
      {scene.beatIds.length === 0 && (
        <div className="empty-state">
          <p>
            <strong>Type or paste a conversation.</strong> Each beat becomes a panel with your cast staged and balloons lettered, the way Comic Chat turned a conversation into a comic.
          </p>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button className="btn primary" onClick={onImport}>
              Paste script…
            </button>
            <button className="btn" onClick={() => store.dispatch({ type: 'insertBeat', sceneId, index: 0 })}>
              Add an empty panel
            </button>
          </div>
        </div>
      )}
      {scene.beatIds.map((bid, i) => {
        const beat = project.beats[bid];
        const lines = beat.lineIds.map((l) => project.lines[l]);
        const dialogue = lines.filter((l) => l.kind === 'dialogue').length;
        return (
          <section key={bid} className={`beat-card${beat.panelId === panelId ? ' current' : ''}`} aria-label={`Beat ${i + 1}`}>
            <div className="beat-head">
              <button className="panel-link" onClick={() => store.selectPanel(beat.panelId)} aria-current={beat.panelId === panelId}>
                Panel {i + 1}
              </button>
              {dialogue === 0 && <span className="chip">silent</span>}
              {dialogue > 2 && <span className="chip warn">{dialogue} balloons</span>}
              <span className="spacer" />
              <button className="btn sm ghost" aria-label={`Add dialogue to panel ${i + 1}`} disabled={!chars.length} onClick={() => store.dispatch({ type: 'addLine', beatId: bid, line: { kind: 'dialogue', speakerId: project.panels[beat.panelId].characters[0]?.characterId ?? chars[0].id, text: '…' } })}>
                + Line
              </button>
              <button className="btn sm ghost" aria-label={`Add direction to panel ${i + 1}`} onClick={() => store.dispatch({ type: 'addLine', beatId: bid, line: { kind: 'direction', text: 'Direction' } })}>
                + Note
              </button>
              <button className="btn icon sm ghost" aria-label={`Move panel ${i + 1} up`} disabled={i === 0} onClick={() => store.dispatch({ type: 'movePanel', panelId: beat.panelId, toIndex: i - 1 })}>
                <ChevronUp size={12} />
              </button>
              <button className="btn icon sm ghost" aria-label={`Move panel ${i + 1} down`} disabled={i === scene.beatIds.length - 1} onClick={() => store.dispatch({ type: 'movePanel', panelId: beat.panelId, toIndex: i + 1 })}>
                <ChevronDown size={12} />
              </button>
              <button className="btn icon sm ghost danger" aria-label={`Delete panel ${i + 1}`} title="Delete panel" onClick={() => onDeletePanel(beat.panelId)}>
                <Trash2 size={13} />
              </button>
            </div>
            {beat.panelId === panelId && onResizePanel && (
              <button className="btn sm panel-size-link" onClick={() => onResizePanel(beat.panelId)} title="Resize this panel">
                Panel size
              </button>
            )}
            <div className="beat-body">{lines.length ? lines.map((l, li) => row(l, bid, li, beat.panelId)) : <span className="faint small">Silent panel.</span>}</div>
          </section>
        );
      })}
      {scene.beatIds.length > 0 && (
        <button
          className="btn"
          disabled={full}
          onClick={() => {
            const r = store.dispatch({ type: 'insertBeat', sceneId, index: scene.beatIds.length });
            if (r.ok) store.selectPanel(r.project.beats[r.project.scenes[sceneId].beatIds.at(-1)!].panelId);
          }}
        >
          + Add panel at end
        </button>
      )}
      {templates && <TemplateDialog store={store} sceneId={sceneId} onClose={() => setTemplates(false)} />}
    </div>
  );
}

const TEMPLATES: { id: string; name: string; desc: string; beats: { framing: Framing; height: number }[] }[] = [
  { id: 'establish', name: 'Establish → react', desc: 'Wide establishing shot, two mediums, a close-up beat.', beats: [{ framing: 'wide', height: 600 }, { framing: 'medium', height: 520 }, { framing: 'medium', height: 520 }, { framing: 'close', height: 480 }] },
  { id: 'conversation', name: 'Conversation', desc: 'Alternating medium shots with a reaction close-up.', beats: [{ framing: 'medium', height: 520 }, { framing: 'medium', height: 520 }, { framing: 'close', height: 440 }, { framing: 'medium', height: 520 }] },
  { id: 'reveal', name: 'Reveal', desc: 'Build-up close-ups, then a tall wide reveal.', beats: [{ framing: 'close', height: 420 }, { framing: 'close', height: 420 }, { framing: 'wide', height: 1000 }] },
  { id: 'action', name: 'Action beat', desc: 'Fast medium panels, a tall hit, a quiet aftermath.', beats: [{ framing: 'medium', height: 440 }, { framing: 'medium', height: 440 }, { framing: 'wide', height: 900 }, { framing: 'close', height: 480 }] },
  { id: 'webtoon-scroll', name: 'Webtoon scroll', desc: 'Tall panels with generous gaps for vertical pacing.', beats: [{ framing: 'wide', height: 1000 }, { framing: 'medium', height: 800 }, { framing: 'close', height: 700 }] },
];

function TemplateDialog({ store, sceneId, onClose }: { store: EditorStore; sceneId: ID; onClose: () => void }) {
  const project = useEditor(store, (s) => s.project);
  const [pick, setPick] = useState(TEMPLATES[0].id);
  const [cast, setCast] = useState<ID[]>(() => Object.keys(project.characters).slice(0, 2));
  const t = TEMPLATES.find((x) => x.id === pick)!;
  const scene = project.scenes[sceneId];
  const apply = () => {
    const start = scene.beatIds.length;
    const cmds: Command[] = t.beats.map((b, i) => ({ type: 'insertBeat', sceneId, index: start + i, framing: b.framing, height: b.height, stage: cast }));
    if (store.dispatch({ type: 'batch', label: `Add “${t.name}” panels`, commands: cmds }).ok) onClose();
  };
  return (
    <Modal
      title="Storyboard template"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={scene.beatIds.length + t.beats.length > MAX_PANELS_PER_SCENE} onClick={apply}>
            Add {t.beats.length} panels
          </button>
        </>
      }
    >
      <div className="grid2">
        <div className="stack">
          {TEMPLATES.map((x) => (
            <label key={x.id} className="card row" style={{ cursor: 'pointer', borderColor: pick === x.id ? 'var(--accent)' : undefined }}>
              <input type="radio" name="tpl" checked={pick === x.id} onChange={() => setPick(x.id)} />
              <span className="stack" style={{ gap: 0 }}>
                <strong>{x.name}</strong>
                <span className="muted small">{x.desc}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="stack">
          <strong>Stage these characters</strong>
          {Object.values(project.characters).map((c) => (
            <label key={c.id} className="row">
              <input type="checkbox" checked={cast.includes(c.id)} onChange={(e) => setCast(e.target.checked ? [...cast, c.id] : cast.filter((x) => x !== c.id))} />
              {c.name}
            </label>
          ))}
          <div className="stack" style={{ marginTop: 8 }}>
            {t.beats.map((b, i) => (
              <div key={i} className="row small">
                <span className="chip">{i + 1}</span>
                {b.framing === 'close' ? 'close-up' : b.framing} · {b.height} tall
              </div>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
