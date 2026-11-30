import type { Project } from '../domain/types';

/**
 * Synchronous crash/reload safety net. IndexedDB writes started during `beforeunload`/`pagehide`
 * are not guaranteed to finish, so the latest unsaved document is also written to localStorage
 * synchronously, together with any artwork storage has not confirmed yet. `loadProject` applies it
 * when it builds on the stored version: the same save token, or a later save from the same editing
 * session (a save that was still running when the page went away).
 */
export interface RecoverySnapshot {
  /** Save token of the stored version this snapshot builds on (null for a never-saved project). */
  token: string | null;
  /** Editing session that took the snapshot; its saves use tokens `${session}.${n}`. */
  session: string;
  revision: number;
  at: number;
  doc: Project;
  /** Artwork not yet confirmed in IndexedDB, base64 encoded. */
  blobs: Record<string, { mime: string; data: string }>;
}

const PREFIX = 'panelcraft.recovery.';

/** Session part of a save token written by `sessionToken`, or null for older tokens. */
export function tokenSession(token: string | null | undefined): string | null {
  if (!token) return null;
  const i = token.lastIndexOf('.');
  return i > 0 ? token.slice(0, i) : null;
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(data: string): Uint8Array {
  const s = atob(data);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function writeRecovery(snap: Omit<RecoverySnapshot, 'at'>): boolean {
  try {
    localStorage.setItem(PREFIX + snap.doc.id, JSON.stringify({ ...snap, at: Date.now() } satisfies RecoverySnapshot));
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
    if (typeof snap?.revision !== 'number' || !snap.doc || typeof snap.session !== 'string' || (snap.token !== null && typeof snap.token !== 'string')) return null;
    return { ...snap, blobs: snap.blobs ?? {} };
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
