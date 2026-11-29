import { useState } from 'react';
import { useEditor, type EditorStore } from '../app/store';
import type { PacingFlag, PanelRenderLayout } from '../render/layout';
import {
  evaluateContinuity,
  expectedPropHolder,
  isLookAvailable,
  resolvePanel,
  type ContinuityIssue,
  type LookSource,
  type ResolvedInstance,
} from '../domain/resolve';
import {
  GAP_MAX,
  GAP_MIN,
  MAX_PANELS,
  PANEL_HEIGHT_MAX,
  PANEL_HEIGHT_MIN,
  POSITION_MAX,
  POSITION_MIN,
  SCALE_MAX,
  SCALE_MIN,
  type Framing,
  type ID,
  type LookField,
  type Project,
} from '../domain/types';

export interface InspectorActions {
  previewScene: (change: { characterId: ID; field: LookField; value: string }) => void;
  deletePanel: (panelId: ID) => void;
  split: (lineId: ID) => void;
  resolveIssue: (issue: ContinuityIssue) => void;
}

const SOURCE_LABEL: Record<LookSource, string> = {
  override: 'this panel',
  continuity: 'story event',
  scene: 'scene default',
  character: 'character default',
};

/** Numeric input that commits on blur/Enter and rejects invalid values without committing. */
export function NumberField(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onCommit: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(Math.round(props.value * 100) / 100);
  const n = Number(shown);
  const invalid = draft !== null && (shown.trim() === '' || !Number.isFinite(n) || n < props.min || n > props.max);
  const commit = () => {
    if (draft === null) return;
    if (!invalid && n !== props.value) props.onCommit(n);
    setDraft(null);
  };
  return (
    <div className="field">
      <label>{props.label}</label>
      <div className="row">
        <input
          type="number"
          aria-label={props.label}
          value={shown}
          min={props.min}
          max={props.max}
          step={props.step ?? 1}
          aria-invalid={invalid}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') setDraft(null);
          }}
        />
        {invalid && (
          <span className="badge err" role="alert">
            {props.min}–{props.max}
          </span>
        )}
      </div>
    </div>
  );
}

function issuesFor(project: Project, panelId: ID) {
  return evaluateContinuity(project).filter((i) => i.panelId === panelId);
}

function IssueList({ project, panelId, actions }: { project: Project; panelId: ID; actions: InspectorActions }) {
  const issues = issuesFor(project, panelId);
  if (!issues.length) return null;
  const name = (id: ID | null) => (id ? project.characters[id]?.name : 'nobody');
  return (
    <div>
      {issues.map((i) => (
        <div className="issue" key={i.id} role="status">
          <strong>Continuity:</strong>{' '}
          {i.kind === 'outfit'
            ? `${project.characters[i.characterId].name} wears “${i.explicit}” here, but the story says “${i.expected}”.`
            : `${project.scene.propName} is held by ${name(i.explicit)} here, but the story says ${name(i.expected)}.`}
          <div className="row" style={{ marginTop: 6 }}>
            <button className="small" onClick={() => actions.resolveIssue(i)}>
              Resolve…
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

function PacingList({ flags, store, layout, project }: { flags: PacingFlag[]; store: EditorStore; layout: PanelRenderLayout; project: Project }) {
  if (!flags.length) return null;
  const panel = project.panels[layout.panelId];
  return (
    <div>
      {flags.map((f, i) => {
        const bubble = panel.bubbles.find((b) => b.id === f.bubbleIds[0]);
        return (
          <div className="issue" key={i} role="status">
            <strong>{f.kind === 'overflow' ? 'Lettering overflow' : 'Crowded panel'}:</strong> {f.message}
            <div className="row" style={{ marginTop: 6 }}>
              {bubble && f.kind === 'overflow' && bubble.width < 760 && (
                <button
                  className="small"
                  onClick={() =>
                    store.dispatch({ type: 'setBubble', panelId: panel.id, bubbleId: bubble.id, patch: { width: Math.min(784, bubble.width + 100) } })
                  }
                >
                  Widen bubble to {Math.min(784, bubble.width + 100)}
                </button>
              )}
              {f.kind === 'overflow' && panel.height < PANEL_HEIGHT_MAX && (
                <button
                  className="small"
                  onClick={() => store.dispatch({ type: 'setPanel', panelId: panel.id, patch: { height: Math.min(PANEL_HEIGHT_MAX, panel.height + 150) } })}
                >
                  Make panel {Math.min(PANEL_HEIGHT_MAX, panel.height + 150)} tall
                </button>
              )}
              {f.kind === 'crowded' &&
                (() => {
                  const b2 = panel.bubbles.find((b) => b.id === f.bubbleIds[1]);
                  const l1 = layout.bubbles.find((b) => b.bubbleId === f.bubbleIds[0]);
                  if (!b2 || !l1) return null;
                  const y = Math.round(l1.y + l1.h + 16);
                  return (
                    <button className="small" onClick={() => store.dispatch({ type: 'setBubble', panelId: panel.id, bubbleId: b2.id, patch: { y } })}>
                      Move second bubble to y={y}
                    </button>
                  );
                })()}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function LookControl(props: {
  store: EditorStore;
  project: Project;
  panelId: ID;
  r: ResolvedInstance;
  field: LookField;
  actions: InspectorActions;
}) {
  const { store, project, panelId, r, field, actions } = props;
  const [pending, setPending] = useState<string | null>(null);
  const c = r.character;
  const options = field === 'outfit' ? c.variants.outfits : field === 'pose' ? c.variants.poses : c.variants.expressions;
  const source = r.sources[field];
  const set = (value: string | undefined) =>
    store.dispatch({ type: 'setLookOverride', panelId, instanceId: r.instance.id, field, value });
  const sceneValue = project.scene.defaultLooks[c.id]?.[field] ?? c.defaultLook[field];
  return (
    <div>
      <div className="field">
        <label htmlFor={`look-${field}`} style={{ textTransform: 'capitalize' }}>
          {field}
        </label>
        <div className="row">
          <select
            id={`look-${field}`}
            value={pending ?? r.look[field]}
            onChange={(e) => {
              if (field === 'outfit') setPending(e.target.value);
              else set(e.target.value);
            }}
          >
            {options.map((o) => {
              const ok = isLookAvailable(c, { ...r.look, [field]: o });
              return (
                <option key={o} value={o} disabled={!ok} title={ok ? undefined : 'No artwork for this combination'}>
                  {o}
                  {ok ? '' : ' (no artwork)'}
                </option>
              );
            })}
          </select>
          <span className={`badge ${source}`} title={`Value comes from: ${SOURCE_LABEL[source]}`}>
            {SOURCE_LABEL[source]}
          </span>
        </div>
      </div>
      {pending !== null && (
        <div className="scope-choice" role="group" aria-label="Choose where the outfit change applies">
          <div style={{ marginBottom: 6 }}>
            Change {c.name}'s outfit to “{pending}” in:
          </div>
          <div className="row">
            <button
              className="small primary"
              onClick={() => {
                set(pending);
                setPending(null);
              }}
            >
              This panel
            </button>
            <button
              className="small"
              onClick={() => {
                actions.previewScene({ characterId: c.id, field, value: pending });
                setPending(null);
              }}
            >
              Scene default…
            </button>
            <button className="small" onClick={() => setPending(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      <div className="row" style={{ marginLeft: 96, marginTop: -4, marginBottom: 8 }}>
        {source === 'override' && (
          <button className="link small" onClick={() => set(undefined)}>
            Use scene value
          </button>
        )}
        {field !== 'outfit' && r.look[field] !== sceneValue && (
          <button className="link small" onClick={() => actions.previewScene({ characterId: c.id, field, value: r.look[field] })}>
            Make “{r.look[field]}” the scene default…
          </button>
        )}
      </div>
    </div>
  );
}

export function Inspector({
  store,
  layout,
  flags,
  actions,
}: {
  store: EditorStore;
  layout: PanelRenderLayout | undefined;
  flags: PacingFlag[];
  actions: InspectorActions;
}) {
  const project = useEditor(store, (s) => s.project);
  const panelId = useEditor(store, (s) => s.panelId);
  const selection = useEditor(store, (s) => s.selection);
  if (!panelId || !project.panels[panelId] || !layout)
    return <p className="muted">Select a panel to direct it.</p>;
  const resolved = resolvePanel(project, panelId);
  const panel = resolved.panel;
  const index = resolved.index;
  const count = project.scene.beatIds.length;

  if (selection?.kind === 'character') {
    const r = resolved.characters.find((c) => c.instance.id === selection.id);
    if (r) {
      const inst = r.instance;
      const setI = (patch: Partial<{ x: number; y: number; scale: number; facing: 'left' | 'right' }>) =>
        store.dispatch({ type: 'setInstance', panelId, instanceId: inst.id, patch });
      return (
        <div>
          <h2>
            {r.character.name} · panel {index + 1}
          </h2>
          {r.artwork.kind === 'unavailable' && <div className="notice error">{r.artwork.reason}</div>}
          {(['expression', 'outfit', 'pose'] as LookField[]).map((f) => (
            <LookControl key={f} store={store} project={project} panelId={panelId} r={r} field={f} actions={actions} />
          ))}
          <div className="field">
            <span className="label">Facing</span>
            <div className="segmented" role="group" aria-label="Facing">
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
          <p className="muted">Tip: arrow keys nudge by 10 (Shift: 1). Positions are in the 800-wide scene, so framing never moves them.</p>
          <IssueList project={project} panelId={panelId} actions={actions} />
          <div className="section row">
            <button className="danger" onClick={() => store.dispatch({ type: 'removeCharacterFromPanel', panelId, instanceId: inst.id })}>
              Remove {r.character.name} from this panel
            </button>
          </div>
        </div>
      );
    }
  }

  if (selection?.kind === 'bubble') {
    const b = panel.bubbles.find((x) => x.id === selection.id);
    const lb = layout.bubbles.find((x) => x.bubbleId === selection.id);
    if (b && lb) {
      const line = project.lines[b.lineId];
      const setB = (patch: Record<string, number>) => store.dispatch({ type: 'setBubble', panelId, bubbleId: b.id, patch });
      return (
        <div>
          <h2>
            Bubble · {line.kind === 'dialogue' ? project.characters[line.speakerId]?.name : ''} · panel {index + 1}
          </h2>
          <label className="muted" htmlFor="bubble-text">
            Text (edits the script line)
          </label>
          <textarea
            id="bubble-text"
            rows={4}
            value={line.text}
            onChange={(e) => store.dispatch({ type: 'editLineText', lineId: line.id, text: e.target.value }, { groupKey: `line:${line.id}` })}
            onBlur={() => store.endTypingGroup()}
          />
          <div style={{ height: 8 }} />
          <NumberField label="X (panel)" value={b.x} min={-100} max={900} onCommit={(x) => setB({ x })} />
          <NumberField label="Y (panel)" value={b.y} min={-100} max={1300} onCommit={(y) => setB({ y })} />
          <NumberField label="Width" value={b.width} min={80} max={800} step={10} onCommit={(width) => setB({ width })} />
          <p className="muted">
            Lettering at {lb.fontSize}px, {lb.lines.length} line{lb.lines.length === 1 ? '' : 's'}.
          </p>
          {lb.overflow && (
            <div className="notice error" role="alert">
              {lb.overflowReason} Export is blocked until this fits.
            </div>
          )}
          <PacingList flags={flags.filter((f) => f.bubbleIds.includes(b.id))} store={store} layout={layout} project={project} />
          <div className="section row">
            <button onClick={() => actions.split(line.id)}>Split line into two bubbles…</button>
          </div>
        </div>
      );
    }
  }

  if (selection?.kind === 'prop') {
    const expected = expectedPropHolder(project, index);
    const name = (id: ID | null) => (id ? project.characters[id]?.name ?? '?' : 'nobody');
    const holderValue = panel.prop.holderOverride === undefined ? 'inherit' : panel.prop.holderOverride ?? 'none';
    return (
      <div>
        <h2>
          {project.scene.propName} · panel {index + 1}
        </h2>
        <div className="field">
          <label htmlFor="prop-visible">Visible</label>
          <input
            id="prop-visible"
            type="checkbox"
            checked={panel.prop.visible}
            onChange={(e) => store.dispatch({ type: 'setProp', panelId, patch: { visible: e.target.checked } })}
          />
        </div>
        <div className="field">
          <label htmlFor="prop-holder">Held by</label>
          <select
            id="prop-holder"
            value={holderValue}
            onChange={(e) => {
              const v = e.target.value;
              store.dispatch({ type: 'setProp', panelId, holder: v === 'inherit' ? 'inherit' : v === 'none' ? null : v });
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
        {resolved.propHolder && !resolved.propDrawn && panel.prop.visible && (
          <p className="muted">{name(resolved.propHolder)} is off-screen in this panel, so the letter is not drawn. That is not a contradiction.</p>
        )}
        {resolved.propHolder === null && (
          <>
            <NumberField label="X (scene)" value={panel.prop.x} min={POSITION_MIN} max={POSITION_MAX} onCommit={(x) => store.dispatch({ type: 'setProp', panelId, patch: { x } })} />
            <NumberField label="Y (scene)" value={panel.prop.y} min={POSITION_MIN} max={POSITION_MAX} onCommit={(y) => store.dispatch({ type: 'setProp', panelId, patch: { y } })} />
          </>
        )}
        <NumberField label="Scale" value={panel.prop.scale} min={SCALE_MIN} max={SCALE_MAX} step={0.05} onCommit={(scale) => store.dispatch({ type: 'setProp', panelId, patch: { scale } })} />
        <IssueList project={project} panelId={panelId} actions={actions} />
      </div>
    );
  }

  // Panel controls
  const missingChars = Object.values(project.characters).filter((c) => !panel.characters.some((i) => i.characterId === c.id));
  const backgrounds = Object.values(project.assets).filter((a) => a.role === 'background');
  const props = Object.values(project.assets).filter((a) => a.role === 'prop');
  return (
    <div>
      <h2>Panel {index + 1} of {count}</h2>
      <IssueList project={project} panelId={panelId} actions={actions} />
      <PacingList flags={flags} store={store} layout={layout} project={project} />
      <div className="field">
        <span className="label">Framing</span>
        <div className="segmented" role="group" aria-label="Framing">
          {(['wide', 'medium', 'close'] as Framing[]).map((f) => (
            <button key={f} aria-pressed={panel.framing === f} onClick={() => store.dispatch({ type: 'setPanel', panelId, patch: { framing: f } })}>
              {f === 'close' ? 'close-up' : f}
            </button>
          ))}
        </div>
      </div>
      <NumberField label="Height" value={panel.height} min={PANEL_HEIGHT_MIN} max={PANEL_HEIGHT_MAX} step={10} onCommit={(height) => store.dispatch({ type: 'setPanel', panelId, patch: { height } })} />
      <NumberField label="Gap after" value={panel.gap} min={GAP_MIN} max={GAP_MAX} step={4} onCommit={(gap) => store.dispatch({ type: 'setPanel', panelId, patch: { gap } })} />
      <div className="row" style={{ marginBottom: 8 }}>
        <button disabled={index === 0} onClick={() => store.dispatch({ type: 'movePanel', panelId, toIndex: index - 1 })} aria-label="Move panel up">
          ↑ Move up
        </button>
        <button disabled={index === count - 1} onClick={() => store.dispatch({ type: 'movePanel', panelId, toIndex: index + 1 })} aria-label="Move panel down">
          ↓ Move down
        </button>
      </div>
      <div className="row">
        <button
          disabled={count >= MAX_PANELS}
          onClick={() => {
            const r = store.dispatch({ type: 'duplicatePanel', panelId });
            if (r.ok) store.selectPanel(r.project.beats[r.project.scene.beatIds[index + 1]].panelId);
          }}
        >
          Duplicate
        </button>
        <button
          disabled={count >= MAX_PANELS}
          onClick={() => {
            const r = store.dispatch({ type: 'insertBeat', index: index + 1 });
            if (r.ok) store.selectPanel(r.project.beats[r.project.scene.beatIds[index + 1]].panelId);
          }}
        >
          Insert silent panel after
        </button>
        <button className="danger" onClick={() => actions.deletePanel(panelId)}>
          Delete…
        </button>
      </div>
      <div className="section">
        <h2>In this panel</h2>
        <div className="stack">
          {resolved.characters.map((c) => (
            <button key={c.instance.id} onClick={() => store.select({ kind: 'character', id: c.instance.id })}>
              {c.character.name}: {c.look.expression}, {c.look.outfit}
            </button>
          ))}
          <button onClick={() => store.select({ kind: 'prop' })}>
            {project.scene.propName}: {resolved.propHolder ? `held by ${project.characters[resolved.propHolder]?.name}` : 'unheld'}
            {panel.prop.visible ? '' : ' (hidden)'}
          </button>
          {panel.bubbles.map((b, i) => (
            <button key={b.id} onClick={() => store.select({ kind: 'bubble', id: b.id })} className="truncate" style={{ textAlign: 'left' }}>
              Bubble {i + 1}: {project.lines[b.lineId].text}
            </button>
          ))}
          {missingChars.map((c) => (
            <button key={c.id} onClick={() => store.dispatch({ type: 'addCharacterToPanel', panelId, characterId: c.id })}>
              + Add {c.name}
            </button>
          ))}
        </div>
      </div>
      <div className="section">
        <h2>Scene</h2>
        <div className="field">
          <label htmlFor="scene-bg">Background</label>
          <select
            id="scene-bg"
            value={project.scene.backgroundAsset ?? ''}
            onChange={(e) => store.dispatch({ type: 'setScene', patch: { backgroundAsset: e.target.value || null } })}
          >
            <option value="">None</option>
            {backgrounds.map((a) => (
              <option key={a.hash} value={a.hash}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="scene-prop">Prop art</label>
          <select
            id="scene-prop"
            value={project.scene.propAsset ?? ''}
            onChange={(e) => store.dispatch({ type: 'setScene', patch: { propAsset: e.target.value || null } })}
          >
            <option value="">None</option>
            {props.map((a) => (
              <option key={a.hash} value={a.hash}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="scene-holder">Letter starts with</label>
          <select
            id="scene-holder"
            value={project.scene.initialPropHolder ?? ''}
            onChange={(e) => store.dispatch({ type: 'setScene', patch: { initialPropHolder: e.target.value || null } })}
          >
            {Object.values(project.characters).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="">Nobody</option>
          </select>
        </div>
        {Object.values(project.characters).map((c) => {
          const look = { ...c.defaultLook, ...project.scene.defaultLooks[c.id] };
          return (
            <div className="field" key={c.id}>
              <label htmlFor={`scene-outfit-${c.id}`} className="truncate" title={c.name}>
                {c.name} outfit
              </label>
              <select
                id={`scene-outfit-${c.id}`}
                value={look.outfit}
                onChange={(e) => actions.previewScene({ characterId: c.id, field: 'outfit', value: e.target.value })}
              >
                {c.variants.outfits.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export { issuesFor };
