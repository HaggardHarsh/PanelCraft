import { randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';

const env = process.env;
const num = (k: string, d: number) => (env[k] !== undefined && env[k] !== '' ? Number(env[k]) : d);

export type ProviderKind = 'openai' | 'test' | 'none';

export interface Config {
  port: number;
  host: string;
  secret: string;
  dataDir: string;
  staticDir: string | null;
  killSwitchEnv: boolean;
  text: { provider: ProviderKind; baseUrl: string; apiKey: string; model: string };
  image: { provider: ProviderKind; baseUrl: string; apiKey: string; model: string; size: string };
  quota: { textPerSessionDay: number; imagePerSessionDay: number; sessionsPerIpDay: number; requestsPerIpMinute: number };
  cost: { textMaxCents: number; imageMaxCents: number; dailyCapCents: number; lifetimeCapCents: number };
  maxConcurrency: number;
  maxRequestBytes: number;
  maxImages: number;
  jobTtlHours: number;
  providerTimeoutMs: number;
  powBits: number;
  trustProxy: boolean;
}

/** Meta Model API charges about $0.01 per image, so a 30-cent reservation would hit the daily cap 30 times too early. */
function isMetaHost(url: string) {
  try {
    return /(^|\.)meta\.ai$/.test(new URL(url).hostname);
  } catch {
    return false;
  }
}
export function loadConfig(over: Partial<Config> = {}): Config {
  const dataDir = resolve(env.AI_DATA_DIR ?? join(process.cwd(), 'server', 'data'));
  const kind = (v: string | undefined, d: ProviderKind): ProviderKind => (v === 'openai' || v === 'test' || v === 'none' ? v : d);
  const set = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);
  // One key and one OpenAI-compatible endpoint serve text and images unless overridden per kind.
  // A key alone switches both on; image features are then offered only if the provider passes `ai:smoke`.
  const sharedKey = set(env.AI_API_KEY) ?? set(env.OPENAI_API_KEY) ?? '';
  const textKey = set(env.AI_TEXT_API_KEY) ?? sharedKey;
  const imageKey = set(env.AI_IMAGE_API_KEY) ?? set(env.AI_TEXT_API_KEY) ?? sharedKey;
  const sharedBase = set(env.AI_BASE_URL) ?? 'https://api.openai.com/v1';
  const textBase = set(env.AI_TEXT_BASE_URL) ?? sharedBase;
  const imageBase = set(env.AI_IMAGE_BASE_URL) ?? set(env.AI_TEXT_BASE_URL) ?? sharedBase;
  const sharedProvider = kind(set(env.AI_PROVIDER), 'none');
  const providerFor = (v: string | undefined, key: string) => kind(set(v), set(env.AI_PROVIDER) ? sharedProvider : key ? 'openai' : 'none');
  const base: Config = {
    port: num('PORT', 8787),
    host: env.HOST ?? '0.0.0.0',
    secret: env.AI_SECRET ?? randomBytes(32).toString('hex'),
    dataDir,
    staticDir: env.STATIC_DIR === '' ? null : resolve(env.STATIC_DIR ?? join(process.cwd(), 'dist')),
    killSwitchEnv: env.AI_DISABLED === '1',
    text: { provider: providerFor(env.AI_TEXT_PROVIDER, textKey), baseUrl: textBase.replace(/\/$/, ''), apiKey: textKey, model: set(env.AI_TEXT_MODEL) ?? 'gpt-5-mini' },
    image: { provider: providerFor(env.AI_IMAGE_PROVIDER, imageKey), baseUrl: imageBase.replace(/\/$/, ''), apiKey: imageKey, model: set(env.AI_IMAGE_MODEL) ?? 'gpt-image-2.5-sunburst', size: set(env.AI_IMAGE_SIZE) ?? '1024x1536' },
    quota: { textPerSessionDay: num('AI_TEXT_PER_SESSION_DAY', 5), imagePerSessionDay: num('AI_IMAGE_PER_SESSION_DAY', 2), sessionsPerIpDay: num('AI_SESSIONS_PER_IP_DAY', 6), requestsPerIpMinute: num('AI_REQUESTS_PER_IP_MINUTE', 60) },
    cost: { textMaxCents: num('AI_TEXT_MAX_COST_CENTS', 2), imageMaxCents: num('AI_IMAGE_MAX_COST_CENTS', isMetaHost(imageBase) ? 2 : 30), dailyCapCents: num('AI_DAILY_CAP_CENTS', 2000), lifetimeCapCents: num('AI_LIFETIME_CAP_CENTS', 20000) },
    maxConcurrency: num('AI_MAX_CONCURRENCY', 2),
    maxRequestBytes: num('AI_MAX_REQUEST_BYTES', 16 * 1024 * 1024),
    maxImages: num('AI_MAX_IMAGES', 6),
    jobTtlHours: Math.min(24, num('AI_JOB_TTL_HOURS', 24)),
    providerTimeoutMs: num('AI_PROVIDER_TIMEOUT_MS', 240_000),
    powBits: num('AI_POW_BITS', 18),
    trustProxy: env.AI_TRUST_PROXY === '1',
  };
  return { ...base, ...over };
}
