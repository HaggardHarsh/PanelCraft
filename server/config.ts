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

export function loadConfig(over: Partial<Config> = {}): Config {
  const dataDir = resolve(env.AI_DATA_DIR ?? join(process.cwd(), 'server', 'data'));
  const kind = (v: string | undefined, d: ProviderKind): ProviderKind => (v === 'openai' || v === 'test' || v === 'none' ? v : d);
  const base: Config = {
    port: num('PORT', 8787),
    host: env.HOST ?? '0.0.0.0',
    secret: env.AI_SECRET ?? randomBytes(32).toString('hex'),
    dataDir,
    staticDir: env.STATIC_DIR === '' ? null : resolve(env.STATIC_DIR ?? join(process.cwd(), 'dist')),
    killSwitchEnv: env.AI_DISABLED === '1',
    text: { provider: kind(env.AI_TEXT_PROVIDER, 'none'), baseUrl: (env.AI_TEXT_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/$/, ''), apiKey: env.AI_TEXT_API_KEY ?? env.OPENAI_API_KEY ?? '', model: env.AI_TEXT_MODEL ?? 'gpt-5-mini' },
    image: { provider: kind(env.AI_IMAGE_PROVIDER, 'none'), baseUrl: (env.AI_IMAGE_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/$/, ''), apiKey: env.AI_IMAGE_API_KEY ?? env.OPENAI_API_KEY ?? '', model: env.AI_IMAGE_MODEL ?? 'gpt-image-2.5-sunburst', size: env.AI_IMAGE_SIZE ?? '1024x1536' },
    quota: { textPerSessionDay: num('AI_TEXT_PER_SESSION_DAY', 5), imagePerSessionDay: num('AI_IMAGE_PER_SESSION_DAY', 2), sessionsPerIpDay: num('AI_SESSIONS_PER_IP_DAY', 6), requestsPerIpMinute: num('AI_REQUESTS_PER_IP_MINUTE', 60) },
    cost: { textMaxCents: num('AI_TEXT_MAX_COST_CENTS', 2), imageMaxCents: num('AI_IMAGE_MAX_COST_CENTS', 30), dailyCapCents: num('AI_DAILY_CAP_CENTS', 2000), lifetimeCapCents: num('AI_LIFETIME_CAP_CENTS', 20000) },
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
