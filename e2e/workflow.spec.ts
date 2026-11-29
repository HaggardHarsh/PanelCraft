import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test.describe.configure({ mode: 'serial' });
const OUT = join(tmpdir(), 'panelcraft-e2e');
mkdirSync(OUT, { recursive: true });
const archivePath = join(OUT, 'demo.panelcraft');

function watch(page: Page) {
  const errors: string[] = [];
  const external: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('/api/ai') && errors.push(m.text()));
  page.on('request', (r) => {
    const u = r.url();
    if (!u.startsWith('http://localhost') && !u.startsWith('blob:') && !u.startsWith('data:')) external.push(u);
  });
  return { errors, external };
}

async function openDemo(page: Page) {
  await page.goto('/');
  await page.getByRole('dialog').getByRole('button', { name: 'Open the demo' }).click();
  await expect(page.locator('.save-pill')).toHaveText('Saved locally', { timeout: 15_000 });
}

test('write: paste dialogue, stage the cast, edit, scene change, continuity, undo', async ({ page }) => {
  const w = watch(page);
  await openDemo(page);
  await page.screenshot({ path: join(OUT, 'write.png') });

  // Comic Chat interaction: paste a conversation into chapter 2 and the saved cast is staged.
  await page.getByRole('button', { name: /^The new line/ }).click();
  await page.getByRole('button', { name: 'Paste script…' }).first().click();
  await page.getByLabel('Script text').fill('[A new platform, years later.]\nMira: You came back.\nArun: I never left.\n\nCAPTION: Later.\nSFX: Clang');
  await page.getByRole('button', { name: 'Preview panels' }).click();
  await page.getByRole('button', { name: /Stage 2 panels/ }).click();
  await expect(page.getByLabel('Dialogue for Mira').first()).toHaveValue('You came back.');
  await expect(page.locator('.film-item')).toHaveCount(2);

  // Edit dialogue through the balloon (same script line).
  await page.getByRole('button', { name: /^Platform 2/ }).click();
  await page.getByLabel('Dialogue for Mira').first().fill('You said you never got my letter.');

  // Panel-only outfit for Mira in panel 2, then a scene-wide change that preserves it.
  await page.locator('.panel-link', { hasText: /^Panel 2$/ }).click();
  await page.getByRole('button', { name: /^Mira ·/ }).click();
  await page.locator('#look-outfit').selectOption('blue dress');
  await page.getByRole('button', { name: 'This panel', exact: true }).click();
  await page.locator('.panel-link', { hasText: /^Panel 1$/ }).click();
  await page.locator('#sc-outfit-char_arun').selectOption('grey suit');
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText(/Will change/)).toBeVisible();
  await dlg.getByRole('button', { name: /Apply to/ }).click();
  await expect(dlg).toHaveCount(0);

  // Continuity: record the letter handoff as intentional.
  await page.getByRole('button', { name: /^Continuity/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Resolve…' }).first().click();
  await page.getByRole('button', { name: /Record intentional change/ }).click();
  await page.getByLabel('Author note (optional)').fill('Arun hands over the letter');
  await page.getByRole('button', { name: 'Record story event' }).click();

  // Undo / redo outside text fields.
  await page.locator('.statusbar').click();
  await page.keyboard.press('Control+z');
  await expect(page.locator('.toast')).toContainText('Undid');
  await page.keyboard.press('Control+Shift+z');
  await expect(page.locator('.toast')).toContainText('Redid');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('draw: paint a character, save to the library, summon it in a later chapter, reopen', async ({ page }) => {
  const w = watch(page);
  await openDemo(page);
  await page.getByRole('tab', { name: 'Draw' }).click();
  await page.keyboard.press('b');
  const box = (await page.locator('.canvas-base').boundingBox())!;
  for (let s = 0; s < 3; s++) {
    await page.mouse.move(box.x + 120 + s * 30, box.y + 120);
    await page.mouse.down();
    for (let i = 0; i < 20; i++) await page.mouse.move(box.x + 120 + s * 30 + Math.sin(i / 2) * 20, box.y + 120 + i * 10, { steps: 2 });
    await page.mouse.up();
    await page.waitForTimeout(400);
  }
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveAttribute('title', /Paint/);
  await page.screenshot({ path: join(OUT, 'draw.png') });

  // Create a character from the painted layer (the layer stays selected after painting).
  await page.getByRole('button', { name: /Create character from selected layers/ }).click();
  const cc = page.getByRole('dialog');
  await expect(cc.getByAltText('Exactly what will be saved')).toBeVisible({ timeout: 10_000 });
  await cc.getByLabel('Name', { exact: true }).fill('Kai');
  await cc.getByLabel(/Traits to carry forward/).fill('round glasses');
  await cc.getByLabel('Place in the current panel').uncheck();
  await cc.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.char-head', { hasText: 'Kai' })).toBeVisible();

  // Jump to chapter 2, add a panel, summon Kai from the Cast drawer.
  await page.getByRole('tab', { name: 'Write' }).click();
  await page.getByRole('button', { name: /^The new line/ }).click();
  await page.getByRole('button', { name: 'Add an empty panel' }).click();
  await page.getByRole('tab', { name: 'Draw' }).click();
  const kai = page.locator('.char-head', { hasText: 'Kai' });
  if ((await kai.getAttribute('aria-expanded')) !== 'true') await kai.click();
  await page.getByRole('list', { name: 'Kai variants' }).getByRole('listitem').first().click();
  await expect(page.locator('.toast')).toContainText('Placed Kai');
  await expect(page.locator('.layer-row', { hasText: 'Kai' })).toBeVisible();

  // Reload: the library and the placement survive.
  await expect(page.locator('.save-pill')).toHaveText('Saved locally', { timeout: 10_000 });
  await page.reload();
  await page.getByRole('button', { name: /^Open The Letter/ }).first().click();
  await page.getByRole('tab', { name: 'Draw' }).click();
  await expect(page.locator('.char-head', { hasText: 'Kai' })).toBeVisible();
  expect(w.errors).toEqual([]);
});

test('publish: webtoon strip export and portable project download', async ({ page }) => {
  const w = watch(page);
  await openDemo(page);
  await page.getByRole('tab', { name: 'Publish' }).click();
  await page.getByRole('tab', { name: /Webtoon strips/ }).click();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export strips' }).click();
  expect((await dl).suggestedFilename()).toMatch(/\.png$/);
  await page.getByRole('tab', { name: /Print pages/ }).click();
  await page.getByRole('button', { name: /Create print layout/ }).click();
  const pdf = page.waitForEvent('download');
  await page.getByRole('button', { name: /^PDF/ }).click();
  expect((await pdf).suggestedFilename()).toMatch(/\.pdf$/);
  await page.getByRole('button', { name: 'File' }).click();
  const proj = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: /Download project/ }).click();
  await (await proj).saveAs(archivePath);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('portable project restores in a clean profile with all artwork', async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/');
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await page.setInputFiles('input[type=file]', archivePath);
  await expect(page.locator('.save-pill')).toHaveText('Saved locally', { timeout: 15_000 });
  await expect(page.locator('.canvas-base')).toBeVisible();
  await page.screenshot({ path: join(OUT, 'restored.png') });
  await ctx.close();
});

test('reopens offline after the first visit (service worker cache)', async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/');
  await page.getByRole('dialog').getByRole('button', { name: 'Open the demo' }).click();
  await expect(page.locator('.save-pill')).toHaveText('Saved locally', { timeout: 15_000 });
  await page.waitForFunction(() => navigator.serviceWorker?.controller !== null || navigator.serviceWorker.ready.then(() => true), null, { timeout: 15_000 });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await ctx.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: /Draw your cast once/ })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: /^Open The Letter/ }).first().click();
  await expect(page.locator('.canvas-base')).toBeVisible();
  await ctx.close();
});
