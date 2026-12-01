import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.PANELCRAFT_E2E_PORT || 4173);
const baseURL = 'http://localhost:' + port;
export default defineConfig({
  testDir: 'e2e',
  testIgnore: process.env.PERF ? [] : ['**/perf.spec.ts'],
  timeout: 60_000,
  workers: 1,
  use: { baseURL, acceptDownloads: true },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  webServer: { command: 'npx vite preview --port ' + port + ' --strictPort', url: baseURL, reuseExistingServer: true },
});
