import type { NewLine } from '../domain/commands';
import type { ID, Project } from '../domain/types';

export const MAX_DIALOGUE_PER_BEAT = 2;

export type PreviewLine =
  | { kind: 'dialogue'; speaker: string; text: string }
  | { kind: 'direction'; text: string }
  | { kind: 'unclassified'; text: string };

export interface ImportPreview {
  beats: { lines: PreviewLine[] }[];
  /** Distinct speaker names in order of first appearance. */
  speakers: string[];
}

export function classifyLine(raw: string): PreviewLine {
  const t = raw.trim();
  if (t.startsWith('[') && t.endsWith(']') && t.slice(1, -1).trim()) return { kind: 'direction', text: t.slice(1, -1).trim() };
  const c = t.indexOf(':');
  if (c > 0) {
    const speaker = t.slice(0, c).trim();
    const text = t.slice(c + 1).trim();
    if (speaker && text) return { kind: 'dialogue', speaker, text };
  }
  return { kind: 'unclassified', text: t };
}

/** Split a group so each proposed beat holds at most two dialogue lines. */
function splitGroup(lines: PreviewLine[]): PreviewLine[][] {
  const out: PreviewLine[][] = [[]];
  let count = 0;
  for (const l of lines) {
    if (l.kind === 'dialogue') {
      if (count === MAX_DIALOGUE_PER_BEAT) {
        out.push([]);
        count = 0;
      }
      count++;
    }
    out[out.length - 1].push(l);
  }
  return out;
}

export function parseScript(text: string): ImportPreview {
  const groups: PreviewLine[][] = [];
  let cur: PreviewLine[] = [];
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (!raw.trim()) {
      if (cur.length) groups.push(cur);
      cur = [];
    } else cur.push(classifyLine(raw));
  }
  if (cur.length) groups.push(cur);
  const beats = groups.flatMap(splitGroup).map((lines) => ({ lines }));
  const speakers: string[] = [];
  for (const b of beats)
    for (const l of b.lines) if (l.kind === 'dialogue' && !speakers.includes(l.speaker)) speakers.push(l.speaker);
  return { beats, speakers };
}

/** Map speaker names to cast members by case-insensitive name. */
export function autoMapSpeakers(preview: ImportPreview, project: Project): Record<string, ID> {
  const map: Record<string, ID> = {};
  for (const s of preview.speakers) {
    const c = Object.values(project.characters).find((x) => x.name.toLowerCase() === s.toLowerCase());
    if (c) map[s] = c.id;
  }
  return map;
}

export function unresolvedCount(preview: ImportPreview, map: Record<string, ID>): number {
  let n = 0;
  for (const b of preview.beats)
    for (const l of b.lines) if (l.kind === 'unclassified' || (l.kind === 'dialogue' && !map[l.speaker])) n++;
  return n;
}

export function previewToBeats(preview: ImportPreview, map: Record<string, ID>): NewLine[][] {
  return preview.beats.map((b) =>
    b.lines.map((l): NewLine => {
      if (l.kind === 'dialogue') return { kind: 'dialogue', speakerId: map[l.speaker], text: l.text };
      if (l.kind === 'direction') return { kind: 'direction', text: l.text };
      throw new Error('Unclassified lines must be resolved before import.');
    }),
  );
}

/** Format the scene as readable plain text in the import format. */
export function printScript(p: Project): string {
  return p.scene.beatIds
    .map((bid) =>
      p.beats[bid].lineIds
        .map((lid) => {
          const l = p.lines[lid];
          return l.kind === 'dialogue' ? `${p.characters[l.speakerId]?.name ?? 'Unknown'}: ${l.text}` : `[${l.text}]`;
        })
        .join('\n'),
    )
    .filter((s) => s.length > 0)
    .join('\n\n');
}

export function printPreview(preview: ImportPreview): string {
  return preview.beats
    .map((b) =>
      b.lines
        .map((l) => (l.kind === 'dialogue' ? `${l.speaker}: ${l.text}` : l.kind === 'direction' ? `[${l.text}]` : l.text))
        .join('\n'),
    )
    .join('\n\n');
}

export const SAMPLE_SCRIPT = `[Wide shot. An abandoned railway station.]
Mira: You said you never received my letter.
Arun: I was trying to protect you.

[Close-up on the letter.]
Mira: Then why are you holding it?`;
