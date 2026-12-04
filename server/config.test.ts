import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from './config.ts';

const KEYS = ['AI_API_KEY', 'OPENAI_API_KEY', 'AI_BASE_URL', 'AI_PROVIDER', 'AI_TEXT_PROVIDER', 'AI_IMAGE_PROVIDER', 'AI_TEXT_API_KEY', 'AI_IMAGE_API_KEY', 'AI_TEXT_BASE_URL', 'AI_IMAGE_BASE_URL', 'AI_IMAGE_MAX_COST_CENTS'];
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
const env = (vars: Record<string, string>) => {
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, vars);
};
afterEach(() => {
  for (const k of KEYS) if (saved[k] === undefined) delete process.env[k];
  else process.env[k] = saved[k];
});

describe('AI provider configuration', () => {
  it('is off without a key', () => {
    env({});
    const c = loadConfig();
    expect([c.text.provider, c.image.provider]).toEqual(['none', 'none']);
  });

  it('uses one key and endpoint for both text and images', () => {
    env({ AI_API_KEY: 'k', AI_BASE_URL: 'https://example.test/v1/' });
    const c = loadConfig();
    expect([c.text.provider, c.image.provider]).toEqual(['openai', 'openai']);
    expect([c.text.apiKey, c.image.apiKey]).toEqual(['k', 'k']);
    expect([c.text.baseUrl, c.image.baseUrl]).toEqual(['https://example.test/v1', 'https://example.test/v1']);
  });

  it('sends images to the text provider when only text settings are given', () => {
    env({ AI_TEXT_API_KEY: 't', AI_TEXT_BASE_URL: 'https://text.test/v1' });
    const c = loadConfig();
    expect(c.image).toMatchObject({ provider: 'openai', apiKey: 't', baseUrl: 'https://text.test/v1' });
  });

  it('keeps explicit per-kind settings, including switching one kind off', () => {
    env({ AI_API_KEY: 'k', AI_IMAGE_PROVIDER: 'none', AI_IMAGE_BASE_URL: 'https://img.test/v1', AI_IMAGE_API_KEY: 'i' });
    const c = loadConfig();
    expect(c.text.provider).toBe('openai');
    expect(c.image).toMatchObject({ provider: 'none', apiKey: 'i', baseUrl: 'https://img.test/v1' });
  });
  it('reserves Meta image requests at Meta prices unless overridden', () => {
    env({ AI_API_KEY: 'k', AI_BASE_URL: 'https://api.meta.ai/v1' });
    expect(loadConfig().cost.imageMaxCents).toBe(2);
    env({ AI_API_KEY: 'k' });
    expect(loadConfig().cost.imageMaxCents).toBe(30);
    env({ AI_API_KEY: 'k', AI_BASE_URL: 'https://api.meta.ai/v1', AI_IMAGE_MAX_COST_CENTS: '5' });
    expect(loadConfig().cost.imageMaxCents).toBe(5);
  });
});
