import { expect, test, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newComic, openDemo, openProjects } from './helpers';

// Runs the real AI service with the deterministic test provider behind the preview server's /api proxy.
test.describe.configure({ mode: 'serial' });
let server: ChildProcess;
let dataDir: string;

test.beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'pc-ai-e2e-'));
  server = spawn('node', ['--no-warnings', 'server/main.ts'], {
    env: { ...process.env, PORT: process.env.PANELCRAFT_AI_TEST_PORT || '8787', STATIC_DIR: '', AI_DATA_DIR: dataDir, AI_TEXT_PROVIDER: 'test', AI_IMAGE_PROVIDER: 'test', AI_POW_BITS: '8', AI_SECRET: 'e2e-secret', AI_IMAGE_PER_SESSION_DAY: '4', AI_REQUESTS_PER_IP_MINUTE: '600' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch('http://127.0.0.1:' + (process.env.PANELCRAFT_AI_TEST_PORT || '8787') + '/api/ai/capabilities')).ok) return;
    } catch {
      /* starting */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('AI service did not start');
});
test.afterAll(() => {
  server?.kill();
  rmSync(dataDir, { recursive: true, force: true });
});

async function openDemoDraw(page: Page) {
  await openDemo(page);
  await page.getByRole('tab', { name: 'Draw' }).click();
}

async function requestPose(page: Page, preset: string, extra = '') {
  await page.locator('.layer-row', { hasText: 'Haneul' }).click();
  await page.getByRole('button', { name: /New variation of Haneul/ }).click();
  const st = page.getByRole('dialog');
  await expect(st.getByText(/Test provider/)).toBeVisible();
  await st.getByRole('button', { name: 'Seated', exact: true }).click();
  await st.getByRole('button', { name: preset, exact: true }).click();
  // Move a joint with the keyboard: the guide becomes custom.
  await st.getByRole('slider', { name: 'lWrist joint' }).focus();
  await page.keyboard.press('Shift+ArrowUp');
  if (extra) await st.getByLabel('Direction (optional)').fill(extra);
  await st.getByRole('button', { name: /Review what will be sent/ }).click();
  await expect(st.getByText(/POSE GUIDE/).first()).toBeVisible();
  await expect(st.getByText(/Keep these traits unchanged: long chestnut hair/)).toBeVisible();
  // Two clicks on Send before the dialog can close: only one draft and one job.
  await st.getByRole('button', { name: /^Send/ }).evaluate((b: HTMLElement) => (b.click(), b.click()));
  await expect(st).toHaveCount(0);
}

test('summon → guide a new pose → approve → reuse offline → scoped replace → undo', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openDemoDraw(page);
  await requestPose(page, 'Running');
  const tray = page.getByRole('button', { name: /Draft for Haneul/ });
  await expect(tray).toHaveCount(1);
  await expect(page.getByRole('button', { name: /Draft for Haneul: ready/ })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: /Draft for Haneul: ready/ }).click();

  const review = page.getByRole('dialog');
  await expect(review.getByAltText('Candidate')).toBeVisible();
  await expect(review.getByText('Kept: long chestnut hair')).toBeVisible();
  await review.getByLabel('Name', { exact: true }).fill('Running to class');
  await review.getByRole('button', { name: 'Save to library', exact: true }).click();
  await expect(review).toHaveCount(0);
  await expect(page.locator('.chip.accent', { hasText: 'Running to class' })).toBeVisible();

  // Reuse in another panel without another AI call, with the network off.
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Panel 4' }).click();
  const head = page.locator('.char-head', { hasText: 'Haneul' });
  if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
  await page.getByRole('list', { name: 'Haneul variants' }).getByRole('listitem', { name: /Running to class/ }).click();
  await expect(page.locator('.toast')).toContainText(/Running to class/);
  await context.setOffline(false);

  // A second version, rolled out to linked panels in the scene, then undone in one step.
  await requestPose(page, 'Reaching');
  await expect(page.getByRole('button', { name: /Draft for Haneul: ready/ }).first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: /Draft for Haneul: ready/ }).first().click();
  const r2 = page.getByRole('dialog');
  await r2.getByRole('button', { name: 'Replace in linked panels' }).click();
  await r2.getByLabel('Replaces').selectOption({ label: 'Running to class' });
  await expect(r2.getByText(/Will update \(\d+\)/)).toBeVisible();
  await r2.getByRole('button', { name: /^Replace in \d+ panel/ }).click();
  await expect(page.locator('.chip.accent', { hasText: 'v2' })).toBeVisible();
  await page.locator('.statusbar').click();
  await page.keyboard.press('Control+z');
  await expect(page.locator('.toast')).toContainText('Undid: Replace in');
  await expect(page.locator('.chip.accent', { hasText: 'v1' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('stale target, failed request and opaque draft are handled without silent changes', async ({ page }) => {
  await openDemoDraw(page);
  // Opaque result → background removal offered.
  await requestPose(page, 'Crouching', 'OPAQUE-TEST');
  await expect(page.getByRole('button', { name: /Draft for Haneul: ready/ })).toBeVisible({ timeout: 15_000 });
  // Change the placement the draft was requested for → stale target.
  await page.locator('.layer-row', { hasText: 'Haneul' }).click();
  await page.locator('#look-expression').selectOption('surprised');
  await page.getByRole('button', { name: /Draft for Haneul: ready/ }).click();
  const review = page.getByRole('dialog');
  await expect(review.getByText(/has changed or been removed since/)).toBeVisible();
  await expect(review.getByText('opaque background')).toBeVisible();
  await review.getByRole('button', { name: 'Remove flat background' }).click();
  await expect(review.getByText('opaque background')).toHaveCount(0, { timeout: 10_000 });
  await review.getByRole('button', { name: 'Use in this panel' }).click();
  await expect(review.getByRole('button', { name: 'Use in this panel' }).last()).toBeDisabled();
  await review.getByRole('button', { name: 'Discard' }).click();

  // Exhaust the daily image quota (4 in this test deployment), then the next request fails visibly.
  for (let i = 0; i < 3; i++) await requestPose(page, 'Standing');
  await requestPose(page, 'Standing');
  await expect(page.getByRole('button', { name: /Draft for Haneul: failed/ })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: /Draft for Haneul: failed/ }).first().click();
  await expect(page.getByRole('dialog').getByText(/Daily limit reached/)).toBeVisible();
});

test('a draft that finishes after leaving and reopening the comic still becomes ready', async ({ page }) => {
  await openDemoDraw(page);
  await requestPose(page, 'Standing', 'SLOW-TEST');
  await expect(page.getByRole('button', { name: /Draft for Haneul: (pending|running|waiting)/i })).toBeVisible();
  // Leave while the job is running, then reopen the same comic.
  await page.getByRole('button', { name: 'Back to projects' }).click();
  await openProjects(page);
  await page.getByRole('button', { name: 'Open Petals on the Rooftop' }).click();
  await page.getByRole('tab', { name: 'Draw' }).click();
  await expect(page.getByRole('button', { name: /Draft for Haneul: ready/ })).toBeVisible({ timeout: 20_000 });
  // And it stays ready after a reload (it was saved, not just shown).
  await expect(page.locator('.save-pill')).toHaveText('Saved locally', { timeout: 10_000 });
  await page.reload();
  await page.getByRole('tab', { name: 'Draw' }).click();
  await expect(page.getByRole('button', { name: /Draft for Haneul: ready/ })).toBeVisible({ timeout: 10_000 });
});

test('deleting a comic while its draft is running does not bring the comic back', async ({ page, context }) => {
  await openDemoDraw(page);
  await requestPose(page, 'Standing', 'SLOW-TEST');
  await page.getByRole('button', { name: 'Back to projects' }).click();
  await openProjects(page);
  await page.getByRole('button', { name: 'Delete Petals on the Rooftop' }).click();
  await page.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(page.getByRole('button', { name: 'Open Petals on the Rooftop' })).toHaveCount(0);
  await page.waitForTimeout(4500); // The test provider finishes the job after 3 s.
  const fresh = await context.newPage();
  await fresh.goto('/');
  await openProjects(fresh);
  await expect(fresh.getByText(/No comics yet/)).toBeVisible();
  await page.reload();
  await openProjects(page);
  await expect(page.getByText(/No comics yet/)).toBeVisible();
});

test('a discarded pending draft stays discarded when its job finishes', async ({ page }) => {
  await openDemoDraw(page);
  await requestPose(page, 'Standing', 'SLOW-TEST');
  await page.getByRole('button', { name: /Draft for Haneul: pending/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByRole('button', { name: /Draft for Haneul/ })).toHaveCount(0);
  await page.waitForTimeout(4500);
  await expect(page.getByRole('button', { name: /Draft for Haneul/ })).toHaveCount(0);
  await expect(page.locator('.save-pill')).toHaveText('Saved locally', { timeout: 10_000 });
  await page.reload();
  await page.getByRole('tab', { name: 'Draw' }).click();
  await expect(page.locator('.char-head', { hasText: 'Haneul' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Draft for Haneul/ })).toHaveCount(0);
});


test('generate a background from an empty comic and add separate editable artwork', async ({ page }) => {
  await newComic(page);
  await page.getByRole('tab', { name: 'Draw' }).click();
  const generate = page.getByRole('button', { name: 'Generate image', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Generate image' });
  await generate.click();
  await expect(dialog.getByRole('button', { name: 'Generate', exact: true })).toBeDisabled();
  await dialog.getByLabel('Describe your image').fill('A grassy hilltop at sunset.');
  await dialog.getByRole('button', { name: 'Generate', exact: true }).click();
  await expect(dialog.getByAltText('Generated artwork preview')).toBeVisible();
  await expect(page.locator('.film-item')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Add to new panel' }).click();
  await expect(page.locator('.film-item')).toHaveCount(1);
  await expect(page.getByLabel('Artwork', { exact: true })).toHaveValue(/[0-9a-f]{64}/);
  await expect(page.getByRole('button', { name: 'Crop artwork…' })).toBeVisible();
  await page.getByRole('button', { name: 'Add panel', exact: true }).click();
  await page.locator('.layer-row', { hasText: 'Background' }).click();
  await expect(page.getByLabel('Artwork', { exact: true })).toHaveValue('');
  await generate.click();
  await dialog.getByLabel('Use as').selectOption('image');
  await dialog.getByLabel('Describe your image').fill('A hillside tree');
  await dialog.getByRole('button', { name: 'Generate', exact: true }).click();
  await dialog.getByRole('button', { name: 'Add to this panel' }).click();
  const tree = page.locator('.layer-row', { hasText: 'A hillside tree' });
  await expect(tree).toBeVisible();
  await expect(page.locator('[data-resize-corner]')).toHaveCount(4);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(tree).toHaveCount(0);
  await page.getByRole('button', { name: 'Panel 1', exact: true }).click();
  await page.locator('.layer-row', { hasText: 'Background' }).click();
  await expect(page.getByLabel('Artwork', { exact: true })).toHaveValue(/[0-9a-f]{64}/);
});
