import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { ai, idempotencyKey } from '../ai/client';
import type { StoryPanel } from '../ai/protocol';
import type { EditorStore } from '../app/store';
import type { Command, NewLine } from '../domain/commands';
import type { ID } from '../domain/types';
import { Modal } from './common';
import { CapabilityBanner, useCapabilities } from './variation';

interface Draft {
  excerpt: string;
  panels: StoryPanel[];
  mapping: Record<string, ID>;
}
const savedDraft = z.object({
  excerpt: z.string().max(20000),
  panels: z
    .array(
      z.object({
        source: z.string().min(1),
        setting: z.string(),
        direction: z.string(),
        caption: z.string(),
        framing: z.enum(['wide', 'medium', 'close']),
        cast: z.array(z.string()),
        dialogue: z.array(z.object({ speaker: z.string(), text: z.string() })),
      }),
    )
    .max(48),
  mapping: z.record(z.string(), z.string()),
});
const empty: Draft = { excerpt: '', panels: [], mapping: {} };

export function NovelDialog({
  store,
  sceneId,
  onClose,
  onStaged,
}: {
  store: EditorStore;
  sceneId: ID;
  onClose: () => void;
  onStaged: () => void;
}) {
  const key = 'panelcraft.novel.' + store.project.id + '.' + sceneId;
  const [draft, setDraft] = useState<Draft>(() => {
    try {
      const parsed = savedDraft.safeParse(JSON.parse(localStorage.getItem(key) || 'null'));
      if (!parsed.success) return empty;
      const { excerpt, panels } = parsed.data;
      return panels.every((p) => excerpt.includes(p.source)) ? parsed.data : { ...empty, excerpt };
    } catch {
      return empty;
    }
  });
  const [index, setIndex] = useState(0);
  const [editingExcerpt, setEditingExcerpt] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  const { report, error: serviceError } = useCapabilities();
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(draft));
    } catch {
      setError('Browser storage is full. Keep this review open until you create the panels.');
    }
  }, [key, draft]);
  const { excerpt, panels, mapping } = draft;
  const panel = editingExcerpt ? undefined : panels[index];
  const characters = Object.values(store.project.characters);
  const names = [
    ...new Set(panels.flatMap((p) => [...p.cast, ...p.dialogue.map((l) => l.speaker.trim())]).filter(Boolean)),
  ];
  const update = (patch: Partial<StoryPanel>) =>
    setDraft({ ...draft, panels: panels.map((p, i) => (i === index ? { ...p, ...patch } : p)) });
  const replace = (next: StoryPanel[], i: number) => {
    setIndex(Math.max(0, Math.min(i, next.length - 1)));
    setDraft({ ...draft, panels: next });
  };
  const work = async (label: string, fn: (signal: AbortSignal) => Promise<void>) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(label);
    setError('');
    try {
      await fn(controller.signal);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : String(e));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy('');
    }
  };
  const adapt = () =>
    work('Adapting excerpt…', async (signal) => {
      const job = await ai.createJob(
        { operation: 'novel.adapt', excerpt, cast: characters.map((c) => c.name) },
        idempotencyKey(),
        signal,
      );
      const done = await ai.wait(job.id, signal);
      if (done.result?.kind !== 'storyboard')
        throw new Error(done.error || 'Adaptation did not finish. Your excerpt is saved.');
      if (!signal.aborted) {
        setIndex(0);
        setEditingExcerpt(false);
        setDraft({ ...draft, panels: done.result.panels });
      }
    });
  const findCast = (name: string) =>
    Object.hasOwn(mapping, name)
      ? (characters.find((c) => c.id === mapping[name])?.id ?? '')
      : (characters.find((c) => c.name.toLowerCase() === name.toLowerCase())?.id ?? '');
  const stage = () =>
    work('Creating panels…', async (signal) => {
      const ids = new Map<string, ID>();
      const commands: Command[] = [];
      const { buildCharacter } = await import('../assets/library');
      const { standInDesign } = await import('../assets/art/cast');
      for (const name of names) {
        const existing = findCast(name);
        if (existing) {
          ids.set(name, existing);
          continue;
        }
        if (signal.aborted) return;
        const built = await buildCharacter(standInDesign(characters.length + ids.size), {
          name,
          notes: '',
          traits: [],
          outfit: 'stand-in',
        });
        built.blobs.forEach((blob, hash) => store.assets.add(hash, blob));
        commands.push(...built.commands);
        ids.set(name, built.characterId);
      }
      if (signal.aborted) return;
      commands.push({
        type: 'stageStoryboard',
        sceneId,
        excerpt,
        panels: panels.map((p) => {
          const lines: NewLine[] = [];
          if (p.direction.trim()) lines.push({ kind: 'direction', text: p.direction });
          if (p.caption.trim()) lines.push({ kind: 'caption', text: p.caption });
          for (const l of p.dialogue)
            lines.push({ kind: 'dialogue', speakerId: ids.get(l.speaker.trim())!, text: l.text });
          return {
            ...p,
            lines,
            stage: [...new Set([...p.cast, ...p.dialogue.map((l) => l.speaker.trim())].map((n) => ids.get(n)!))],
          };
        }),
      });
      const at = store.project.scenes[sceneId].beatIds.length;
      const result = store.dispatch({ type: 'batch', label: 'Create storyboard panels', commands });
      if (!result.ok) throw new Error(result.error);
      const first = result.project.scenes[sceneId].beatIds[at];
      store.selectPanel(result.project.beats[first].panelId);
      store.set({ workspace: 'draw', drawView: 'panel' });
      try {
        localStorage.removeItem(key);
      } catch {
        // The panels are already staged even if browser storage has become unavailable.
      }
      onStaged();
    });
  const unresolved = panels.some((p) => p.dialogue.some((l) => !l.speaker.trim() || !l.text.trim()));
  const pos = panel ? excerpt.indexOf(panel.source) : -1;
  function merge() {
    if (!panel) return;
    const other = panels[index + 1];
    const start = Math.min(pos, excerpt.indexOf(other.source));
    const end = Math.max(pos + panel.source.length, excerpt.indexOf(other.source) + other.source.length);
    const merged = {
      ...panel,
      source: excerpt.slice(start, end),
      cast: [...new Set([...panel.cast, ...other.cast])],
      dialogue: [...panel.dialogue, ...other.dialogue],
      caption: [panel.caption, other.caption].filter(Boolean).join(' '),
      direction: [panel.direction, other.direction].filter(Boolean).join(' '),
      setting: [...new Set([panel.setting, other.setting])].filter(Boolean).join('; '),
    };
    replace([...panels.slice(0, index), merged, ...panels.slice(index + 2)], index);
  }
  function move(delta: number) {
    const next = [...panels];
    [next[index], next[index + delta]] = [next[index + delta], next[index]];
    replace(next, index + delta);
  }
  return (
    <Modal
      title={panel ? 'Review storyboard' : 'Adapt a novel excerpt'}
      size="wide"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Save and close
          </button>
          {panel ? (
            <button className="btn primary" disabled={!!busy || unresolved} onClick={stage}>
              Create panels
            </button>
          ) : (
            <button
              className="btn primary"
              disabled={!!busy || !excerpt.trim() || !report?.enabled || !report.capabilities['novel.adapt']?.available}
              onClick={adapt}
            >
              Adapt excerpt
            </button>
          )}
        </>
      }
    >
      {busy && <p role="status">{busy}</p>}
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {!panel ? (
        <div className="stack">
          <CapabilityBanner report={report} error={serviceError} need="novel.adapt" />
          <label htmlFor="novel-excerpt">Novel excerpt</label>
          <textarea
            id="novel-excerpt"
            rows={9}
            maxLength={20000}
            value={excerpt}
            disabled={!!busy}
            onChange={(e) => setDraft({ ...draft, excerpt: e.target.value, panels: [] })}
          />
          {!!panels.length && (
            <button className="btn" onClick={() => setEditingExcerpt(false)}>
              Resume storyboard review
            </button>
          )}
          {editingExcerpt && !!panels.length && <small>Editing the passage starts a new storyboard.</small>}
          <small>Adapt excerpt sends this passage and your cast names to the text provider.</small>
        </div>
      ) : (
        <fieldset className="story-review grid2" disabled={!!busy}>
          <section className="stack">
            <strong>Source passage</strong>
            <p style={{ whiteSpace: 'pre-wrap', maxHeight: '35vh', overflow: 'auto' }}>
              {excerpt.slice(0, pos)}
              <mark>{panel.source}</mark>
              {excerpt.slice(pos + panel.source.length)}
            </p>
            <button className="btn" onClick={() => setEditingExcerpt(true)}>
              Return to excerpt
            </button>
            {names.map((n) => (
              <label key={n}>
                {n}
                <select
                  aria-label={'Cast for ' + n}
                  value={findCast(n)}
                  onChange={(e) => setDraft({ ...draft, mapping: { ...mapping, [n]: e.target.value } })}
                >
                  <option value="">Create stand-in</option>
                  {characters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </section>
          <section className="stack">
            <label>
              Review panel{' '}
              <select value={index} onChange={(e) => setIndex(+e.target.value)}>
                {panels.map((_, i) => (
                  <option key={i} value={i}>
                    {i + 1} of {panels.length}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Setting
              <textarea
                rows={2}
                value={panel.setting}
                maxLength={4000}
                onChange={(e) => update({ setting: e.target.value })}
              />
            </label>
            <label>
              Visual direction
              <textarea
                rows={2}
                value={panel.direction}
                maxLength={4000}
                onChange={(e) => update({ direction: e.target.value })}
              />
            </label>
            <label>
              Framing
              <select
                value={panel.framing}
                onChange={(e) => update({ framing: e.target.value as StoryPanel['framing'] })}
              >
                {['wide', 'medium', 'close'].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              Characters present (one per line)
              <textarea
                key={index + ':' + panel.source}
                defaultValue={panel.cast.join('\n')}
                onBlur={(e) =>
                  update({
                    cast: e.target.value
                      .split('\n')
                      .map((n) => n.trim().slice(0, 80))
                      .filter(Boolean),
                  })
                }
              />
            </label>
            <label>
              Caption
              <input value={panel.caption} maxLength={4000} onChange={(e) => update({ caption: e.target.value })} />
            </label>
            {panel.dialogue.map((l, i) => (
              <div className="card stack" key={i}>
                <label>
                  Speaker
                  <input
                    placeholder="Choose a speaker"
                    maxLength={80}
                    list="story-names"
                    value={l.speaker}
                    onChange={(e) =>
                      update({
                        dialogue: panel.dialogue.map((v, j) => (j === i ? { ...v, speaker: e.target.value } : v)),
                      })
                    }
                  />
                </label>
                <label>
                  Dialogue
                  <textarea
                    maxLength={4000}
                    value={l.text}
                    onChange={(e) =>
                      update({ dialogue: panel.dialogue.map((v, j) => (j === i ? { ...v, text: e.target.value } : v)) })
                    }
                  />
                </label>
                <button
                  className="btn sm"
                  onClick={() => update({ dialogue: panel.dialogue.filter((_, j) => j !== i) })}
                >
                  Remove line
                </button>
              </div>
            ))}
            <datalist id="story-names">
              {[...new Set([...names, ...characters.map((c) => c.name)])].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </datalist>
            <button
              className="btn"
              onClick={() => update({ dialogue: [...panel.dialogue, { speaker: '', text: '' }] })}
            >
              Add dialogue
            </button>
            <div className="row">
              <button className="btn sm" disabled={!index} onClick={() => move(-1)}>
                Earlier
              </button>
              <button className="btn sm" disabled={index === panels.length - 1} onClick={() => move(1)}>
                Later
              </button>
              <button
                className="btn sm"
                disabled={panels.length >= 48}
                onClick={() => {
                  const cut = Math.ceil(panel.dialogue.length / 2);
                  replace(
                    [
                      ...panels.slice(0, index),
                      { ...panel, dialogue: panel.dialogue.slice(0, cut) },
                      { ...panel, caption: '', direction: '', dialogue: panel.dialogue.slice(cut) },
                      ...panels.slice(index + 1),
                    ],
                    index + 1,
                  );
                }}
              >
                Split panel
              </button>
              <button className="btn sm" disabled={index === panels.length - 1} onClick={merge}>
                Merge with next
              </button>
              <button
                className="btn sm"
                onClick={() =>
                  replace(
                    panels.filter((_, i) => i !== index),
                    index,
                  )
                }
              >
                Remove panel
              </button>
            </div>
            {unresolved && <small>Assign a speaker and text to each dialogue line before staging.</small>}
          </section>
        </fieldset>
      )}
    </Modal>
  );
}
