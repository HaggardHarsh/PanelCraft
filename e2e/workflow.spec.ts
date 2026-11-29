import { expect, test } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test.describe.configure({ mode: 'serial' });
const OUT = join(tmpdir(), 'panelcraft-e2e');
const archivePath = join(OUT, 'demo.panelcraft');

test('demo: edit, scene outfit change, continuity, undo, export, reopen', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const external: string[] = [];
  page.on('request', (r) => {
    const u = r.url();
    if (!u.startsWith('http://localhost') && !u.startsWith('blob:') && !u.startsWith('data:')) external.push(u);
  });

  await page.goto('/');
  await expect(page.getByRole('dialog', { name: 'Welcome to PanelCraft' })).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Open the railway-station demo' }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved locally', { timeout: 10_000 });
  await page.screenshot({ path: join(OUT, 'editor.png') });

  // Edit dialogue in the script; the bubble updates.
  await page.getByLabel('Dialogue for Mira').first().fill('You said you never got my letter.');
  await expect(page.locator('.stage svg text').first()).toContainText('You said you never got');

  // Panel override for Mira's outfit in panel 2.
  await page.locator('.panel-link', { hasText: /^Panel 2$/ }).click();
  await page.getByRole('button', { name: /^Mira:/ }).click();
  await page.locator('#look-outfit').selectOption('blue dress');
  await page.getByRole('button', { name: 'This panel', exact: true }).click();

  // Scene default change: panel 2's override is preserved.
  await page.locator('.panel-link', { hasText: /^Panel 1$/ }).click();
  await page.locator('.stage').click({ position: { x: 2, y: 2 } });
  await page.locator('.panel-link', { hasText: /^Panel 1$/ }).click();
  await page.locator('#scene-outfit-char_arun').selectOption('grey suit');
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText(/Will change/)).toBeVisible();
  await page.screenshot({ path: join(OUT, 'scene-preview.png') });
  await dlg.getByRole('button', { name: /Apply to/ }).click();
  await expect(dlg).toHaveCount(0);

  // Continuity: the demo letter mismatch, resolved as an intentional handoff.
  await page.getByRole('button', { name: /^Continuity/ }).click();
  const issueButtons = page.getByRole('dialog').getByRole('button', { name: 'Resolve…' });
  const n = await issueButtons.count();
  expect(n).toBeGreaterThanOrEqual(2); // outfit override + letter holder
  await issueButtons.last().click();
  await page.getByRole('button', { name: /Make this change intentional/ }).click();
  await page.getByLabel('Author note (optional)').fill('Arun hands over the letter');
  await page.getByRole('button', { name: 'Record story event' }).click();

  // Undo and redo outside text fields.
  await page.locator('.stage').click({ position: { x: 2, y: 2 } });
  await page.keyboard.press('Control+z');
  await expect(page.locator('.toast')).toContainText('Undid');
  await page.keyboard.press('Control+Shift+z');
  await expect(page.locator('.toast')).toContainText('Redid');

  // PNG export.
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export PNG' }).click();
  const png = await dl;
  expect(png.suggestedFilename()).toMatch(/\.png$/);
  await png.saveAs(join(OUT, 'export.png'));

  // Portable project.
  const dl2 = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download project' }).click();
  await (await dl2).saveAs(archivePath);

  // Reader at phone width.
  await page.getByRole('button', { name: 'Reader preview' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: join(OUT, 'reader-390.png') });
  expect(await page.evaluate(() => document.querySelector('.reader')!.scrollWidth <= window.innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: 'Close reader' }).click();

  // Reload and reopen.
  await expect(page.locator('.save-status')).toHaveText('Saved locally', { timeout: 10_000 });
  await page.reload();
  await page.getByRole('button', { name: /^Open The Letter/ }).first().click();
  await expect(page.getByLabel('Dialogue for Mira').first()).toHaveValue('You said you never got my letter.');

  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});

test('portable project imports into a clean profile with all artwork', async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: 'Skip' }).click();
  await page.setInputFiles('input[type=file]', archivePath);
  await expect(page.locator('.save-status')).toHaveText('Saved locally', { timeout: 10_000 });
  await expect(page.locator('.stage svg image').first()).toBeVisible();
  expect(await page.locator('.stage svg rect[stroke-dasharray="8 6"]').count()).toBe(0);
  await page.screenshot({ path: join(OUT, 'imported.png') });
  await ctx.close();
});
