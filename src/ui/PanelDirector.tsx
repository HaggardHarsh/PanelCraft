import { useEditor, type EditorStore } from '../app/store';
import { newId } from '../domain/commands';
import { findLayerWhere, paintLayer } from '../domain/layers';
import type { ID, Layer } from '../domain/types';
import { resolveInstance } from '../domain/resolve';
import { useCapabilities } from './variation';

interface Props {
  store: EditorStore;
  onAdapt: () => void;
  onImport: () => void;
  onInspect: () => void;
  onLibrary: (query: string) => void;
  onGenerate: (prompt: string) => void;
  onKit: (target: { characterId: ID; instanceId: ID }) => void;
  onArt: (characterId: ID, instanceId: ID, source: 'crop' | 'import') => void;
  onVariation: (characterId: ID, instanceId: ID) => void;
  onDraft: (id: ID) => void;
}

export function PanelDirector({
  store,
  onAdapt,
  onImport,
  onLibrary,
  onGenerate,
  onKit,
  onArt,
  onVariation,
  onDraft,
  onInspect,
}: Props) {
  const project = useEditor(store, (s) => s.project);
  const id = useEditor(store, (s) => s.panelId);
  const { report, error } = useCapabilities();
  const panel = id && project.panels[id];
  if (!panel)
    return (
      <div className="section">
        <button className="btn primary" onClick={onAdapt}>
          Adapt a novel excerpt
        </button>
      </div>
    );
  const beat = project.beats[panel.beatId];
  const brief = beat.adaptation;
  const focus = (predicate: (l: Layer) => boolean) => {
    const layer = findLayerWhere(panel.layers, predicate);
    if (layer) store.selectLayer(layer.id);
  };
  function draw() {
    if (!panel) return;
    const layer = paintLayer(newId('ly'), 'Setting artwork');
    const index = panel.layers.findIndex((l) => l.kind === 'background') + 1;
    if (store.dispatch({ type: 'addLayer', panelId: panel.id, index, layer }).ok) {
      store.selectLayer(layer.id);
      store.setTool({ tool: 'brush' });
    }
  }
  return (
    <div className="panel-director stack">
      {brief && (
        <details>
          <summary>Source passage</summary>
          <p>{brief.source}</p>
        </details>
      )}
      <section>
        <h3>Setting</h3>
        {brief?.setting && <p>{brief.setting}</p>}
        <div className="row">
          <button className="btn sm" onClick={draw}>
            Draw
          </button>
          <button className="btn sm" onClick={onImport}>
            Import
          </button>
          <button className="btn sm" onClick={() => onLibrary(brief?.setting ?? '')}>
            Library
          </button>
          <button
            className="btn sm"
            disabled={!report?.enabled || !report.capabilities['image.generate']?.available}
            title={report?.capabilities['image.generate']?.note}
            onClick={() => onGenerate(brief?.setting ?? '')}
          >
            Generate
          </button>
        </div>
        {((report && !report.capabilities['image.generate']?.available) || error) && (
          <p className="small muted">Image generation is unavailable on this server.</p>
        )}
        <button
          className="link"
          onClick={() => {
            store.selectBackground(panel.id);
            onInspect();
          }}
        >
          Edit panel background
        </button>
      </section>
      <section>
        <h3>Cast</h3>
        {brief?.direction && <p>{brief.direction}</p>}
        {panel.characters.map((inst) => {
          const c = project.characters[inst.characterId];
          const look = resolveInstance(project, inst, panel.id).look;
          const inspect = () => {
            focus((l) => l.kind === 'character' && l.instanceId === inst.id);
            onInspect();
          };
          return (
            <div className="card stack" key={inst.id}>
              <strong>{c.name}</strong>
              <small>{[look.expression, look.pose, look.view].join(' · ')}</small>
              <button className="btn sm" onClick={inspect}>
                Expression, pose and facing
              </button>
              <div className="row">
                <button className="btn sm" onClick={() => onArt(c.id, inst.id, 'import')}>
                  Import art
                </button>
                <button className="btn sm" onClick={() => onArt(c.id, inst.id, 'crop')}>
                  Use drawn art
                </button>
                <button className="btn sm" onClick={() => onKit({ characterId: c.id, instanceId: inst.id })}>
                  Choose library art
                </button>
                <button
                  className="btn sm"
                  disabled={!report?.enabled || !report.capabilities['character.variation']?.available}
                  title={report?.capabilities['character.variation']?.note}
                  onClick={() => onVariation(c.id, inst.id)}
                >
                  Create variation
                </button>
              </div>
            </div>
          );
        })}
        {Object.values(project.drafts)
          .filter((d) => d.target?.panelId === panel.id && d.status !== 'discarded')
          .map((d) => (
            <button key={d.id} className="btn sm" onClick={() => onDraft(d.id)}>
              Review character draft · {d.status}
            </button>
          ))}
      </section>
      <section>
        <h3>Dialogue</h3>
        {beat.lineIds.map((id) => {
          const l = project.lines[id];
          if (l.kind === 'direction') return null;
          const bubble = panel.bubbles.find((b) => b.lineId === id);
          return (
            <label key={id}>
              {l.kind === 'dialogue' ? project.characters[l.speakerId].name : l.kind}
              <textarea
                aria-label={'Panel line for ' + (l.kind === 'dialogue' ? project.characters[l.speakerId].name : l.kind)}
                rows={2}
                value={l.text}
                onFocus={() => focus((a) => a.kind === 'lettering' && a.bubbleId === bubble?.id)}
                maxLength={4000}
                onChange={(e) => store.dispatch({ type: 'editLineText', lineId: id, text: e.target.value })}
              />
            </label>
          );
        })}
      </section>
      <button className="btn" onClick={onAdapt}>
        Adapt another excerpt
      </button>
    </div>
  );
}
