// Portability: catalog art (backdrop, character, weapon, effect) survives drawing, undo/redo, offline
// reopen and restore in a clean profile, with matching artwork and credits.
import { expect, test, type Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newComic, watch } from './helpers';

test.describe.configure({ mode: 'serial' });
const OUT = join(tmpdir(), 'panelcraft-e2e');
const A = join(OUT, 'catalog-a.panelcraft');
const B = join(OUT, 'catalog-b.panelcraft');

async function insertFromCatalog(page: Page, tab: string, search: string) {
  await page.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('menuitem', { name: /Open artwork catalog/ }).click();
  const d = page.getByRole('dialog', { name: 'Artwork catalog' });
  await d.getByRole('tab', { name: tab }).click();
  await d.getByLabel('Search the catalog').fill(search);
  await d.getByRole('list', { name: 'Catalog entries' }).getByRole('button').first().click();
  await expect(d.getByLabel('Entry details')).toContainText('Licence');
  await d.getByRole('button', { name: 'Insert', exact: true }).click();
  await expect(d).toHaveCount(0, { timeout: 20_000 });
}

async function downloadProject(page: Page, path: string) {
  await page.getByRole('button', { name: 'File' }).click();
  const dl = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: /Download project/ }).click();
  await (await dl).saveAs(path);
  const files = unzipSync(new Uint8Array(readFileSync(path)));
  const project = JSON.parse(strFromU8(files['project.json']));
  const licensed = Object.values(project.assets as Record<string, { hash: string; license?: { catalogEntryId: string } }>)
    .filter((a) => a.license)
    .map((a) => `${a.license!.catalogEntryId}:${a.hash}`)
    .sort();
  const art = Object.keys(files).filter((f) => f.startsWith('assets/')).sort();
  return { credits: files['CREDITS.txt'] ? strFromU8(files['CREDITS.txt']) : '', licensed, art };
}

test('insert catalog art, draw over it, undo/redo, reopen offline, restore in a clean profile', async ({ page, context, browser }) => {
  const w = watch(page);
  await newComic(page, 'Vertical episode', true);
  await page.getByRole('tab', { name: 'Draw' }).click();
  await insertFromCatalog(page, 'Backgrounds', 'classroom windows');
  await insertFromCatalog(page, 'Cast', 'kuudere');
  await expect(page.locator('.char-head', { hasText: 'Kuudere student' })).toBeVisible();
  await insertFromCatalog(page, 'Props & weapons', 'short sword');
  await insertFromCatalog(page, 'Effects & powers', 'lightning');
  for (const n of ['Kuudere student', 'Short sword', 'Lightning branches']) await expect(page.locator('.layer-row', { hasText: n })).toBeVisible();

  // Draw over the art, then undo and redo the stroke.
  await page.keyboard.press('b');
  const box = (await page.locator('.canvas-base').boundingBox())!;
  await page.mouse.move(box.x + 100, box.y + 100);
  await page.mouse.down();
  for (let i = 0; i < 15; i++) await page.mouse.move(box.x + 100 + i * 12, box.y + 100 + i * 8, { steps: 2 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveAttribute('title', /Paint/);
  await page.locator('.statusbar').click();
  await page.keyboard.press('Control+z');
  await expect(page.locator('.toast')).toContainText('Undid: Paint');
  await page.keyboard.press('Control+Shift+z');
  await expect(page.locator('.toast')).toContainText('Redid: Paint');
  await page.screenshot({ path: join(OUT, 'catalog-inserted.png') });

  // Credits are listed in Publish for attribution-required art (the kuudere kit is CC BY 4.0).
  await page.getByRole('tab', { name: 'Publish' }).click();
  await expect(page.getByLabel('Artwork credits')).toContainText('credit required');
  await expect(page.locator('.save-pill')).toHaveText('Saved locally', { timeout: 15_000 });
  const a = await downloadProject(page, A);
  expect(a.licensed.length).toBeGreaterThanOrEqual(4);
  expect(a.credits).toContain('LisadiKaprio');
  expect(a.credits).toContain('CC BY 4.0');

  // Reopen offline: the art comes from local storage.
  await page.evaluate(() => navigator.serviceWorker?.ready);
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('tab', { name: 'Draw' }).click();
  await expect(page.locator('.char-head', { hasText: 'Kuudere student' })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.layer-row', { hasText: 'Lightning branches' })).toBeVisible();
  await context.setOffline(false);
  expect(w.errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|Failed to fetch/.test(e))).toEqual([]);

  // Restore in a clean profile and export again: the same art and the same credits.
  const ctx = await browser.newContext();
  const fresh = await ctx.newPage();
  await fresh.goto('/');
  await fresh.setInputFiles('input[type=file]', A);
  await expect(fresh.locator('.save-pill')).toHaveText('Saved locally', { timeout: 20_000 });
  await fresh.getByRole('tab', { name: 'Draw' }).click();
  await expect(fresh.locator('.char-head', { hasText: 'Kuudere student' })).toBeVisible();
  const b = await downloadProject(fresh, B);
  expect(b.licensed).toEqual(a.licensed);
  expect(b.art).toEqual(a.art);
  expect(b.credits).toBe(a.credits.replace(/“[^”]*”/, b.credits.match(/“[^”]*”/)![0]));
  await ctx.close();
});

test('crop an inserted character by dragging an edge, then restore the full figure', async ({ page }) => {
  await newComic(page, 'Vertical episode', true);
  await page.getByRole('tab', { name: 'Draw' }).click();
  await page.getByRole('button', { name: 'Episode', exact: true }).click();
  await insertFromCatalog(page, 'Cast', 'kuudere');
  await page.locator('.layer-row', { hasText: 'Kuudere student' }).click();
  const crop = page.getByLabel('Crop', { exact: true });
  const pixels = () => page.locator('.canvas-base').evaluate((el) => (el as HTMLCanvasElement).toDataURL());
  const dialog = page.getByRole('dialog', { name: 'Crop Kuudere student' });
  await crop.selectOption('custom');
  const edge = dialog.getByRole('slider', { name: 'bottom crop edge' });
  await expect(dialog.locator('image')).toHaveAttribute('href', /^blob:/);
  const stage = (await dialog.locator('.character-crop-stage').boundingBox())!;
  const handle = (await edge.boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height * 0.55, { steps: 5 });
  await page.mouse.up();
  await expect(edge).toHaveAttribute('aria-valuenow', '55');
  await edge.press('ArrowUp');
  await expect(edge).toHaveAttribute('aria-valuenow', '54');
  const full = await pixels();
  await dialog.getByRole('button', { name: 'Apply crop' }).click();
  await expect(crop).toHaveValue('custom');
  await expect.poll(async () => (await pixels()) !== full).toBe(true);
  const cropped = await pixels();
  await page.getByRole('button', { name: 'Edit crop…' }).click();
  await edge.press('End');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(await pixels() === cropped).toBe(true);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(crop).toHaveValue('none');
  await expect.poll(async () => (await pixels()) === full).toBe(true);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect.poll(async () => (await pixels()) === cropped).toBe(true);
  await crop.selectOption('none');
  await expect.poll(async () => (await pixels()) === full).toBe(true);
});

test('resize a cropped character on the canvas and undo the entire drag', async ({ page }) => {
  await newComic(page, 'Vertical episode', true);
  await page.getByRole('tab', { name: 'Draw' }).click();
  await insertFromCatalog(page, 'Cast', 'kuudere');
  await page.locator('.layer-row', { hasText: 'Kuudere student' }).click();
  await page.getByLabel('Crop', { exact: true }).selectOption('head');
  const scale = page.getByRole('spinbutton', { name: 'Scale', exact: true });
  const initialScale = await scale.inputValue();
  const startDrag = async (corner: string, ratio: number) => {
    const handle = page.locator(`[data-resize-corner="${corner}"]`);
    await handle.scrollIntoViewIfNeeded();
    const box = (await page.locator('.canvas-overlay .sel-box').boundingBox())!;
    const h = (await handle.boundingBox())!;
    const x = h.x + h.width / 2;
    const y = h.y + h.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + box.width * ratio * (corner.endsWith('right') ? 1 : -1),
      y + box.height * ratio * (corner.startsWith('bottom') ? 1 : -1), { steps: 5 });
    await expect.poll(async () => (await page.locator('.sel-box').boundingBox())!.width / box.width).toBeCloseTo(1 + ratio, 1);
  };
  await page.getByRole('button', { name: 'Panel', exact: true }).click();
  const pixels = () => page.locator('.canvas-base').evaluate((el) => (el as HTMLCanvasElement).toDataURL());
  const original = await pixels();
  await startDrag('bottom-right', 0.25);
  await expect.poll(async () => (await pixels()) !== original).toBe(true);
  expect(await scale.inputValue()).toBe(initialScale);
  await page.mouse.up();
  expect(Number(await scale.inputValue())).toBeCloseTo(Number(initialScale) * 1.25, 1);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(scale).toHaveValue(initialScale);
  await expect(page.getByLabel('Crop', { exact: true })).toHaveValue('head');

  await page.getByRole('button', { name: 'Episode', exact: true }).click();
  await startDrag('top-left', -0.3);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(scale).toHaveValue(initialScale);
  await startDrag('top-left', -0.3);
  await page.mouse.up();
  expect(Number(await scale.inputValue())).toBeCloseTo(Number(initialScale) * 0.7, 1);
  await page.getByRole('checkbox', { name: 'Lock', exact: true }).check();
  await expect(page.locator('[data-resize-corner]')).toHaveCount(0);
});

test('background insertion, zoom and crop are local to one panel and survive reopening', async ({ page }) => {
  await newComic(page, 'Vertical episode', true);
  await page.getByRole('tab', { name: 'Draw' }).click();
  const film = page.locator('.filmstrip');
  const background = page.locator('.layer-row', { hasText: 'Background' });
  await insertFromCatalog(page, 'Backgrounds', 'classroom windows');
  const artwork = page.getByLabel('Artwork', { exact: true });
  const hash = await artwork.inputValue();
  expect(hash).toMatch(/^[a-f0-9]{64}$/);
  await page.getByRole('slider', { name: 'Zoom', exact: true }).fill('1.5');
  await expect(page.getByRole('spinbutton', { name: 'Scale', exact: true })).toHaveValue('1.5');
  await page.getByRole('button', { name: 'Crop artwork…' }).click();
  const crop = page.getByRole('dialog', { name: /^Crop / });
  await crop.getByRole('slider', { name: 'left crop edge' }).press('ArrowRight');
  await crop.getByRole('button', { name: 'Apply crop' }).click();
  await expect(page.getByRole('button', { name: 'Reset crop' })).toBeVisible();
  await film.getByRole('button', { name: 'Panel 2', exact: true }).click();
  await background.click();
  await expect(artwork).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Reset crop' })).toHaveCount(0);
  await expect(page.locator('.save-pill')).toHaveText('Saved locally');
  await page.reload();
  await page.getByRole('tab', { name: 'Draw' }).click();
  await film.getByRole('button', { name: 'Panel 1', exact: true }).click();
  await background.click();
  await expect(artwork).toHaveValue(hash);
  await expect(page.getByRole('spinbutton', { name: 'Scale', exact: true })).toHaveValue('1.5');
  await expect(page.getByRole('button', { name: 'Reset crop' })).toBeVisible();
});

test('select, move and resize the backdrop directly on the panel', async ({ page }) => {
  await newComic(page, 'Vertical episode', true);
  await page.getByRole('tab', { name: 'Draw' }).click();
  await page.getByRole('button', { name: 'Panel', exact: true }).click();
  await insertFromCatalog(page, 'Backgrounds', 'classroom windows');
  const scale = page.getByRole('spinbutton', { name: 'Scale', exact: true });
  await scale.fill('0.25');
  await scale.press('Enter');
  const bounds = () => page.locator('.sel-box').boundingBox();
  const initial = (await bounds())!;
  const center = { x: initial.x + initial.width / 2, y: initial.y + initial.height / 2 };
  await page.locator('.film-item').first().click();
  await expect(page.locator('.sel-box')).toHaveCount(0);
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x + 20, center.y + 30, { steps: 5 });
  await expect.poll(async () => (await bounds())?.x).toBeCloseTo(initial.x + 20, 0);
  await page.mouse.up();
  await expect(page.getByRole('spinbutton', { name: 'Offset X', exact: true })).not.toHaveValue('0');
  const moved = (await bounds())!;
  const corner = (await page.locator('[data-resize-corner="bottom-right"]').boundingBox())!;
  const x = corner.x + corner.width / 2, y = corner.y + corner.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + moved.width / 4, y + moved.height / 4, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => Number(await scale.inputValue())).toBeCloseTo(0.3125, 2);
  const resized = (await bounds())!;
  expect(resized.x).toBeCloseTo(moved.x, 0);
  expect(resized.y).toBeCloseTo(moved.y, 0);
  expect(resized.width / moved.width).toBeCloseTo(1.25, 2);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(scale).toHaveValue('0.25');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByRole('spinbutton', { name: 'Offset X', exact: true })).toHaveValue('0');
  await page.getByRole('checkbox', { name: 'Lock', exact: true }).check();
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x + 25, center.y + 25);
  await page.mouse.up();
  await expect(page.locator('[data-resize-corner]')).toHaveCount(0);
  await expect(page.getByRole('spinbutton', { name: 'Offset X', exact: true })).toHaveValue('0');
});
