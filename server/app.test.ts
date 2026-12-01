import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, type AppHandle } from './app.ts';
import { loadConfig } from './config.ts';
import { encodePng } from './png.ts';
import { AmbiguousError, testProvider, validateImage, validateSuggestions, validateStoryboard, type Provider } from './providers.ts';

let app: AppHandle | null = null;
let dir = '';
afterEach(async () => {
  await app?.close();
  app = null;
  if (dir) rmSync(dir, { recursive: true, force: true });
});

async function start(over: Parameters<typeof loadConfig>[0] = {}, provider?: Provider | null) {
  dir = mkdtempSync(join(tmpdir(), 'pc-ai-'));
  app = createApp(loadConfig({ dataDir: dir, staticDir: null, powBits: 4, text: { provider: 'test', baseUrl: '', apiKey: '', model: 't' }, image: { provider: 'test', baseUrl: '', apiKey: '', model: 'i', size: '1024x1536' }, ...over }), provider);
  await new Promise<void>((r) => app!.server.listen(0, '127.0.0.1', () => r()));
  const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  const session = async () => {
    const ch = (await (await fetch(`${base}/api/ai/session/challenge`, { method: 'POST' })).json()) as { challenge: string; bits: number };
    let nonce = 0;
    for (;;) {
      const d = createHash('sha256').update(`${ch.challenge}:${nonce}`).digest();
      if (d[0] >> (8 - ch.bits) === 0) break;
      nonce++;
    }
    const s = (await (await fetch(`${base}/api/ai/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ challenge: ch.challenge, nonce: String(nonce) }) })).json()) as { token: string };
    return s.token;
  };
  const job = (token: string, body: unknown, key: string = crypto.randomUUID()) => fetch(`${base}/api/ai/jobs`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'Idempotency-Key': key }, body: JSON.stringify(body) });
  const wait = async (token: string, id: string) => {
    for (let i = 0; i < 200; i++) {
      const j = (await (await fetch(`${base}/api/ai/jobs/${id}`, { headers: { Authorization: `Bearer ${token}` } })).json()) as { status: string; error: string | null; ambiguous: boolean };
      if (j.status !== 'queued' && j.status !== 'running') return j;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('timeout');
  };
  return { base, session, job, wait };
}

const png = (w = 32, h = 64) => `data:image/png;base64,${encodePng(w, h, new Uint8Array(w * h * 4).fill(200)).toString('base64')}`;
const variation = { operation: 'character.variation', prompt: 'Draw Kai running.', references: [{ label: 'REFERENCE 1', dataUrl: png() }], poseGuide: null, source: null, mask: null, background: 'transparent' };
const suggest = { operation: 'script.suggest', instruction: 'Tighten.', excerpt: 'Beat 1 (wide shot)\nMira: Hi.\n\nBeat 2 (wide shot)\nArun: Hello.' };

describe('AI service', () => {
  it('requires a solved challenge and a signed session', async () => {
    const s = await start();
    const res = await fetch(`${s.base}/api/ai/jobs`, { method: 'POST', headers: { 'Idempotency-Key': 'abcdefgh' }, body: '{}' });
    expect(res.status).toBe(401);
    const forged = await s.job('not-a.token', suggest);
    expect(forged.status).toBe(401);
    const bad = await fetch(`${s.base}/api/ai/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ challenge: '0'.repeat(32), nonce: '1' }) });
    expect(bad.status).toBe(400);
  });

  it('runs a variation job and serves the image result', async () => {
    const s = await start();
    const t = await s.session();
    const r = await s.job(t, variation);
    expect(r.status).toBe(202);
    const j = (await r.json()) as { id: string };
    expect((await s.wait(t, j.id)).status).toBe('succeeded');
    const img = await fetch(`${s.base}/api/ai/jobs/${j.id}/result`, { headers: { Authorization: `Bearer ${t}` } });
    expect(img.headers.get('content-type')).toBe('image/png');
    expect(validateImage(Buffer.from(await img.arrayBuffer())).width).toBe(256);
  });

  it('duplicate submits with one idempotency key create one job', async () => {
    const s = await start();
    const t = await s.session();
    const [a, b] = await Promise.all([s.job(t, suggest, 'same-key-123'), s.job(t, suggest, 'same-key-123')]);
    const ja = (await a.json()) as { id: string };
    const jb = (await b.json()) as { id: string };
    expect(ja.id).toBe(jb.id);
    const caps = (await (await fetch(`${s.base}/api/ai/capabilities`, { headers: { Authorization: `Bearer ${t}` } })).json()) as { quota: { text: { used: number } } };
    expect(caps.quota.text.used).toBe(1);
  });

  it('enforces the per-session image quota atomically under concurrency', async () => {
    const s = await start();
    const t = await s.session();
    const results = await Promise.all(Array.from({ length: 6 }, () => s.job(t, variation)));
    const codes = results.map((r) => r.status).sort();
    expect(codes.filter((c) => c === 202)).toHaveLength(2);
    expect(codes.filter((c) => c === 429)).toHaveLength(4);
  });

  it('enforces the daily global cap with atomic reservations across sessions', async () => {
    const s = await start({ cost: { textMaxCents: 1, imageMaxCents: 30, dailyCapCents: 60, lifetimeCapCents: 1000 } });
    const tokens = await Promise.all([s.session(), s.session(), s.session()]);
    const results = await Promise.all(tokens.flatMap((t) => [s.job(t, variation), s.job(t, variation)]));
    expect(results.filter((r) => r.status === 202)).toHaveLength(2);
    const body = (await results.find((r) => r.status === 429)!.json()) as { code: string };
    expect(body.code).toBe('daily-cap');
  });

  it('kill switch blocks new jobs and reports AI as off', async () => {
    const s = await start();
    app!.store.setKillSwitch(true);
    const t = await s.session();
    expect((await s.job(t, suggest)).status).toBe(503);
    const caps = (await (await fetch(`${s.base}/api/ai/capabilities`)).json()) as { enabled: boolean };
    expect(caps.enabled).toBe(false);
  });

  it('never retries an ambiguous failure and keeps it counted', async () => {
    let calls = 0;
    const flaky: Provider = { ...testProvider(), async image() {
      calls++;
      throw new AmbiguousError('connection reset');
    } };
    const s = await start({}, flaky);
    const t = await s.session();
    const j = (await (await s.job(t, variation)).json()) as { id: string };
    const done = await s.wait(t, j.id);
    expect(done.status).toBe('failed');
    expect(done.ambiguous).toBe(true);
    expect(calls).toBe(1);
    const caps = (await (await fetch(`${s.base}/api/ai/capabilities`, { headers: { Authorization: `Bearer ${t}` } })).json()) as { quota: { image: { used: number } } };
    expect(caps.quota.image.used).toBe(1);
  });

  it('cancelling a queued job releases its quota; expired results are deleted', async () => {
    const slow: Provider = { ...testProvider(), image: (_r, signal) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new AmbiguousError('aborted')))) };
    const s = await start({ maxConcurrency: 1 }, slow);
    const t = await s.session();
    const a = (await (await s.job(t, variation)).json()) as { id: string };
    const b = (await (await s.job(t, variation)).json()) as { id: string };
    const cancelled = (await (await fetch(`${s.base}/api/ai/jobs/${b.id}/cancel`, { method: 'POST', headers: { Authorization: `Bearer ${t}` } })).json()) as { status: string };
    expect(cancelled.status).toBe('cancelled');
    const caps = (await (await fetch(`${s.base}/api/ai/capabilities`, { headers: { Authorization: `Bearer ${t}` } })).json()) as { quota: { image: { used: number } } };
    expect(caps.quota.image.used).toBe(1);
    app!.store.db.prepare('UPDATE jobs SET expires_at = ? WHERE id = ?').run(Date.now() - 1, a.id);
    app!.sweep();
    expect((await s.wait(t, a.id)).status).toBe('failed');
  });

  it('other sessions cannot read a job', async () => {
    const s = await start();
    const [t1, t2] = await Promise.all([s.session(), s.session()]);
    const j = (await (await s.job(t1, suggest)).json()) as { id: string };
    expect((await fetch(`${s.base}/api/ai/jobs/${j.id}`, { headers: { Authorization: `Bearer ${t2}` } })).status).toBe(404);
  });

  it('rejects oversized and malformed requests', async () => {
    const s = await start({ maxRequestBytes: 2000 });
    const t = await s.session();
    const big = { ...variation, prompt: 'x'.repeat(3000) };
    expect((await s.job(t, big)).status).toBe(413);
    expect((await s.job(t, { operation: 'image.edit' })).status).toBe(400);
  });

  it('validates provider output against the operation', () => {
    expect(() => validateImage(Buffer.from('not an image'))).toThrow();
    expect(validateSuggestions({ suggestions: [{ beat: 1, change: 'framing', value: 'wide', explanation: '' }, { beat: 9, change: 'framing', value: 'wide', explanation: '' }] }, 2)).toHaveLength(1);
    expect(() => validateSuggestions({ suggestions: [{ beat: 1, change: 'delete-everything', value: 'x', explanation: '' }] }, 2)).toThrow();
  });
});

describe('suggestion validation', () => {
  it('repairs absent line numbers and drops invalid items instead of rejecting the reply', () => {
    const out = validateSuggestions({ suggestions: [
      { beat: 1, change: 'framing', line: 0, value: 'wide', explanation: 'x' },
      { beat: '2', change: 'dialogue', line: 1, value: 'Shorter.', explanation: 'y' },
      { beat: 1, change: 'teleport', value: 'z', explanation: '' },
      { beat: 9, change: 'spacing', value: 80, explanation: 'outside the excerpt' },
    ] }, 2);
    expect(out).toEqual([
      { beat: 1, change: 'framing', value: 'wide', explanation: 'x' },
      { beat: 2, change: 'dialogue', line: 1, value: 'Shorter.', explanation: 'y' },
    ]);
  });
});

describe('novel adaptation fidelity', () => {
  const source = 'Jun looked away. “Wait here.”';
  const panel = { source, framing: 'medium', direction: '', setting: '', caption: '', cast: ['Jun'], dialogue: [] };
  it('retains a silent character and leaves ambiguous speech open for review', () => {
    const proposed = { ...panel, dialogue: [{ speaker: '', text: 'Wait here.' }] };
    expect(validateStoryboard({ panels: [proposed] }, source)).toEqual([proposed]);
    expect(validateStoryboard({ panels: [panel] }, source)[0].dialogue).toEqual([]);
  });
  it('recognizes contractions inside single quotes and dialogue dashes', () => {
    for (const quoted of ["'I'll stay.'", "‘I’ll stay.’", '— I’ll stay.', '„I’ll stay.“']) {
      const text = quoted.includes("I'll") ? "I'll stay." : 'I’ll stay.';
      const proposed = { ...panel, source: quoted, dialogue: [{ speaker: '', text }] };
      expect(validateStoryboard({ panels: [proposed] }, quoted)).toEqual([proposed]);
    }
  });
  it('rejects fabricated speech, narration relabelled as speech, and unrelated source passages', () => {
    for (const text of ['Run!', 'Jun looked away.']) {
      expect(() => validateStoryboard({ panels: [{ ...panel, dialogue: [{ speaker: 'Jun', text }] }] }, source)).toThrow();
    }
    expect(() => validateStoryboard({ panels: [panel] }, 'Another passage.')).toThrow();
  });
});
