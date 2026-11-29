import { Check, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ai, idempotencyKey } from '../ai/client';
import { SCRIPT_SYSTEM_PROMPT, type CapabilityReport, type ScriptSuggestion } from '../ai/protocol';
import { useEditor, type EditorStore } from '../app/store';
import type { Command } from '../domain/commands';
import { GAP_MAX, GAP_MIN, type Framing, type ID, type Project } from '../domain/types';
import { CapabilityBanner } from './variation';
import { Modal } from './common';

/** The exact excerpt sent: selected beats numbered from 1. */
export function excerptFor(p: Project, beatIds: ID[]): string {
  return beatIds
    .map((bid, i) => {
      const lines = p.beats[bid].lineIds.map((lid) => {
        const l = p.lines[lid];
        if (l.kind === 'dialogue') return `${p.characters[l.speakerId]?.name ?? 'Unknown'}: ${l.text}`;
        if (l.kind === 'caption') return `CAPTION: ${l.text}`;
        if (l.kind === 'sfx') return `SFX: ${l.text}`;
        return `[${l.text}]`;
      });
      return `Beat ${i + 1} (${p.panels[p.beats[bid].panelId].framing} shot)\n${lines.join('\n') || '(silent)'}`;
    })
    .join('\n\n');
}

/** Turn a suggestion into a command against the beats it references; null when it no longer applies. */
export function suggestionCommand(p: Project, beatIds: ID[], s: ScriptSuggestion): Command | null {
  const bid = beatIds[s.beat - 1];
  const beat = bid ? p.beats[bid] : null;
  if (!beat) return null;
  const panelId = beat.panelId;
  if (s.change === 'dialogue') {
    const dialogue = beat.lineIds.filter((l) => p.lines[l].kind !== 'direction');
    const lid = dialogue[(s.line ?? 1) - 1];
    return lid ? { type: 'editLineText', lineId: lid, text: s.value } : null;
  }
  if (s.change === 'split') {
    const at = Number(s.value);
    return at > 0 && at < beat.lineIds.length ? { type: 'splitBeat', beatId: bid, atLine: at } : null;
  }
  if (s.change === 'framing') {
    const f = s.value.trim().toLowerCase().replace('close-up', 'close') as Framing;
    return ['wide', 'medium', 'close'].includes(f) ? { type: 'setPanel', panelId, patch: { framing: f } } : null;
  }
  if (s.change === 'spacing') {
    const g = Math.round(Number(s.value));
    return g >= GAP_MIN && g <= GAP_MAX ? { type: 'setPanel', panelId, patch: { gap: g } } : null;
  }
  if (s.change === 'expression') {
    const [name, expr] = s.value.split(':').map((x) => x.trim());
    const c = Object.values(p.characters).find((x) => x.name.toLowerCase() === name?.toLowerCase());
    const inst = c && p.panels[panelId].characters.find((i) => i.characterId === c.id);
    return inst && expr ? { type: 'setLookOverride', panelId, instanceId: inst.id, field: 'expression', value: expr } : null;
  }
  return null;
}

export function ScriptSuggestDialog({ store, onClose }: { store: EditorStore; onClose: () => void }) {
  const project = useEditor(store, (s) => s.project);
  const sceneId = useEditor(store, (s) => s.sceneId);
  const scene = project.scenes[sceneId];
  const [picked, setPicked] = useState<ID[]>(() => scene.beatIds.slice(0, 6));
  const [instruction, setInstruction] = useState('Tighten the dialogue and improve pacing.');
  const [report, setReport] = useState<CapabilityReport | null>(null);
  const [capErr, setCapErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<{ base: number; beatIds: ID[]; suggestions: ScriptSuggestion[] } | null>(null);
  const [accepted, setAccepted] = useState<number[]>([]);
  useEffect(() => {
    ai.capabilities().then(setReport, (e) => setCapErr(e instanceof Error ? e.message : String(e)));
  }, []);
  const ordered = scene.beatIds.filter((b) => picked.includes(b));
  const excerpt = useMemo(() => excerptFor(project, ordered), [project, ordered]);
  const available = !!report?.enabled && !!report.capabilities['script.suggest']?.available;
  const stale = result && result.base !== project.revision;

  const send = async () => {
    setBusy(true);
    setErr(null);
    try {
      const job = await ai.createJob({ operation: 'script.suggest', instruction, excerpt }, idempotencyKey());
      const done = await ai.wait(job.id);
      if (done.status !== 'succeeded' || done.result?.kind !== 'text') throw new Error(done.error ?? `The request ${done.status}.`);
      setResult({ base: project.revision, beatIds: ordered, suggestions: done.result.suggestions });
      setAccepted([]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const apply = () => {
    if (!result || stale) return;
    const cmds = accepted.map((i) => suggestionCommand(project, result.beatIds, result.suggestions[i])).filter((c): c is Command => !!c);
    if (!cmds.length) return;
    if (store.dispatch({ type: 'batch', label: `Apply ${cmds.length} script suggestion${cmds.length === 1 ? '' : 's'}`, commands: cmds }).ok) onClose();
  };
  return (
    <Modal title={<span className="row"><Sparkles size={15} /> Script suggestions</span>} onClose={onClose} size="wide">
      <CapabilityBanner report={report} error={capErr} need="script.suggest" />
      {err && <div className="notice error">{err}</div>}
      {!result ? (
        <div className="grid2">
          <div className="stack">
            <strong className="small">Beats to send from “{scene.title}”</strong>
            {scene.beatIds.map((b, i) => (
              <label key={b} className="row small">
                <input type="checkbox" checked={picked.includes(b)} onChange={(e) => setPicked(e.target.checked ? [...picked, b] : picked.filter((x) => x !== b))} /> Panel {i + 1}: {project.beats[b].lineIds.map((l) => project.lines[l].text).join(' / ').slice(0, 70) || '(silent)'}
              </label>
            ))}
            <label className="muted small" htmlFor="sg-instr">
              What should change?
            </label>
            <textarea id="sg-instr" rows={2} value={instruction} onChange={(e) => setInstruction(e.target.value)} />
          </div>
          <div className="stack">
            <strong className="small">Exactly what will be sent</strong>
            <pre className="card" style={{ whiteSpace: 'pre-wrap', fontSize: 11, maxHeight: 360, overflow: 'auto', margin: 0 }}>{`${SCRIPT_SYSTEM_PROMPT}\n\nInstruction: ${instruction}\n\n${excerpt}`}</pre>
            <button className="btn primary" disabled={!available || busy || !ordered.length} onClick={send}>
              {busy ? 'Waiting…' : 'Send excerpt'}
            </button>
          </div>
        </div>
      ) : (
        <div className="stack">
          {stale && <div className="notice">The script changed since these suggestions were made. They can no longer be applied; ask again.</div>}
          {result.suggestions.length === 0 && <p className="faint">No suggestions.</p>}
          {result.suggestions.map((s, i) => {
            const cmd = suggestionCommand(project, result.beatIds, s);
            return (
              <label key={i} className="card row nowrap" style={{ alignItems: 'flex-start', opacity: cmd ? 1 : 0.5 }}>
                <input type="checkbox" disabled={!cmd || !!stale} checked={accepted.includes(i)} onChange={(e) => setAccepted(e.target.checked ? [...accepted, i] : accepted.filter((x) => x !== i))} />
                <span className="stack" style={{ gap: 2 }}>
                  <strong className="small">
                    Panel {s.beat}: {s.change}
                    {s.line ? `, line ${s.line}` : ''} → {s.value}
                  </strong>
                  <span className="muted small">{s.explanation}</span>
                  {!cmd && <span className="chip warn">no longer applies</span>}
                </span>
              </label>
            );
          })}
          <div className="row">
            <button className="btn" onClick={() => setResult(null)}>
              Back
            </button>
            <span className="spacer" />
            <button className="btn primary" disabled={!accepted.length || !!stale} onClick={apply}>
              <Check size={13} /> Apply {accepted.length} as one undo step
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
