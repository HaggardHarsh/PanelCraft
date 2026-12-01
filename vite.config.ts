import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { HOME_ART } from './src/assets/homeArt.ts';
import { CURATED, FEATURED_KEYS } from './src/assets/curated.ts';
import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';

/** Emit a versioned service worker that precaches the whole static build for offline reopening. */
function serviceWorker(): Plugin {
  return {
    name: 'panelcraft-sw',
    apply: 'build',
    generateBundle(_opts, bundle) {
      const files = Object.keys(bundle).filter((f) => !f.endsWith('.map'));
      const featured = FEATURED_KEYS.map((key) => CURATED.find((a) => a.key === key)!.image);
      const artFiles = [...featured, ...HOME_ART.map((a) => a.image), '/art/anna-reference.webp', '/art/CREDITS.txt', '/catalog/manifest.json'];
      const hash = createHash('sha256').update(files.sort().join('|'));
      for (const path of artFiles) hash.update(readFileSync('public' + path));
      const version = hash.digest('hex').slice(0, 12);
      const precache = ['/', '/index.html', ...files.map((f) => `/${f}`), '/licenses/index.html', ...artFiles];
      const source = `// Generated at build time. Cache version ${version}.
const CACHE = 'panelcraft-${version}';
const PRECACHE = ${JSON.stringify([...new Set(precache)])};
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('panelcraft-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match('/index.html', { ignoreVary: true })));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreVary: true }).then((hit) => hit || fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  })));
});
`;
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  worker: { format: 'es' },
  server: { proxy: { '/api': 'http://localhost:8787' } },
  preview: { proxy: { '/api': 'http://localhost:' + (process.env.PANELCRAFT_AI_TEST_PORT || '8787') } },
  build: { chunkSizeWarningLimit: 1600 },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'server/**/*.test.ts'],
  },
});
