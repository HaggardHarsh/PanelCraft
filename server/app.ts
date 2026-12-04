import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, rmSync, statSync, writeFileSync, createReadStream } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, isAbsolute, join, normalize, relative } from 'node:path';
import { z } from 'zod';
import type { Config } from './config.ts';
import { Store, utcDay, type JobRow } from './db.ts';
import { AmbiguousError, NotBilledError, openAiProvider, testProvider, type Provider } from './providers.ts';
import { OPERATION_KIND, type CapabilityId, type CapabilityReport, type JobRequest, type JobView } from '../src/ai/protocol.ts';

const labelled = z.object({ label: z.string().max(200), dataUrl: z.string().regex(/^data:image\/(png|webp|jpeg);base64,/).max(12 * 1024 * 1024) });
const jobSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('novel.adapt'), excerpt: z.string().trim().min(1).max(20000), cast: z.array(z.string().min(1).max(200)).max(200) }),
  z.object({ operation: z.literal('script.suggest'), instruction: z.string().max(1000), excerpt: z.string().min(1).max(20000) }),
  z.object({ operation: z.literal('image.generate'), prompt: z.string().min(1).max(4000), size: z.string().regex(/^\d{2,4}x\d{2,4}$/), background: z.enum(['transparent', 'opaque']), candidates: z.number().int().min(1).max(4).optional() }),
  z.object({ operation: z.literal('image.edit'), prompt: z.string().min(1).max(4000), image: labelled, mask: labelled.nullable(), background: z.enum(['transparent', 'opaque']), candidates: z.number().int().min(1).max(4).optional() }),
  z.object({
    operation: z.literal('character.variation'),
    prompt: z.string().min(1).max(4000),
    references: z.array(labelled).max(4),
    poseGuide: labelled.nullable(),
    source: labelled.nullable(),
    mask: labelled.nullable(),
    background: z.enum(['transparent', 'opaque']),
    candidates: z.number().int().min(1).max(4).optional(),
  }),
]);

export interface VerifiedCapabilities {
  verifiedAt: string;
  textModel: string;
  imageModel: string;
  imageBaseUrl: string;
  results: Partial<Record<CapabilityId, { ok: boolean; note: string; poseGuidance?: 'native' | 'reference-image' | 'unavailable'; mask?: boolean; transparent?: boolean; artistApproved?: boolean }>>;
}

class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, message: string, code = '') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Operational log line. Never includes prompts, script text, or images. */
function log(event: string, fields: Record<string, string | number | boolean | null | undefined> = {}) {
  process.stdout.write(JSON.stringify({ t: new Date().toISOString(), event, ...fields }) + '\n');
}

export interface AppHandle {
  server: Server;
  store: Store;
  config: Config;
  provider: Provider | null;
  close(): Promise<void>;
  sweep(): void;
}

export function createApp(cfg: Config, providerOverride?: Provider | null): AppHandle {
  const store = new Store(cfg.dataDir);
  const provider: Provider | null =
    providerOverride !== undefined ? providerOverride : cfg.text.provider === 'test' || cfg.image.provider === 'test' ? testProvider() : cfg.text.provider === 'openai' || cfg.image.provider === 'openai' ? openAiProvider(cfg) : null;
  const isTest = provider?.name === 'test-provider';
  const capsFile = join(cfg.dataDir, 'capabilities.json');
  const ipHits = new Map<string, number[]>();
  const running = new Map<string, AbortController>();
  let closing = false;
  const queue: string[] = [];
  const pendingRequests = new Map<string, JobRequest>();
  let active = 0;
  const inflight = new Set<Promise<void>>();

  const ipOf = (req: IncomingMessage) => {
    const fwd = cfg.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() : '';
    return fwd || req.socket.remoteAddress || 'unknown';
  };
  const ipHash = (ip: string) => createHmac('sha256', cfg.secret).update(`ip:${ip}`).digest('hex').slice(0, 24);
  const sign = (sid: string) => `${sid}.${createHmac('sha256', cfg.secret).update(`sid:${sid}`).digest('base64url')}`;
  const verify = (token: string | undefined): string | null => {
    if (!token) return null;
    const [sid, sig] = token.split('.');
    if (!sid || !sig) return null;
    const want = sign(sid).split('.')[1];
    const a = Buffer.from(sig);
    const b = Buffer.from(want);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    return store.db.prepare('SELECT id FROM sessions WHERE id = ?').get(sid) ? sid : null;
  };

  function verified(): VerifiedCapabilities | null {
    if (!existsSync(capsFile)) return null;
    try {
      const v = JSON.parse(readFileSync(capsFile, 'utf8')) as VerifiedCapabilities;
      if (v.textModel !== cfg.text.model || v.imageModel !== cfg.image.model || v.imageBaseUrl !== cfg.image.baseUrl) return null;
      return v;
    } catch {
      return null;
    }
  }

  function capabilityReport(sessionId: string | null): CapabilityReport {
    const killed = cfg.killSwitchEnv || store.killSwitch;
    const spend = store.spendToday();
    const capped = spend.reserved + spend.spent >= cfg.cost.dailyCapCents || store.spendLifetime() >= cfg.cost.lifetimeCapCents;
    const v = verified();
    const status = (id: CapabilityId, kind: 'text' | 'image'): CapabilityReport['capabilities'][CapabilityId] => {
      const configured = kind === 'text' ? cfg.text.provider !== 'none' && !!provider?.text : cfg.image.provider !== 'none' && !!provider?.image;
      if (!configured) return { available: false, note: `No ${kind} provider is configured on this deployment.` };
      if (isTest) return { available: true, note: 'Test provider (deterministic placeholder output, not AI).', poseGuidance: 'reference-image', mask: true, transparent: true, multiInput: true };
      const r = v?.results[id];
      if (!r) return { available: false, note: 'Not verified: run the smoke test (npm run ai:smoke) against this provider.' };
      if (!r.ok) return { available: false, note: r.note.startsWith('Image generation is not available') ? r.note : `Unavailable: ${r.note}` };
      if (id === 'character.variation' && !r.artistApproved) return { available: false, note: 'Passed automated checks; waiting for approval of the evaluation set (npm run ai:approve), because AI_REQUIRE_ARTIST_APPROVAL was set.' };
      return { available: true, note: r.note, poseGuidance: r.poseGuidance, mask: r.mask, transparent: r.transparent, multiInput: true };
    };
    const day = utcDay();
    const tomorrow = new Date(`${day}T00:00:00Z`).getTime() + 86_400_000;
    return {
      enabled: !killed && !capped && !!provider,
      reason: killed ? 'switched off by the operator' : capped ? 'the spending cap for this deployment has been reached' : !provider ? 'no provider configured' : undefined,
      provider: { text: cfg.text.provider === 'none' ? 'none' : isTest ? 'test provider' : cfg.text.model, image: cfg.image.provider === 'none' ? 'none' : isTest ? 'test provider' : cfg.image.model },
      capabilities: {
        'novel.adapt': status('novel.adapt', 'text'),
        'script.suggest': status('script.suggest', 'text'),
        'image.generate': status('image.generate', 'image'),
        'image.edit': status('image.edit', 'image'),
        'character.variation': status('character.variation', 'image'),
      },
      quota: sessionId
        ? {
            text: { used: store.usage(sessionId, 'text', day), limit: cfg.quota.textPerSessionDay },
            image: { used: store.usage(sessionId, 'image', day), limit: cfg.quota.imagePerSessionDay },
            resetsAt: new Date(tomorrow).toISOString(),
          }
        : null,
      limits: { maxRequestBytes: cfg.maxRequestBytes, maxImages: cfg.maxImages, jobTtlHours: cfg.jobTtlHours },
    };
  }

  function view(j: JobRow): JobView {
    const meta = j.result_meta ? JSON.parse(j.result_meta) : null;
    return {
      id: j.id,
      operation: j.operation as JobView['operation'],
      status: j.expires_at <= Date.now() && j.status !== 'failed' && j.status !== 'cancelled' ? 'expired' : j.status,
      createdAt: new Date(j.created_at).toISOString(),
      expiresAt: new Date(j.expires_at).toISOString(),
      error: j.error,
      result: j.status === 'succeeded' ? meta : null,
      ambiguous: !!j.ambiguous,
    };
  }

  // ---------- Job execution ----------

  function pump() {
    while (active < cfg.maxConcurrency && queue.length) {
      const id = queue.shift()!;
      const req = pendingRequests.get(id);
      pendingRequests.delete(id);
      const j = store.job(id);
      if (!j || !req || j.status !== 'queued') {
        if (j && j.status === 'queued') store.setJob(id, { status: 'failed', error: 'The request was lost before it started.' });
        continue;
      }
      active++;
      const run: Promise<void> = execute(j, req).finally(() => {
        active--;
        inflight.delete(run);
        if (!closing) pump();
      });
      inflight.add(run);
    }
  }

  async function execute(j: JobRow, req: JobRequest) {
    const ctrl = new AbortController();
    running.set(j.id, ctrl);
    store.setJob(j.id, { status: 'running' });
    const t0 = Date.now();
    try {
      if (!provider) throw new NotBilledError('No provider is configured.');
      if (req.operation === 'novel.adapt') {
        if (!provider.adapt) throw new NotBilledError('No adaptation provider is configured.');
        const result = await provider.adapt(req, ctrl.signal);
        store.setJob(j.id, { status: 'succeeded', result_meta: JSON.stringify({ kind: 'storyboard', ...result }) });
      } else if (req.operation === 'script.suggest') {
        if (!provider.text) throw new NotBilledError('No text provider is configured.');
        const r = await provider.text(req, ctrl.signal);
        store.setJob(j.id, { status: 'succeeded', result_meta: JSON.stringify({ kind: 'text', suggestions: r.suggestions, model: r.model }) });
      } else {
        if (!provider.image) throw new NotBilledError('No image provider is configured.');
        const r = await provider.image(req, ctrl.signal);
        const path = join(store.resultsDir, `${j.id}.bin`);
        writeFileSync(path, r.bytes);
        // Alternatives sit next to the first result: <id>.bin.1, <id>.bin.2, …
        const alternates = r.alternates ?? [];
        alternates.forEach((a, i) => writeFileSync(`${path}.${i + 1}`, a.bytes));
        const mimes = [r.mime, ...alternates.map((a) => a.mime)];
        store.setJob(j.id, { status: 'succeeded', result_path: path, result_meta: JSON.stringify({ kind: 'image', mime: r.mime, width: r.width, height: r.height, model: r.model, capabilityNote: r.note, count: 1 + alternates.length, mimes }) });
      }
      store.settle(j.id);
      log('job.succeeded', { job: j.id, op: j.operation, ms: Date.now() - t0 });
    } catch (e) {
      const cancelled = ctrl.signal.aborted && store.job(j.id)?.status === 'cancelled';
      if (e instanceof NotBilledError && !cancelled) {
        store.release(j.id);
        store.setJob(j.id, { status: 'failed', error: `The provider refused the request: ${e.message}`.slice(0, 900) });
      } else {
        // Unknown outcome or output validation failure after a provider answer: count it and never retry.
        store.settle(j.id);
        if (!cancelled) store.setJob(j.id, { status: 'failed', ambiguous: e instanceof AmbiguousError ? 1 : 0, error: (e instanceof Error ? e.message : String(e)).slice(0, 900) });
      }
      log('job.failed', { job: j.id, op: j.operation, ms: Date.now() - t0, kind: e instanceof NotBilledError ? 'refused' : e instanceof AmbiguousError ? 'ambiguous' : 'invalid-output' });
    } finally {
      running.delete(j.id);
    }
  }

  /** Atomically check quotas and caps, reserve the maximum cost, and create the job. */
  function admit(sessionId: string, key: string, req: JobRequest): { job: JobRow; created: boolean } {
    return store.tx(() => {
      const existing = store.jobByKey(sessionId, key);
      if (existing) return { job: existing, created: false };
      if (cfg.killSwitchEnv || store.killSwitch) throw new HttpError(503, 'AI is switched off on this deployment.', 'disabled');
      const kind = OPERATION_KIND[req.operation];
      const report = capabilityReport(sessionId);
      if (!report.capabilities[req.operation as CapabilityId]?.available) throw new HttpError(409, report.capabilities[req.operation as CapabilityId]?.note ?? 'That capability is unavailable.', 'unavailable');
      const day = utcDay();
      const used = store.usage(sessionId, kind, day);
      const limit = kind === 'text' ? cfg.quota.textPerSessionDay : cfg.quota.imagePerSessionDay;
      if (used >= limit) throw new HttpError(429, `Daily limit reached: ${limit} ${kind} request${limit === 1 ? '' : 's'} per day. It resets at midnight UTC.`, 'quota');
      // One request is one quota unit; the cost reservation covers every image it may return.
      const images = kind === 'image' && 'candidates' in req ? Math.max(1, Math.min(4, req.candidates ?? 1)) : 1;
      const cost = kind === 'text' ? cfg.cost.textMaxCents : cfg.cost.imageMaxCents * images;
      const spend = store.spendToday(day);
      if (spend.reserved + spend.spent + cost > cfg.cost.dailyCapCents) throw new HttpError(429, 'This deployment has reached its daily spending cap. Try again tomorrow.', 'daily-cap');
      if (store.spendLifetime() + cost > cfg.cost.lifetimeCapCents) throw new HttpError(429, 'This deployment has reached its lifetime spending cap.', 'lifetime-cap');
      store.db.prepare('INSERT INTO usage (session_id, day, kind, count) VALUES (?, ?, ?, 1) ON CONFLICT(session_id, day, kind) DO UPDATE SET count = count + 1').run(sessionId, day, kind);
      store.db.prepare('INSERT INTO spend (day, reserved_cents) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET reserved_cents = reserved_cents + excluded.reserved_cents').run(day, cost);
      const now = Date.now();
      const id = `job_${randomUUID()}`;
      store.db
        .prepare('INSERT INTO jobs (id, session_id, idem_key, operation, kind, status, created_at, expires_at, reserved_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, sessionId, key, req.operation, kind, 'queued', now, now + cfg.jobTtlHours * 3_600_000, cost);
      return { job: store.job(id)!, created: true };
    });
  }

  function sweep() {
    const now = Date.now();
    for (const j of store.expired(now)) {
      running.get(j.id)?.abort();
      if (j.result_path) for (const f of [j.result_path, ...[1, 2, 3].map((i) => `${j.result_path}.${i}`)]) rmSync(f, { force: true });
      if (j.reserved_cents) store.settle(j.id);
      store.setJob(j.id, { result_path: null, result_meta: null, status: j.status === 'queued' || j.status === 'running' ? 'failed' : j.status, error: j.status === 'queued' || j.status === 'running' ? 'Expired.' : j.error });
    }
    store.db.prepare('DELETE FROM jobs WHERE expires_at < ?').run(now - 7 * 86_400_000);
    store.db.prepare('DELETE FROM challenges WHERE created_at < ?').run(now - 10 * 60_000);
  }
  // Jobs that were running when the process stopped have an unknown outcome.
  for (const j of store.db.prepare("SELECT * FROM jobs WHERE status IN ('queued','running')").all() as unknown as JobRow[]) {
    store.settle(j.id);
    store.setJob(j.id, { status: 'failed', ambiguous: j.status === 'running' ? 1 : 0, error: 'The service restarted while this request was in progress. It was not retried.' });
  }
  const sweeper = setInterval(sweep, 60_000);
  sweeper.unref();

  // ---------- HTTP ----------

  async function body(req: IncomingMessage): Promise<unknown> {
    const len = Number(req.headers['content-length'] ?? 0);
    if (len > cfg.maxRequestBytes) throw new HttpError(413, `The request is larger than ${Math.round(cfg.maxRequestBytes / 2 ** 20)} MiB.`);
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req) {
      size += (c as Buffer).length;
      if (size > cfg.maxRequestBytes) throw new HttpError(413, `The request is larger than ${Math.round(cfg.maxRequestBytes / 2 ** 20)} MiB.`);
      chunks.push(c as Buffer);
    }
    if (!size) return {};
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      throw new HttpError(400, 'Malformed JSON.');
    }
  }

  const send = (res: ServerResponse, status: number, data: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
    res.end(JSON.stringify(data));
  };

  function throttle(ip: string) {
    const now = Date.now();
    const hits = (ipHits.get(ip) ?? []).filter((t) => now - t < 60_000);
    hits.push(now);
    ipHits.set(ip, hits);
    if (hits.length > cfg.quota.requestsPerIpMinute) throw new HttpError(429, 'Too many requests from this address. Wait a minute.', 'ip-throttle');
    if (ipHits.size > 50_000) ipHits.clear();
  }

  async function api(req: IncomingMessage, res: ServerResponse, path: string) {
    const ip = ipOf(req);
    throttle(ip);
    const auth = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    const sid = verify(auth || undefined);
    const m = req.method ?? 'GET';
    if (m === 'GET' && path === '/api/ai/capabilities') return send(res, 200, capabilityReport(sid));
    if (m === 'POST' && path === '/api/ai/session/challenge') {
      const id = randomBytes(16).toString('hex');
      store.db.prepare('INSERT INTO challenges (id, ip_hash, created_at) VALUES (?, ?, ?)').run(id, ipHash(ip), Date.now());
      return send(res, 200, { challenge: id, bits: cfg.powBits });
    }
    if (m === 'POST' && path === '/api/ai/session') {
      const b = z.object({ challenge: z.string().regex(/^[0-9a-f]{32}$/), nonce: z.string().max(20) }).safeParse(await body(req));
      if (!b.success) throw new HttpError(400, 'Invalid challenge response.');
      const created = store.tx(() => {
        const ch = store.db.prepare('SELECT * FROM challenges WHERE id = ?').get(b.data.challenge) as { used: number; created_at: number } | undefined;
        if (!ch || ch.used || Date.now() - ch.created_at > 10 * 60_000) throw new HttpError(400, 'The challenge expired. Try again.');
        const digest = createHash('sha256').update(`${b.data.challenge}:${b.data.nonce}`).digest();
        let zeros = 0;
        for (const byte of digest) {
          if (byte === 0) zeros += 8;
          else {
            zeros += Math.clz32(byte) - 24;
            break;
          }
        }
        if (zeros < cfg.powBits) throw new HttpError(400, 'The challenge response is wrong.');
        const day = utcDay();
        const h = ipHash(ip);
        const n = (store.db.prepare('SELECT count FROM ip_sessions WHERE ip_hash = ? AND day = ?').get(h, day) as { count: number } | undefined)?.count ?? 0;
        if (n >= cfg.quota.sessionsPerIpDay) throw new HttpError(429, 'Too many new sessions from this address today.', 'ip-sessions');
        store.db.prepare('UPDATE challenges SET used = 1 WHERE id = ?').run(b.data.challenge);
        store.db.prepare('INSERT INTO ip_sessions (ip_hash, day, count) VALUES (?, ?, 1) ON CONFLICT(ip_hash, day) DO UPDATE SET count = count + 1').run(h, day);
        const id = randomUUID();
        store.db.prepare('INSERT INTO sessions (id, ip_hash, created_at) VALUES (?, ?, ?)').run(id, h, Date.now());
        return id;
      });
      log('session.created', {});
      return send(res, 200, { token: sign(created) });
    }
    if (m === 'POST' && path === '/api/ai/admin/kill-switch') {
      const tok = process.env.AI_ADMIN_TOKEN;
      if (!tok || req.headers['x-admin-token'] !== tok) throw new HttpError(403, 'Forbidden.');
      const b = z.object({ on: z.boolean() }).parse(await body(req));
      store.setKillSwitch(b.on);
      if (b.on) for (const c of running.values()) c.abort();
      log('admin.kill-switch', { on: b.on });
      return send(res, 200, { killSwitch: b.on });
    }
    if (!sid) throw new HttpError(401, 'Start an AI session first.', 'session');
    if (m === 'POST' && path === '/api/ai/jobs') {
      const key = String(req.headers['idempotency-key'] ?? '');
      if (!/^[\w-]{8,120}$/.test(key)) throw new HttpError(400, 'An Idempotency-Key header is required.');
      const raw = await body(req);
      const parsed = jobSchema.safeParse(raw);
      if (!parsed.success) throw new HttpError(400, `Invalid request: ${parsed.error.issues[0]?.path.join('.')} ${parsed.error.issues[0]?.message}`);
      const r = parsed.data as JobRequest;
      const images = r.operation === 'character.variation' ? r.references.length + (r.poseGuide ? 1 : 0) + (r.source ? 1 : 0) + (r.mask ? 1 : 0) : r.operation === 'image.edit' ? 1 + (r.mask ? 1 : 0) : 0;
      if (images > cfg.maxImages) throw new HttpError(400, `At most ${cfg.maxImages} images per request.`);
      const { job, created } = admit(sid, key, r);
      if (created) {
        pendingRequests.set(job.id, r);
        queue.push(job.id);
        log('job.queued', { job: job.id, op: r.operation, images });
        pump();
      }
      return send(res, created ? 202 : 200, view(job));
    }
    const jm = /^\/api\/ai\/jobs\/(job_[0-9a-f-]{36})(\/cancel|\/result)?$/.exec(path);
    if (jm) {
      const j = store.job(jm[1]);
      if (!j || j.session_id !== sid) throw new HttpError(404, 'No such job.');
      if (m === 'GET' && !jm[2]) return send(res, 200, view(j));
      if (m === 'POST' && jm[2] === '/cancel') {
        if (j.status === 'queued') {
          const i = queue.indexOf(j.id);
          if (i >= 0) queue.splice(i, 1);
          pendingRequests.delete(j.id);
          store.release(j.id);
          store.setJob(j.id, { status: 'cancelled', error: 'Cancelled before it was sent.' });
        } else if (j.status === 'running') {
          store.setJob(j.id, { status: 'cancelled', error: 'Cancelled. The provider may still have processed it, so it counts toward your limit.', ambiguous: 1 });
          running.get(j.id)?.abort();
        }
        return send(res, 200, view(store.job(j.id)!));
      }
      if (m === 'GET' && jm[2] === '/result') {
        if (j.status !== 'succeeded' || !j.result_path || j.expires_at <= Date.now() || !existsSync(j.result_path)) throw new HttpError(410, 'The result has expired or is not available.');
        const meta = JSON.parse(j.result_meta ?? '{}');
        const index = Number(new URL(req.url ?? '', 'http://x').searchParams.get('index') ?? 0);
        if (!Number.isInteger(index) || index < 0 || index >= (meta.count ?? 1)) throw new HttpError(404, 'No such result.');
        const file = index ? `${j.result_path}.${index}` : j.result_path;
        if (!existsSync(file)) throw new HttpError(410, 'The result has expired or is not available.');
        res.writeHead(200, { 'Content-Type': (meta.mimes?.[index] ?? meta.mime) ?? 'application/octet-stream', 'Cache-Control': 'no-store', 'Content-Length': String(statSync(file).size) });
        createReadStream(file).pipe(res);
        return;
      }
    }
    throw new HttpError(404, 'Not found.');
  }

  const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json', '.webp': 'image/webp' };
  function serveStatic(req: IncomingMessage, res: ServerResponse, path: string) {
    if (!cfg.staticDir) return send(res, 404, { error: 'Not found.' });
    const rel = normalize(decodeURIComponent(path)).replace(/^(\.\.[/\\])+/, '');
    let file = join(cfg.staticDir, rel);
    const inside = (f: string) => {
      const r = relative(cfg.staticDir!, f);
      return !r.startsWith('..') && !isAbsolute(r);
    };
    if (!inside(file)) file = join(cfg.staticDir, 'index.html');
    if (!existsSync(file) || statSync(file).isDirectory()) file = existsSync(join(file, 'index.html')) && inside(join(file, 'index.html')) ? join(file, 'index.html') : join(cfg.staticDir, 'index.html');
    if (!existsSync(file)) return send(res, 404, { error: 'Not found.' });
    const immutable = /\/assets\//.test(file);
    res.writeHead(200, {
      'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; worker-src 'self' blob:; connect-src 'self'",
    });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).pipe(res);
  }

  const server = createServer(async (req, res) => {
    const path = (req.url ?? '/').split('?')[0];
    try {
      if (path.startsWith('/api/')) await api(req, res, path);
      else if (req.method === 'GET' || req.method === 'HEAD') serveStatic(req, res, path);
      else send(res, 405, { error: 'Method not allowed.' });
    } catch (e) {
      if (e instanceof HttpError) send(res, e.status, { error: e.message, code: e.code });
      else {
        log('server.error', { message: e instanceof Error ? e.message.slice(0, 200) : 'unknown' });
        send(res, 500, { error: 'The AI service had an internal error.' });
      }
    }
  });
  return {
    server,
    store,
    config: cfg,
    provider,
    sweep,
    async close() {
      closing = true;
      clearInterval(sweeper);
      for (const c of running.values()) c.abort();
      await Promise.race([Promise.allSettled([...inflight]), new Promise((r) => setTimeout(r, 2000))]);
      server.closeAllConnections?.();
      await new Promise<void>((r) => server.close(() => r()));
      store.close();
    },
  };
}
