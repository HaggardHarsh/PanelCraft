import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newComic, openDemo, watch, openProjects } from './helpers';

test.describe.configure({ mode: 'serial' });
const OUT = join(tmpdir(), 'panelcraft-e2e');
mkdirSync(OUT, { recursive: true });
const archivePath = join(OUT, 'demo.panelcraft');

test('home shows no demo until asked; a new comic starts blank', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Start creating' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Artwork library' }).getByRole('button', { name: /^View / })).toHaveCount(3);
  await expect(page.getByRole('textbox', { name: 'Dialogue' })).toHaveCount(0);
  await expect(page.getByText(/No comics yet/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Start creating' }).click();
  await page.getByRole('dialog', { name: 'New comic' }).getByRole('tab', { name: 'Manhwa / webtoon' }).click();
  await page.getByRole('dialog', { name: 'New comic' }).getByRole('button', { name: /Vertical episode \(WEBTOON/ }).click();
  await page.getByRole('dialog', { name: 'New comic' }).getByRole('button', { name: 'Start blank' }).click();
  await expect(page.locator('.save-pill')).toHaveText('Saved locally', { timeout: 15_000 });
  await page.getByRole('tab', { name: 'Draw' }).click();
  await expect(page.getByText(/No characters yet/)).toBeVisible();
  await expect(page.locator('.film-item')).toHaveCount(0);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('demo gallery offers several demos and opens one as a new comic', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Browse demos' }).click();
  const gallery = page.getByRole('dialog', { name: 'Demo comics' });
  await expect(gallery.getByRole('button', { name: /^Open demo / })).toHaveCount(5);
  await expect(gallery.locator('.demo-cover img')).toHaveCount(5, { timeout: 30_000 });
  await page.screenshot({ path: join(OUT, 'gallery.png') });
  await gallery.getByRole('button', { name: 'Open demo Gate Breaker' }).click();
  await expect(page.locator('.save-pill')).toHaveText('Saved locally', { timeout: 20_000 });
  await expect(page.getByLabel('Project title')).toHaveValue('Gate Breaker');
  await expect(page.locator('.film-item')).toHaveCount(7);
  await page.getByRole('button', { name: 'Back to projects' }).click();
  await openProjects(page);
  await expect(page.getByRole('button', { name: 'Open Gate Breaker' })).toBeVisible();
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('write: paste a chat with new speakers → stand-in cast → edit → undo', async ({ page }) => {
  const w = watch(page);
  await newComic(page);
  await page.getByRole('button', { name: 'Paste script…' }).first().click();
  await page.getByLabel('Script text').fill('[Two friends at a bus stop.]\nKai: You came back.\nMina: I never left.\n\nCAPTION: Later.\nSFX: Clang');
  await page.getByRole('button', { name: 'Preview panels' }).click();
  await expect(page.getByLabel('Character for speaker Kai')).toHaveValue(/^new:/);
  await expect(page.locator('.chip', { hasText: 'new character' })).toHaveCount(2);
  await page.getByRole('button', { name: /Stage 2 panels/ }).click();
  await expect(page.getByLabel('Dialogue for Kai').first()).toHaveValue('You came back.');
  await expect(page.locator('.film-item')).toHaveCount(2);
  // One undo step for the whole import, including the new cast.
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveAttribute('title', /new characters/);

  // Edit dialogue through the script line (the balloon re-wraps from the same line).
  await page.getByLabel('Dialogue for Mina').first().fill('I never really left.');
  await page.getByRole('tab', { name: 'Draw' }).click();
  await expect(page.locator('.char-head', { hasText: 'Kai' })).toBeVisible();
  await expect(page.locator('.char-head', { hasText: 'Mina' })).toBeVisible();
  await page.screenshot({ path: join(OUT, 'stand-ins.png') });

  await page.locator('.statusbar').click();
  await page.keyboard.press('Control+z');
  await expect(page.locator('.toast')).toContainText('Undid');
  await page.keyboard.press('Control+Shift+z');
  await expect(page.locator('.toast')).toContainText('Redid');
  expect(w.errors).toEqual([]);
});

test('demo: resolve the continuity mismatch and set a panel-only look', async ({ page }) => {
  const w = watch(page);
  await openDemo(page);
  await page.getByRole('button', { name: /^Continuity/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Resolve…' }).first().click();
  await page.getByRole('button', { name: /Record intentional change/ }).click();
  await page.getByLabel('Author note (optional)').fill('Jiwoo hands the letter back');
  await page.getByRole('button', { name: 'Record story event' }).click();
  await expect(page.getByRole('button', { name: /^Continuity/ }).locator('.chip.warn')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Draw' }).click();
  await page.getByRole('button', { name: 'Panel 2', exact: true }).click();
  await page.locator('.layer-row', { hasText: 'Haneul' }).click();
  await page.locator('#look-expression').selectOption('smile');
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveAttribute('title', /look|Look|expression/i);
  expect(w.errors).toEqual([]);
});

test('draw: paint, create a character, summon it in a new panel, reload keeps it', async ({ page }) => {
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

  await page.getByRole('button', { name: /Create character from selected layers/ }).click();
  const cc = page.getByRole('dialog');
  await expect(cc.getByAltText('Exactly what will be saved')).toBeVisible({ timeout: 10_000 });
  await cc.getByLabel('Name', { exact: true }).fill('Kai');
  await cc.getByLabel(/Traits to carry forward/).fill('round glasses');
  await cc.getByLabel('Place in the current panel').uncheck();
  await cc.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.char-head', { hasText: 'Kai' })).toBeVisible();

  // A new chapter with an empty panel, then summon Kai from the Cast drawer.
  await page.getByRole('tab', { name: 'Write' }).click();
  await page.getByRole('button', { name: /^Chapter$/ }).click();
  await page.getByRole('button', { name: 'Add an empty panel' }).click();
  await page.getByRole('tab', { name: 'Draw' }).click();
  const kai = page.locator('.char-head', { hasText: 'Kai' });
  if ((await kai.getAttribute('aria-expanded')) !== 'true') await kai.click();
  await page.getByRole('list', { name: 'Kai variants' }).getByRole('listitem').first().click();
  await expect(page.locator('.toast')).toContainText('Placed Kai');
  await expect(page.locator('.layer-row', { hasText: 'Kai' })).toBeVisible();

  await expect(page.locator('.save-pill')).toHaveText('Saved locally', { timeout: 10_000 });
  await page.reload();
  await page.getByRole('tab', { name: 'Draw' }).click();
  await expect(page.locator('.char-head', { hasText: 'Kai' })).toBeVisible();
  expect(w.errors).toEqual([]);
});

test('art library: backdrop, panel effect, overlay and prop in a blank comic', async ({ page }) => {
  const w = watch(page);
  await newComic(page);
  await page.getByRole('tab', { name: 'Write' }).click();
  await page.getByRole('button', { name: 'Add an empty panel' }).click();
  await page.getByRole('tab', { name: 'Draw' }).click();
  const insert = async (tab: string, name: string) => {
    await page.getByRole('button', { name: 'Insert' }).click();
    await page.getByRole('menuitem', { name: /from the library/ }).click();
    const d = page.getByRole('dialog', { name: 'Art library' });
    await d.getByRole('tab', { name: tab }).click();
    await d.getByRole('button', { name: new RegExp(name) }).click();
    await d.getByRole('button', { name: /^(Insert|Use as scene backdrop)$/ }).click();
    await expect(d).toHaveCount(0);
  };
  await insert('Backdrops', 'Neon alley');
  await insert('Panel effects', 'Focus lines');
  await insert('Overlays', 'Rain');
  await insert('Props', 'Data chip');
  for (const n of ['Focus lines', 'Rain', 'Data chip']) await expect(page.locator('.layer-row', { hasText: n })).toBeVisible();
  await page.locator('.layer-row', { hasText: 'Background' }).click();
  await expect(page.getByLabel('Artwork', { exact: true })).toHaveValue(/[0-9a-f]{64}/);
  await page.screenshot({ path: join(OUT, 'art-library.png') });
  expect(w.errors).toEqual([]);
});

test('publish: webtoon strip export and portable project download', async ({ page }) => {
  const w = watch(page);
  await openDemo(page);
  await page.getByRole('tab', { name: 'Publish' }).click();
  await page.getByRole('tab', { name: /Webtoon strips/ }).click();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export strips' }).click();
  expect((await dl).suggestedFilename()).toMatch(/\.(png|zip)$/);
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
  await page.setInputFiles('input[type=file]', archivePath);
  await expect(page.locator('.save-pill')).toHaveText('Saved locally', { timeout: 15_000 });
  await expect(page.locator('.canvas-base')).toBeVisible();
  await page.getByRole('tab', { name: 'Draw' }).click();
  await expect(page.locator('.char-head', { hasText: 'Haneul' })).toBeVisible();
  await page.screenshot({ path: join(OUT, 'restored.png') });
  await ctx.close();
});

test('reopens offline after the first visit (service worker cache)', async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await openDemo(page, 'Neon Requiem');
  await page.waitForFunction(() => navigator.serviceWorker?.controller !== null || navigator.serviceWorker.ready.then(() => true), null, { timeout: 15_000 });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await ctx.setOffline(true);
  await page.reload();
  // The reloaded tab reopens its project from local storage without the network.
  await expect(page.locator('.canvas-base')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Back to projects' }).click();
  await page.getByRole('button', { name: 'Browse demos' }).click();
  await expect(page.getByRole('button', { name: /^Open demo / })).toHaveCount(5);
  await ctx.close();
});
