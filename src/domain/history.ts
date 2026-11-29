import type { Project } from './types';

export const HISTORY_LIMIT = 50;
/** Typing in one field within this idle interval is grouped into one undo step. */
export const TYPING_GROUP_MS = 1000;

export interface HistoryEntry {
  label: string;
  before: Project;
  after: Project;
  groupKey?: string;
  at: number;
}

export interface History {
  past: HistoryEntry[];
  future: HistoryEntry[];
  /** When set, the next commit with this key may merge into the top entry. */
  openGroup?: string;
}

export const emptyHistory = (): History => ({ past: [], future: [] });

export function record(
  h: History,
  before: Project,
  after: Project,
  label: string,
  groupKey: string | undefined,
  now: number,
): History {
  const top = h.past[h.past.length - 1];
  if (groupKey && top && top.groupKey === groupKey && h.openGroup === groupKey && now - top.at < TYPING_GROUP_MS) {
    const merged = { ...top, after, at: now };
    return { past: [...h.past.slice(0, -1), merged], future: [], openGroup: groupKey };
  }
  const past = [...h.past, { label, before, after, groupKey, at: now }].slice(-HISTORY_LIMIT);
  return { past, future: [], openGroup: groupKey };
}

export function closeGroup(h: History): History {
  return h.openGroup ? { ...h, openGroup: undefined } : h;
}

/** Undo restores content but always advances the revision so stale previews stay stale. */
export function undo(h: History, current: Project): { history: History; project: Project; label: string } | null {
  const entry = h.past[h.past.length - 1];
  if (!entry) return null;
  return {
    history: { past: h.past.slice(0, -1), future: [...h.future, entry] },
    project: { ...entry.before, revision: current.revision + 1 },
    label: entry.label,
  };
}

export function redo(h: History, current: Project): { history: History; project: Project; label: string } | null {
  const entry = h.future[h.future.length - 1];
  if (!entry) return null;
  return {
    history: { past: [...h.past, entry], future: h.future.slice(0, -1) },
    project: { ...entry.after, revision: current.revision + 1 },
    label: entry.label,
  };
}
