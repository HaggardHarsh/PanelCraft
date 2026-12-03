// The two reference formats: a right-to-left B5 manga page and a WEBTOON vertical episode.
import { expect, test, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newComic, watch } from './helpers';

const OUT = join(tmpdir(), 'panelcraft-e2e');
const pngSize = (b: Uint8Array) => ({ w: new DataView(b.buffer, b.byteOffset).getUint32(16), h: new DataView(b.buffer, b.byteOffset).getUint32(20) });
const files = (path: string) => {
  const raw = new Uint8Array(readFileSync(path));
  return raw[0] === 0x50 ? Object.values(unzipSync(raw)) : [raw];
};
async function strokeAt(page: Page, x: number, y: number) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 0; i < 12; i++) await page.mouse.move(x + i * 6, y + (i % 4) * 5, { steps: 2 });
  await page.mouse.up();
}

test('manga B5: draw on the page, switch to panel view, same layer and undo; export at 600 PPI', async ({ page }) => {
  const w = watch(page);
  await newComic(page, 'Manga print (JIS B5)', true);
  await page.getByRole('tab', { name: 'Draw' }).click();
  await expect(page.getByRole('button', { name: 'Draw on Page' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('application', { name: /Page 1 of 1/ })).toBeVisible();
  await expect(page.locator('.page-base[data-ready]')).toHaveCount(1);
  await page.waitForTimeout(300); // Let the fit-to-viewport size settle.
  // Frame 1 is the top-right frame (right-to-left reading).
  const f1 = page.locator('.frame-mark').first();
  const f2 = page.locator('.frame-mark').nth(1);
  const b1 = (await f1.locator('rect').boundingBox())!;
  const b2 = (await f2.locator('rect').boundingBox())!;
  expect(b1.x).toBeGreaterThan(b2.x);
  await page.screenshot({ path: join(OUT, 'manga-page.png') });

  await page.keyboard.press('b');
  const r1 = (await f1.locator('rect').boundingBox())!;
  await strokeAt(page, r1.x + 30, r1.y + 40);
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveAttribute('title', /Paint/);
  // The stroke went into panel 1's layers: Draw Panel by Panel shows the same layer selected.
  await page.getByRole('button', { name: 'Draw Panel by Panel' }).click();
  await expect(page.locator('.layer-row', { hasText: 'Page ink' })).toBeVisible();
  await expect(page.locator('.layer-row[aria-selected="true"]')).toContainText('Page ink');
  // Paint in panel view too, then undo it from the page view: one history for both views.
  const tiles = () => page.evaluate(() => (window as unknown as { __pc: { tiles: () => string } }).__pc.tiles());
  const afterOne = await tiles();
  const box = (await page.locator('.canvas-base').boundingBox())!;
  await strokeAt(page, box.x + 200, box.y + 200);
  await expect.poll(tiles).not.toBe(afterOne);
  await page.getByRole('button', { name: 'Draw on Page' }).click();
  await page.locator('.statusbar').click();
  await page.keyboard.press('Control+z');
  await expect(page.locator('.toast')).toContainText('Undid: Paint');
  await expect.poll(tiles).toBe(afterOne);

  // Pages export at the B5 sheet size: 200 × 275 mm at 600 PPI.
  await page.getByRole('tab', { name: 'Publish' }).click();
  await page.getByRole('tab', { name: /Print pages/ }).click();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Pages as PNG' }).click();
  const path = join(OUT, 'manga-pages');
  await (await dl).saveAs(path);
  const [png] = files(path);
  expect(pngSize(png)).toEqual({ w: 4724, h: 6496 });
  const pdf = page.waitForEvent('download');
  await page.getByRole('button', { name: /^PDF/ }).click();
  expect((await pdf).suggestedFilename()).toMatch(/\.pdf$/);
  expect(w.errors).toEqual([]);
});

test('vertical episode: WEBTOON CANVAS strips are 800 px wide and at most 1,280 px high', async ({ page }) => {
  const w = watch(page);
  await newComic(page, 'Vertical episode', true);
  await expect(page.locator('.film-item')).toHaveCount(5);
  await page.getByRole('tab', { name: 'Draw' }).click();
  await expect(page.getByRole('button', { name: 'Draw on Page' })).toHaveCount(0);
  await page.keyboard.press('b');
  const box = (await page.locator('.canvas-base').boundingBox())!;
  await strokeAt(page, box.x + 100, box.y + 100);
  await page.getByRole('tab', { name: 'Publish' }).click();
  await page.getByRole('tab', { name: /Webtoon strips/ }).click();
  await expect(page.getByLabel('Export destination')).toContainText('WEBTOON CANVAS: 800 px wide, slices up to 1280 px high');
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export strips' }).click();
  const path = join(OUT, 'vertical-strips');
  await (await dl).saveAs(path);
  const out = files(path).map(pngSize);
  expect(out.length).toBeGreaterThan(1);
  for (const s of out) {
    expect(s.w).toBe(800);
    expect(s.h).toBeLessThanOrEqual(1280);
  }
  // Panels plus gaps: 4400 + 440 = 4840 px of strip in total.
  expect(out.reduce((a, s) => a + s.h, 0)).toBe(4840);
  expect(w.errors).toEqual([]);
});

test('add a splash page, then browse pages; Tapas profile shows its limits', async ({ page }) => {
  await newComic(page, 'Manga print (A5)', true);
  await page.getByRole('tab', { name: 'Draw' }).click();
  await page.getByRole('button', { name: 'Add page with layout' }).click();
  await page.getByRole('dialog', { name: 'Add a page' }).getByRole('button', { name: /^Splash page/ }).click();
  await expect(page.getByRole('application', { name: /Page 2 of 2/ })).toBeVisible();
  await expect(page.locator('.frame-mark')).toHaveCount(1);
  await page.getByRole('button', { name: 'Previous page' }).click();
  await expect(page.getByRole('application', { name: /Page 1 of 2/ })).toBeVisible();
  await expect(page.locator('.frame-mark')).toHaveCount(5);
  await page.getByRole('button', { name: 'Back to projects' }).click();
  await expect(page.getByRole('button', { name: 'Start creating' })).toBeVisible();

  await newComic(page, 'Vertical episode (Tapas)', true);
  await page.getByRole('tab', { name: 'Publish' }).click();
  await page.getByRole('tab', { name: /Webtoon strips/ }).click();
  await expect(page.getByLabel('Export destination')).toContainText('Tapas: 940 px wide');
  await expect(page.getByLabel('Export destination')).toContainText('10 MB per file');
});

test('blank US comic: added pages and panels can always be seen and drawn on', async ({ page }) => {
  const w = watch(page);
  await newComic(page, 'US Letter comic');
  await page.getByRole('tab', { name: 'Draw' }).click();

  // The filmstrip "+" asks for a layout and shows the new page.
  await page.getByRole('button', { name: 'Add page', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: 'Add a page' });
  await expect(chooser.getByRole('button', { name: /panels?$/ })).toHaveCount(6);
  await chooser.getByRole('button', { name: /^Four-panel grid, 4 panels/ }).click();
  await expect(chooser).toHaveCount(0);
  await expect(page.getByRole('application', { name: /Page 1 of 1/ })).toBeVisible();
  await expect(page.locator('.frame-mark')).toHaveCount(4);
  await expect(page.locator('.film-item')).toHaveCount(4);

  // Clicking a frame selects its panel; a brush stroke paints into it (one undo step).
  await expect(page.locator('.page-base[data-ready]')).toHaveCount(1);
  await page.waitForTimeout(300);
  await page.keyboard.press('b');
  const box = (await page.locator('.frame-mark rect').nth(3).boundingBox())!;
  const tiles = () => page.evaluate(() => (window as unknown as { __pc: { tiles: () => string } }).__pc.tiles());
  const before = await tiles();
  await strokeAt(page, box.x + box.width / 3, box.y + box.height / 2);
  await expect.poll(tiles).not.toBe(before);
  await expect(page.locator('.film-item[aria-current="true"]')).toHaveAccessibleName('Panel 4');
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveAttribute('title', /Paint/);

  // A panel added outside any page (script, older projects) is shown on its own with a fix.
  await page.getByRole('tab', { name: 'Write' }).click();
  await page.evaluate(() => (window as unknown as { __pc: { dispatch: (c: unknown) => unknown } }).__pc.dispatch({ type: 'insertBeat', sceneId: 'sc_1', index: 4 }));
  await page.getByRole('tab', { name: 'Draw' }).click();
  await page.getByRole('button', { name: 'Panel 5', exact: true }).click();
  await expect(page.getByText('Panel 5 is not on a page yet.')).toBeVisible();
  await expect(page.locator('.page-viewport')).toHaveCount(0);
  await expect(page.locator('.canvas-base')).toBeVisible();
  await expect(page.locator('.film-item.off-page')).toHaveCount(1);
  await page.getByRole('button', { name: 'Put it on a new page' }).click();
  await expect(page.getByRole('application', { name: /Page 2 of 2/ })).toBeVisible();
  await expect(page.locator('.frame-mark')).toHaveCount(1);
  await expect(page.locator('.film-item.off-page')).toHaveCount(0);
  expect(w.errors).toEqual([]);
});
