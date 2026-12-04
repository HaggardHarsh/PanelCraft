import type { CapabilityReport, JobRequest, JobView } from './protocol';

const TOKEN_KEY = 'panelcraft.ai.session';
const BASE = '/api/ai';

export class AiError extends Error {
  constructor(
    message: string,
    readonly status = 0,
    readonly code = '',
  ) {
    super(message);
  }
}

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const fallback =
      res.status === 404 || res.status === 502 || res.status === 503 || res.status === 504
        ? 'AI is not set up on this site, so this feature is unavailable. Writing, drawing, lettering and publishing work without it.'
        : `The AI service answered ${res.status}.`;
    throw new AiError((body as { error?: string }).error ?? fallback, res.status, (body as { code?: string }).code ?? '');
  }
  return body as T;
}

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

function leadingZeroBits(b: Uint8Array) {
  let n = 0;
  for (const byte of b) {
    if (byte === 0) {
      n += 8;
      continue;
    }
    n += Math.clz32(byte) - 24;
    break;
  }
  return n;
}

/** Proof-of-work abuse challenge: find a nonce so sha256(challenge:nonce) has `bits` leading zero bits. */
export async function solveChallenge(challenge: string, bits: number, signal?: AbortSignal): Promise<string> {
  for (let i = 0; ; i++) {
    if (signal?.aborted) throw new AiError('Cancelled.');
    if (leadingZeroBits(await sha256(`${challenge}:${i}`)) >= bits) return String(i);
    if (i % 2000 === 0) await new Promise((r) => setTimeout(r, 0));
  }
}

export class AiClient {
  private token: string | null = localStorage.getItem(TOKEN_KEY);

  private headers(extra: Record<string, string> = {}) {
    return { 'Content-Type': 'application/json', ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}), ...extra };
  }

  async capabilities(): Promise<CapabilityReport> {
    try {
      return await json<CapabilityReport>(await fetch(`${BASE}/capabilities`, { headers: this.headers() }));
    } catch (e) {
      if (e instanceof AiError) throw e;
      throw new AiError('The AI service is not reachable. Manual drawing and editing keep working.');
    }
  }

  async ensureSession(signal?: AbortSignal): Promise<void> {
    if (this.token) return;
    const ch = await json<{ challenge: string; bits: number }>(await fetch(`${BASE}/session/challenge`, { method: 'POST', headers: this.headers() }));
    const nonce = await solveChallenge(ch.challenge, ch.bits, signal);
    const s = await json<{ token: string }>(await fetch(`${BASE}/session`, { method: 'POST', headers: this.headers(), body: JSON.stringify({ challenge: ch.challenge, nonce }) }));
    this.token = s.token;
    localStorage.setItem(TOKEN_KEY, s.token);
  }

  private async withSession<T>(f: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    await this.ensureSession(signal);
    try {
      return await f();
    } catch (e) {
      if (e instanceof AiError && e.status === 401) {
        this.token = null;
        localStorage.removeItem(TOKEN_KEY);
        await this.ensureSession(signal);
        return f();
      }
      throw e;
    }
  }

  /** Create a job. The idempotency key makes a duplicate submit return the same job instead of a second billable request. */
  createJob(req: JobRequest, idempotencyKey: string, signal?: AbortSignal): Promise<JobView> {
    return this.withSession(async () => json<JobView>(await fetch(`${BASE}/jobs`, { method: 'POST', headers: this.headers({ 'Idempotency-Key': idempotencyKey }), body: JSON.stringify(req), signal })), signal);
  }

  async job(id: string): Promise<JobView> {
    let res: Response;
    try {
      res = await fetch(`${BASE}/jobs/${encodeURIComponent(id)}`, { headers: this.headers() });
    } catch {
      throw new Error('offline');
    }
    return json<JobView>(res);
  }

  async cancel(id: string): Promise<JobView> {
    return json<JobView>(await fetch(`${BASE}/jobs/${encodeURIComponent(id)}/cancel`, { method: 'POST', headers: this.headers() }));
  }

  async result(id: string, index = 0): Promise<Blob> {
    const res = await fetch(`${BASE}/jobs/${encodeURIComponent(id)}/result${index ? `?index=${index}` : ''}`, { headers: this.headers() });
    if (!res.ok) throw new AiError(`The result is no longer available (${res.status}).`, res.status);
    return res.blob();
  }
  /** Every image a finished job returned (the first one alone from older services). */
  async results(job: JobView): Promise<Blob[]> {
    const n = job.result?.kind === 'image' ? Math.max(1, job.result.count ?? 1) : 1;
    const out: Blob[] = [];
    for (let i = 0; i < n; i++) {
      try {
        out.push(await this.result(job.id, i));
      } catch (e) {
        if (i === 0) throw e;
      }
    }
    return out;
  }

  /** Poll until the job finishes. Never resubmits. */
  async wait(id: string, signal?: AbortSignal, onUpdate?: (j: JobView) => void): Promise<JobView> {
    let delay = 800;
    for (;;) {
      if (signal?.aborted) {
        await this.cancel(id).catch(() => {});
        throw new AiError('Cancelled.');
      }
      let j: JobView;
      try {
        j = await this.job(id);
      } catch (e) {
        // Status polls are free: back off when throttled or briefly unreachable instead of failing the draft.
        if ((e instanceof AiError && (e.status === 429 || e.status >= 500)) || !(e instanceof AiError)) {
          await new Promise((r) => setTimeout(r, 5000));
          continue;
        }
        throw e;
      }
      onUpdate?.(j);
      if (j.status !== 'queued' && j.status !== 'running') return j;
      await new Promise((r) => setTimeout(r, delay));
      delay = Math.min(4000, delay * 1.4);
    }
  }
}

export const ai = new AiClient();

export function idempotencyKey(): string {
  return crypto.randomUUID();
}
