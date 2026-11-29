import type { NewLine } from '../domain/commands';
import type { ID, Project } from '../domain/types';

export const MAX_DIALOGUE_PER_BEAT = 2;

export type PreviewLine =
  | { kind: 'dialogue'; speaker: string; text: string }
  | { kind: 'direction' | 'caption' | 'sfx'; text: string }
  | { kind: 'unclassified'; text: string };

export interface ImportPreview {
  beats: { lines: PreviewLine[] }[];
  /** Distinct speaker names in order of first appearance. */
  speakers: string[];
}

const SPECIAL: Record<string, 'caption' | 'sfx'> = { CAPTION: 'caption', SFX: 'sfx', NARRATOR: 'caption' };

export function classifyLine(raw: string): PreviewLine {
  const t = raw.trim();
  if (t.startsWith('[') && t.endsWith(']') && t.slice(1, -1).trim()) return { kind: 'direction', text: t.slice(1, -1).trim() };
  const c = t.indexOf(':');
  if (c > 0) {
    const speaker = t.slice(0, c).trim();
    const text = t.slice(c + 1).trim();
    if (speaker && text) {
      const special = SPECIAL[speaker.toUpperCase()];
      if (special) return { kind: special, text };
      return { kind: 'dialogue', speaker, text };
    }
  }
  return { kind: 'unclassified', text: t };
}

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

/** Blank lines separate beats; lines starting with `#` (chapter/scene headings) are ignored. */
export function parseScript(text: string): ImportPreview {
  const groups: PreviewLine[][] = [];
  let cur: PreviewLine[] = [];
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (!raw.trim() || raw.trim().startsWith('#')) {
      if (cur.length) groups.push(cur);
      cur = [];
    } else cur.push(classifyLine(raw));
  }
  if (cur.length) groups.push(cur);
  const beats = groups.flatMap(splitGroup).map((lines) => ({ lines }));
  const speakers: string[] = [];
  for (const b of beats) for (const l of b.lines) if (l.kind === 'dialogue' && !speakers.includes(l.speaker)) speakers.push(l.speaker);
  return { beats, speakers };
}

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
  for (const b of preview.beats) for (const l of b.lines) if (l.kind === 'unclassified' || (l.kind === 'dialogue' && !map[l.speaker])) n++;
  return n;
}

export function previewToBeats(preview: ImportPreview, map: Record<string, ID>): NewLine[][] {
  return preview.beats.map((b) =>
    b.lines.map((l): NewLine => {
      if (l.kind === 'dialogue') return { kind: 'dialogue', speakerId: map[l.speaker], text: l.text };
      if (l.kind === 'unclassified') throw new Error('Unclassified lines must be resolved before import.');
      return { kind: l.kind, text: l.text };
    }),
  );
}

function lineText(p: Project, lid: ID): string {
  const l = p.lines[lid];
  if (l.kind === 'dialogue') return `${p.characters[l.speakerId]?.name ?? 'Unknown'}: ${l.text}`;
  if (l.kind === 'caption') return `CAPTION: ${l.text}`;
  if (l.kind === 'sfx') return `SFX: ${l.text}`;
  return `[${l.text}]`;
}

/** One scene in the import format (round-trips through parseScript). */
export function printScene(p: Project, sceneId: ID): string {
  return (p.scenes[sceneId]?.beatIds ?? [])
    .map((bid) => p.beats[bid].lineIds.map((lid) => lineText(p, lid)).join('\n'))
    .filter((s) => s.length > 0)
    .join('\n\n');
}

/** Whole project as a readable script with chapter and scene headings. */
export function printScript(p: Project): string {
  const out: string[] = [`# ${p.title}`];
  for (const cid of p.chapterOrder) {
    const ch = p.chapters[cid];
    out.push('', `# ${ch.title}`);
    for (const sid of ch.sceneIds) {
      const body = printScene(p, sid);
      out.push('', `## ${p.scenes[sid].title}`, ...(body ? ['', body] : []));
    }
  }
  return out.join('\n');
}

export function printPreview(preview: ImportPreview): string {
  return preview.beats
    .map((b) =>
      b.lines
        .map((l) => (l.kind === 'dialogue' ? `${l.speaker}: ${l.text}` : l.kind === 'direction' ? `[${l.text}]` : l.kind === 'caption' ? `CAPTION: ${l.text}` : l.kind === 'sfx' ? `SFX: ${l.text}` : l.text))
        .join('\n'),
    )
    .join('\n\n');
}

export const SAMPLE_SCRIPT = `[Wide shot. A school rooftop at sunset.]
Haneul: You came. I wasn't sure you'd read my note.
Jiwoo: I read it. Twice.

[Close-up on the letter.]
Haneul: Then why are you still holding it?`;
