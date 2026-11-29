import { useEditor, type EditorStore } from '../app/store';
import { MAX_PANELS, type ID, type ScriptLine } from '../domain/types';

export function ScriptPane({ store, onImport }: { store: EditorStore; onImport: () => void }) {
  const project = useEditor(store, (s) => s.project);
  const currentPanel = useEditor(store, (s) => s.panelId);
  const chars = Object.values(project.characters);
  const full = project.scene.beatIds.length >= MAX_PANELS;

  const lineRow = (line: ScriptLine, panelId: ID) => {
    const common = {
      value: line.text,
      rows: 1,
      onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) =>
        store.dispatch({ type: 'editLineText', lineId: line.id, text: e.target.value }, { groupKey: `line:${line.id}` }),
      onFocus: () => store.getState().panelId !== panelId && store.selectPanel(panelId, store.getState().selection),
      onBlur: () => store.endTypingGroup(),
    };
    const remove = (
      <button
        className="small"
        aria-label={`Remove ${line.kind === 'dialogue' ? 'dialogue' : 'stage direction'} line`}
        title="Remove line"
        onClick={() => store.dispatch({ type: 'removeLine', lineId: line.id })}
      >
        ✕
      </button>
    );
    if (line.kind === 'direction')
      return (
        <div className="line-row direction" key={line.id}>
          <textarea {...common} aria-label="Stage direction (author note)" placeholder="Stage direction" />
          {remove}
        </div>
      );
    return (
      <div className="line-row" key={line.id}>
        <select
          aria-label="Speaker"
          value={line.speakerId}
          onChange={(e) => store.dispatch({ type: 'setLineSpeaker', lineId: line.id, speakerId: e.target.value })}
        >
          {chars.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <textarea {...common} aria-label={`Dialogue for ${project.characters[line.speakerId]?.name}`} placeholder="Dialogue" />
        {remove}
      </div>
    );
  };

  return (
    <div className="stack">
      <div className="row">
        <h2 style={{ margin: 0 }}>Script</h2>
        <span className="spacer" />
        <button onClick={onImport}>Paste / import script…</button>
      </div>
      {project.scene.beatIds.length === 0 && (
        <p className="muted">No beats yet. Paste a conversation, or add a panel and type dialogue.</p>
      )}
      {project.scene.beatIds.map((bid, i) => {
        const beat = project.beats[bid];
        const lines = beat.lineIds.map((l) => project.lines[l]);
        const dialogue = lines.filter((l) => l.kind === 'dialogue').length;
        return (
          <section key={bid} className={`beat${beat.panelId === currentPanel ? ' current' : ''}`} aria-label={`Beat ${i + 1}`}>
            <div className="beat-head">
              <button className="panel-link" onClick={() => store.selectPanel(beat.panelId)} aria-current={beat.panelId === currentPanel}>
                Panel {i + 1}
              </button>
              {dialogue === 0 && <span className="badge">silent</span>}
              {dialogue > 2 && <span className="badge warn">{dialogue} bubbles</span>}
              <span className="spacer" />
              <button
                className="small"
                aria-label={`Add dialogue to panel ${i + 1}`}
                onClick={() =>
                  store.dispatch({ type: 'addLine', beatId: bid, line: { kind: 'dialogue', speakerId: chars[0].id, text: '…' } })
                }
              >
                + Dialogue
              </button>
              <button
                className="small"
                aria-label={`Add stage direction to panel ${i + 1}`}
                onClick={() => store.dispatch({ type: 'addLine', beatId: bid, line: { kind: 'direction', text: 'Direction' } })}
              >
                + Note
              </button>
            </div>
            <div className="beat-body">
              {lines.length ? lines.map((l) => lineRow(l, beat.panelId)) : <span className="muted">Silent panel.</span>}
            </div>
          </section>
        );
      })}
      <button
        disabled={full}
        title={full ? `A scene can hold at most ${MAX_PANELS} panels.` : undefined}
        onClick={() => {
          const r = store.dispatch({ type: 'insertBeat', index: project.scene.beatIds.length });
          if (r.ok) {
            const last = r.project.scene.beatIds.at(-1)!;
            store.selectPanel(r.project.beats[last].panelId);
          }
        }}
      >
        + Add panel at end
      </button>
    </div>
  );
}
