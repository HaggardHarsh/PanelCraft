import { MessageCircle, Type, Zap } from 'lucide-react';
import type { EditorStore } from '../app/store';
import { newId, type Command } from '../domain/commands';
import { BUILTIN_STYLES, DEFAULT_STYLE_FOR, FONTS } from '../domain/defaults';
import { findLayerWhere } from '../domain/layers';
import type { Bubble, BubbleKind, ID, LetterStyle, Project } from '../domain/types';
import { buildRenderPlan } from '../render/plan';
import { metrics } from '../render/service';

/** What the author can add from the Draw workspace. Dialogue needs a speaker; captions and SFX don't. */
export type LetterKind = 'caption' | 'speech' | 'sfx';

export const LETTER_KINDS: { kind: LetterKind; label: string; hint: string; icon: typeof Type }[] = [
  { kind: 'caption', label: 'Caption', hint: 'Narration box', icon: Type },
  { kind: 'speech', label: 'Speech balloon', hint: 'A character speaks', icon: MessageCircle },
  { kind: 'sfx', label: 'Sound effect', hint: 'Big lettering, no box', icon: Zap },
];

const PLACEHOLDER: Record<LetterKind, string> = { caption: 'Caption text', speech: 'Speech', sfx: 'BOOM!' };

const letteringLayerOf = (project: Project, panelId: ID, bubbleId: ID) =>
  findLayerWhere(project.panels[panelId].layers, (l) => l.kind === 'lettering' && l.bubbleId === bubbleId);

/** Select a balloon's lettering layer and open its text for typing on the canvas. */
export function editLettering(store: EditorStore, panelId: ID, bubbleId: ID) {
  const layer = letteringLayerOf(store.project, panelId, bubbleId);
  if (!layer) return;
  if (store.getState().panelId !== panelId) store.selectPanel(panelId);
  store.selectLayer(layer.id);
  // Typing happens on the panel canvas, so leave the page overview.
  store.set({ letterEdit: bubbleId, ...(store.project.output.format === 'paged' ? { drawView: 'panel' as const } : {}) });
}

/**
 * Add a caption, speech balloon or sound effect to a panel as one undo step, then start typing in it.
 * Speech uses a speaker in the panel (or the cast); with no cast yet a stand-in "Speaker" is created.
 */
export async function addLettering(store: EditorStore, panelId: ID, kind: LetterKind, place?: { x: number; y: number }) {
  const project = store.project;
  const panel = project.panels[panelId];
  if (!panel) return;
  const cmds: Command[] = [];
  let speakerId: ID | undefined;
  if (kind === 'speech') {
    speakerId = panel.characters[0]?.characterId ?? Object.keys(project.characters)[0];
    if (!speakerId) {
      try {
        const [{ buildCharacter }, { standInDesign }] = await Promise.all([import('../assets/library'), import('../assets/art/cast')]);
        const built = await buildCharacter(standInDesign(0), { name: 'Speaker', notes: 'Stand-in speaker created for a speech balloon. Rename or replace the art from the Cast panel.', traits: [], outfit: 'stand-in' });
        built.blobs.forEach((b, h) => store.assets.add(h, b));
        cmds.push(...built.commands);
        speakerId = built.characterId;
      } catch (e) {
        store.toast(e instanceof Error ? e.message : String(e), 'error');
        return;
      }
    }
  }
  const width = kind === 'sfx' ? 260 : kind === 'caption' ? 340 : 260;
  let at = place;
  if (!at) {
    // Below the lowest existing text, so a new box never lands on top of another.
    const laid = buildRenderPlan(project, panelId, metrics()).bubbles;
    const bottom = laid.reduce((m, b) => Math.max(m, b.y + b.h), 0);
    const y = laid.length && bottom + 90 < panel.height ? bottom + 16 : 16;
    at = { x: (kind === 'speech' ? 420 : kind === 'sfx' ? 520 : 16) + width / 2, y: y + 30 };
  }
  const placed = { x: Math.round(Math.max(0, Math.min(800 - width, at.x - width / 2))), y: Math.round(Math.max(0, at.y - 30)), width };
  cmds.push({
    type: 'addLine',
    beatId: panel.beatId,
    line: kind === 'speech' ? { kind: 'dialogue', speakerId: speakerId!, text: PLACEHOLDER.speech } : { kind, text: PLACEHOLDER[kind] },
    place: placed,
  });
  const label = { caption: 'Add caption', speech: 'Add speech balloon', sfx: 'Add sound effect' }[kind];
  const before = new Set(panel.bubbles.map((b) => b.id));
  const r = store.dispatch(cmds.length > 1 ? { type: 'batch', label, commands: cmds } : cmds[0]);
  if (!r.ok) return store.toast(r.error, 'error');
  const added = r.project.panels[panelId].bubbles.find((b) => !before.has(b.id));
  if (added) editLettering(store, panelId, added.id);
}

// ---------- Design ----------

type Look = { name: string; patch: Partial<LetterStyle> };

/** One-click looks per lettering kind; each is a patch on the balloon's style. */
const LOOKS: Record<'caption' | 'balloon' | 'sfx', Look[]> = {
  caption: [
    { name: 'Yellow box', patch: { fill: '#fff3c4', outline: '#1d1a24', color: '#1d1a24', radius: 2, border: 3 } },
    { name: 'White box', patch: { fill: '#ffffff', outline: '#1d1a24', color: '#1d1a24', radius: 2, border: 3 } },
    { name: 'Dark box', patch: { fill: '#1d1a24', outline: '#1d1a24', color: '#ffffff', radius: 2, border: 3 } },
    { name: 'Rounded', patch: { fill: '#ffffff', outline: '#1d1a24', color: '#1d1a24', radius: 16, border: 2 } },
    { name: 'No box', patch: { fill: '#ffffff00', color: '#1d1a24', border: 0 } },
  ],
  balloon: [
    { name: 'Classic', patch: { fill: '#ffffff', outline: '#1d1a24', color: '#1d1a24', radius: 22, border: 3 } },
    { name: 'Soft box', patch: { fill: '#ffffff', outline: '#1d1a24', color: '#1d1a24', radius: 10, border: 3 } },
    { name: 'Square', patch: { fill: '#ffffff', outline: '#1d1a24', color: '#1d1a24', radius: 0, border: 3 } },
    { name: 'Dark', patch: { fill: '#1d1a24', outline: '#1d1a24', color: '#ffffff', radius: 22, border: 3 } },
    { name: 'No outline', patch: { fill: '#ffffff', color: '#1d1a24', radius: 22, border: 0 } },
  ],
  sfx: [
    { name: 'Red', patch: { color: '#d6402c', outline: '#1d1a24' } },
    { name: 'Yellow', patch: { color: '#ffd23f', outline: '#1d1a24' } },
    { name: 'Black', patch: { color: '#1d1a24', outline: '#ffffff' } },
    { name: 'White', patch: { color: '#ffffff', outline: '#1d1a24' } },
  ],
};

const FONT_CHOICES = [
  { value: FONTS.lettering, label: 'Comic Neue (classic lettering)' },
  { value: FONTS.hand, label: 'Patrick Hand (handwritten)' },
  { value: FONTS.display, label: 'Bangers (bold display)' },
];

const styleOf = (p: Project, b: Bubble) => p.styles[b.styleId ?? DEFAULT_STYLE_FOR[b.kind]] ?? BUILTIN_STYLES[DEFAULT_STYLE_FOR[b.kind]];

/** Balloons in the whole comic that resolve to a style. */
export function styleUsers(p: Project, styleId: ID): number {
  let n = 0;
  for (const panel of Object.values(p.panels)) for (const b of panel.bubbles) if ((b.styleId ?? DEFAULT_STYLE_FOR[b.kind]) === styleId) n++;
  return n;
}

const hasBox = (s: LetterStyle) => !/^#[0-9a-f]{6}00$/i.test(s.fill);

/**
 * Change how one balloon looks. Shared or built-in styles are copied first so other balloons keep
 * their look, unless `everywhere` is set. One command either way.
 */
function applyDesign(store: EditorStore, panelId: ID, bubble: Bubble, patch: Partial<LetterStyle>, everywhere: boolean, groupKey?: string) {
  const p = store.project;
  const style = styleOf(p, bubble);
  const own = !(style.id in BUILTIN_STYLES) && styleUsers(p, style.id) <= 1;
  if (everywhere || own) {
    store.dispatch({ type: 'upsertStyle', style: { ...style, ...patch } }, groupKey ? { groupKey } : {});
    return;
  }
  const base = style.name.replace(/ \d+$/, '');
  const taken = new Set(Object.values(p.styles).map((s) => s.name));
  let n = 2;
  while (taken.has(`${base} ${n}`)) n++;
  const copy: LetterStyle = { ...style, ...patch, id: newId('style'), name: `${base} ${n}`.slice(0, 80) };
  store.dispatch(
    { type: 'batch', label: 'Change lettering design', commands: [{ type: 'upsertStyle', style: copy }, { type: 'setBubble', panelId, bubbleId: bubble.id, patch: { styleId: copy.id } }] },
    groupKey ? { groupKey } : {},
  );
}

/** Visual design controls for the selected balloon: looks, font, colours, box and outline. */
export function LetteringDesign({ store, project, panelId, bubble, everywhere, setEverywhere }: { store: EditorStore; project: Project; panelId: ID; bubble: Bubble; everywhere: boolean; setEverywhere: (v: boolean) => void }) {
  const s = styleOf(project, bubble);
  const users = styleUsers(project, s.id);
  const set = (patch: Partial<LetterStyle>, field?: string) => applyDesign(store, panelId, bubble, patch, everywhere, field ? `design:${bubble.id}:${field}` : undefined);
  const group = bubble.kind === 'caption' ? 'caption' : bubble.kind === 'sfx' ? 'sfx' : 'balloon';
  const boxed = bubble.kind !== 'sfx';
  const radiusDefault = bubble.kind === 'caption' ? 2 : 22;
  return (
    <div className="lettering-design">
      <div className="look-row" role="group" aria-label="Looks">
        {LOOKS[group].map((look) => {
          const v = { ...s, ...look.patch };
          return (
            <button
              key={look.name}
              className="look-chip"
              title={look.name}
              aria-label={`${look.name} look`}
              onClick={() => set(look.patch)}
            >
              <span
                className="look-swatch"
                style={{
                  background: group === 'sfx' ? 'var(--panel-2)' : hasBox(v) ? v.fill : 'transparent',
                  borderColor: group === 'sfx' || (v.border ?? 3) === 0 ? 'transparent' : v.outline,
                  borderRadius: group === 'sfx' ? 4 : Math.min(10, (v.radius ?? radiusDefault) / 2),
                  color: v.color,
                  fontFamily: `"${v.font}"`,
                  WebkitTextStroke: group === 'sfx' ? `1px ${v.outline}` : undefined,
                }}
              >
                Aa
              </span>
              <span className="look-name">{look.name}</span>
            </button>
          );
        })}
      </div>

      <div className="field">
        <label htmlFor="letter-font">Font</label>
        <select id="letter-font" value={s.font} onChange={(e) => set({ font: e.target.value })}>
          {FONT_CHOICES.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="letter-size">Size</label>
        <div className="row nowrap">
          <input id="letter-size" type="range" min={10} max={bubble.kind === 'sfx' ? 140 : 60} value={Math.min(s.size, bubble.kind === 'sfx' ? 140 : 60)} onChange={(e) => set({ size: Number(e.target.value) }, 'size')} aria-label="Text size" />
          <span className="faint small">{s.size}</span>
        </div>
      </div>
      <div className="field">
        <span className="label">Text</span>
        <div className="row nowrap letter-toggles">
          <button className="btn sm icon" aria-pressed={s.weight >= 700} title="Bold" aria-label="Bold" onClick={() => set({ weight: s.weight >= 700 ? 400 : 700 })}>
            <b>B</b>
          </button>
          <button className="btn sm icon" aria-pressed={s.italic} title="Italic" aria-label="Italic" onClick={() => set({ italic: !s.italic })}>
            <i>I</i>
          </button>
          <button className="btn sm icon" aria-pressed={s.uppercase} title="All caps" aria-label="All caps" onClick={() => set({ uppercase: !s.uppercase })}>
            AA
          </button>
          <label className="color-pick" title="Text colour">
            <input type="color" aria-label="Text colour" value={s.color.slice(0, 7)} onChange={(e) => set({ color: e.target.value }, 'color')} />
          </label>
        </div>
      </div>
      {boxed && (
        <>
          <div className="field">
            <span className="label">Box</span>
            <div className="row nowrap">
              <label className="row small">
                <input type="checkbox" aria-label="Show box" checked={hasBox(s)} onChange={(e) => set({ fill: e.target.checked ? '#ffffff' : '#ffffff00' })} /> Fill
              </label>
              {hasBox(s) && (
                <label className="color-pick" title="Box colour">
                  <input type="color" aria-label="Box colour" value={s.fill.slice(0, 7)} onChange={(e) => set({ fill: e.target.value }, 'fill')} />
                </label>
              )}
            </div>
          </div>
          <div className="field">
            <label htmlFor="letter-border">Outline</label>
            <div className="row nowrap">
              <input id="letter-border" type="range" min={0} max={10} value={s.border ?? (bubble.kind === 'shout' ? 4 : 3)} onChange={(e) => set({ border: Number(e.target.value) }, 'border')} aria-label="Outline width" />
              <label className="color-pick" title="Outline colour">
                <input type="color" aria-label="Outline colour" value={s.outline.slice(0, 7)} onChange={(e) => set({ outline: e.target.value }, 'outline')} />
              </label>
            </div>
          </div>
          {(bubble.kind === 'caption' || bubble.kind === 'speech' || bubble.kind === 'whisper') && (
            <div className="field">
              <label htmlFor="letter-radius">Corners</label>
              <div className="row nowrap">
                <input id="letter-radius" type="range" min={0} max={40} value={s.radius ?? radiusDefault} onChange={(e) => set({ radius: Number(e.target.value) }, 'radius')} aria-label="Corner roundness" />
                <span className="faint small">{(s.radius ?? radiusDefault) === 0 ? 'square' : s.radius ?? radiusDefault}</span>
              </div>
            </div>
          )}
        </>
      )}
      {bubble.kind === 'sfx' && (
        <div className="field">
          <span className="label">Outline</span>
          <label className="color-pick" title="Letter outline colour">
            <input type="color" aria-label="Outline colour" value={s.outline.slice(0, 7)} onChange={(e) => set({ outline: e.target.value }, 'outline')} />
          </label>
        </div>
      )}
      <label className="row small apply-all">
        <input type="checkbox" checked={everywhere} onChange={(e) => setEverywhere(e.target.checked)} />
        Apply to every {s.name.toLowerCase()} using this style{users > 1 ? ` (${users})` : ''}
      </label>
    </div>
  );
}

/** Kinds offered for a dialogue balloon (the line stays dialogue). */
export const DIALOGUE_KINDS: BubbleKind[] = ['speech', 'thought', 'whisper', 'shout'];

/** "Text in this panel": every caption, balloon and SFX, plus buttons to add more. */
export function PanelLettering({ store, project, panelId }: { store: EditorStore; project: Project; panelId: ID }) {
  const panel = project.panels[panelId];
  const label = (b: Bubble) => {
    const line = project.lines[b.lineId];
    const who = line?.kind === 'dialogue' ? project.characters[line.speakerId]?.name : null;
    return { kind: b.kind === 'caption' ? 'Caption' : b.kind === 'sfx' ? 'SFX' : (who ?? 'Balloon'), text: line?.text || '(empty)' };
  };
  return (
    <div className="section">
      <div className="section-title">Text in this panel</div>
      {panel.bubbles.length ? (
        <ul className="letter-list">
          {panel.bubbles.map((b) => {
            const l = label(b);
            return (
              <li key={b.id}>
                <button className="letter-item" onClick={() => editLettering(store, panelId, b.id)} title="Edit this text">
                  <span className="letter-kind">{l.kind}</span>
                  <span className="truncate">{l.text}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="faint small" style={{ marginTop: 0 }}>
          No captions or balloons yet.
        </p>
      )}
      <div className="letter-add" role="group" aria-label="Add text">
        {LETTER_KINDS.map(({ kind, label: name, icon: Icon }) => (
          <button key={kind} className="btn sm" onClick={() => void addLettering(store, panelId, kind)}>
            <Icon size={13} aria-hidden="true" /> {kind === 'speech' ? 'Speech' : name === 'Sound effect' ? 'SFX' : name}
          </button>
        ))}
      </div>
    </div>
  );
}
