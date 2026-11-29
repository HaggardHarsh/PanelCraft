import type { Project } from '../domain/types';

/**
 * Synchronous crash/reload safety net. IndexedDB writes started during `beforeunload`/`pagehide`
 * are not guaranteed to finish, so the latest unsaved document is also written to localStorage
 * synchronously. `loadProject` prefers it only when it was taken on top of the stored version
 * (same save token) and is newer.
 */
export interface RecoverySnapshot {
  /** Save token of the stored version this snapshot builds on (null for a never-saved project). */
  token: string | null;
  revision: number;
  at: number;
  doc: Project;
}

const PREFIX = 'panelcraft.recovery.';

export function writeRecovery(project: Project, token: string | null): boolean {
  try {
    const snap: RecoverySnapshot = { token, revision: project.revision, at: Date.now(), doc: project };
    localStorage.setItem(PREFIX + project.id, JSON.stringify(snap));
    return true;
  } catch {
    // Quota exceeded or storage disabled: the caller asks the author before leaving.
    return false;
  }
}

export function readRecovery(projectId: string): RecoverySnapshot | null {
  try {
    const raw = localStorage.getItem(PREFIX + projectId);
    if (!raw) return null;
    const snap = JSON.parse(raw) as RecoverySnapshot;
    if (typeof snap?.revision !== 'number' || !snap.doc || (snap.token !== null && typeof snap.token !== 'string')) return null;
    return snap;
  } catch {
    return null;
  }
}

export function clearRecovery(projectId: string) {
  try {
    localStorage.removeItem(PREFIX + projectId);
  } catch {
    // Nothing to clear.
  }
}

/** Project IDs with a pending recovery snapshot. */
export function recoveryIds(): string[] {
  const ids: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(PREFIX)) ids.push(k.slice(PREFIX.length));
    }
  } catch {
    // Storage unavailable.
  }
  return ids;
}
