import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { AiKind, JobStatus } from '../src/ai/protocol.ts';

export interface JobRow {
  id: string;
  session_id: string;
  idem_key: string;
  operation: string;
  kind: AiKind;
  status: JobStatus;
  created_at: number;
  expires_at: number;
  error: string | null;
  reserved_cents: number;
  result_path: string | null;
  result_meta: string | null;
  ambiguous: number;
}

export const utcDay = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);

export class Store {
  readonly db: DatabaseSync;
  readonly resultsDir: string;
  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.resultsDir = join(dataDir, 'results');
    mkdirSync(this.resultsDir, { recursive: true });
    this.db = new DatabaseSync(join(dataDir, 'panelcraft-ai.sqlite'));
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, ip_hash TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS challenges (id TEXT PRIMARY KEY, ip_hash TEXT NOT NULL, created_at INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS usage (session_id TEXT NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (session_id, day, kind));
      CREATE TABLE IF NOT EXISTS ip_sessions (ip_hash TEXT NOT NULL, day TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (ip_hash, day));
      CREATE TABLE IF NOT EXISTS spend (day TEXT PRIMARY KEY, reserved_cents INTEGER NOT NULL DEFAULT 0, spent_cents INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY, session_id TEXT NOT NULL, idem_key TEXT NOT NULL, operation TEXT NOT NULL, kind TEXT NOT NULL,
        status TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, error TEXT,
        reserved_cents INTEGER NOT NULL, result_path TEXT, result_meta TEXT, ambiguous INTEGER NOT NULL DEFAULT 0,
        UNIQUE (session_id, idem_key)
      );
      CREATE INDEX IF NOT EXISTS jobs_expiry ON jobs (expires_at);
    `);
  }

  /** Run `f` inside an immediate (write-locked) transaction. */
  tx<T>(f: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const r = f();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  get killSwitch(): boolean {
    return (this.db.prepare('SELECT value FROM settings WHERE key = ?').get('kill_switch') as { value: string } | undefined)?.value === '1';
  }
  setKillSwitch(on: boolean) {
    this.db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('kill_switch', on ? '1' : '0');
  }

  usage(sessionId: string, kind: AiKind, day = utcDay()): number {
    return (this.db.prepare('SELECT count FROM usage WHERE session_id = ? AND day = ? AND kind = ?').get(sessionId, day, kind) as { count: number } | undefined)?.count ?? 0;
  }

  spendToday(day = utcDay()): { reserved: number; spent: number } {
    const r = this.db.prepare('SELECT reserved_cents, spent_cents FROM spend WHERE day = ?').get(day) as { reserved_cents: number; spent_cents: number } | undefined;
    return { reserved: r?.reserved_cents ?? 0, spent: r?.spent_cents ?? 0 };
  }
  spendLifetime(): number {
    const r = this.db.prepare('SELECT COALESCE(SUM(reserved_cents + spent_cents), 0) AS t FROM spend').get() as { t: number };
    return r.t;
  }

  job(id: string): JobRow | undefined {
    return this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as JobRow | undefined;
  }
  jobByKey(sessionId: string, key: string): JobRow | undefined {
    return this.db.prepare('SELECT * FROM jobs WHERE session_id = ? AND idem_key = ?').get(sessionId, key) as JobRow | undefined;
  }

  setJob(id: string, patch: Partial<Pick<JobRow, 'status' | 'error' | 'result_path' | 'result_meta' | 'ambiguous'>>) {
    const keys = Object.keys(patch) as (keyof typeof patch)[];
    if (!keys.length) return;
    this.db.prepare(`UPDATE jobs SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => patch[k] as never), id);
  }

  /** Move a job's reservation to spent (billable or possibly billable). */
  settle(id: string) {
    this.tx(() => {
      const j = this.job(id);
      if (!j || j.reserved_cents === 0) return;
      const day = utcDay(j.created_at);
      this.db.prepare('UPDATE spend SET reserved_cents = reserved_cents - ?, spent_cents = spent_cents + ? WHERE day = ?').run(j.reserved_cents, j.reserved_cents, day);
      this.db.prepare('UPDATE jobs SET reserved_cents = 0 WHERE id = ?').run(id);
    });
  }

  /** Release a job's reservation and its quota use (definitely not billed). */
  release(id: string) {
    this.tx(() => {
      const j = this.job(id);
      if (!j || j.reserved_cents === 0) return;
      const day = utcDay(j.created_at);
      this.db.prepare('UPDATE spend SET reserved_cents = reserved_cents - ? WHERE day = ?').run(j.reserved_cents, day);
      this.db.prepare('UPDATE usage SET count = MAX(0, count - 1) WHERE session_id = ? AND day = ? AND kind = ?').run(j.session_id, day, j.kind);
      this.db.prepare('UPDATE jobs SET reserved_cents = 0 WHERE id = ?').run(id);
    });
  }

  expired(now = Date.now()): JobRow[] {
    return this.db.prepare('SELECT * FROM jobs WHERE expires_at <= ? AND (result_path IS NOT NULL OR result_meta IS NOT NULL OR status IN (\'queued\', \'running\', \'succeeded\'))').all(now) as unknown as JobRow[];
  }

  close() {
    this.db.close();
  }
}
