// Regression tests for reported bugs.
import { expect, test } from '@playwright/test';
import { newComic, openDemo, watch, openProjects } from './helpers';

test('reloading right after an edit keeps it (field still focused, autosave not yet run)', async ({ page }) => {
  const w = watch(page);
  const dialogs: string[] = [];
  page.on('dialog', (d) => (dialogs.push(d.type()), void d.accept()));
  await newComic(page);
  const title = page.getByLabel('Project title');
  await title.fill('Kept across reload');
  // No blur and no wait: the edit is only in the field when the page goes away.
  await page.reload();
  await expect(page.getByLabel('Project title')).toHaveValue('Kept across reload', { timeout: 15_000 });

  // A committed command, reloaded before the debounced autosave.
  await page.getByRole('button', { name: 'Add an empty panel' }).click();
  await page.reload();
  await expect(page.locator('.save-pill')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('tab', { name: 'Draw' }).click();
  await expect(page.locator('.film-item')).toHaveCount(1);
  // The snapshot succeeded, so the author was never asked to confirm leaving.
  expect(dialogs).toEqual([]);
  expect(w.errors).toEqual([]);
});

test('Ctrl+S confirms only a real save and reports a conflict', async ({ page, context }) => {
  await newComic(page);
  await page.getByLabel('Project title').fill('Shared comic');
  await page.getByLabel('Project title').press('Enter');
  await page.getByLabel('Project title').focus();
  await page.keyboard.press('Control+s');
  await expect(page.locator('.toast')).toContainText('Saved in this browser');

  // Another tab saves a newer version; this tab's next save must not claim success.
  const other = await context.newPage();
  await other.goto('/');
  await openProjects(other);
  await other.getByRole('button', { name: 'Open Shared comic' }).click();
  await other.getByRole('button', { name: 'Add an empty panel' }).click();
  await expect(other.locator('.save-pill')).toHaveText('Saved locally', { timeout: 10_000 });

  await page.getByRole('button', { name: 'Add an empty panel' }).click();
  await page.locator('.statusbar').click();
  await page.keyboard.press('Control+s');
  await expect(page.locator('.toast.error').first()).toContainText(/Not saved|Another tab/);
  await expect(page.locator('.toast').filter({ hasText: 'Saved in this browser' })).toHaveCount(0);
});

test('print layouts and exports follow the selected chapter', async ({ page }) => {
  await openDemo(page);
  // Chapter 2 with two panels.
  await page.getByRole('button', { name: /^Chapter$/ }).click();
  await page.getByRole('button', { name: 'Paste script…' }).first().click();
  await page.getByLabel('Script text').fill('Haneul: Chapter two.\n\nJiwoo: Still here.');
  await page.getByRole('button', { name: 'Preview panels' }).click();
  await page.getByRole('button', { name: /Stage 2 panels/ }).click();

  await page.getByRole('tab', { name: 'Publish' }).click();
  await page.getByRole('tab', { name: /Print pages/ }).click();
  const chapter = page.getByLabel('Chapter', { exact: true });
  await chapter.selectOption({ label: 'Episode 1: The Note (6 panels)' });
  await page.getByRole('button', { name: /Create print layout/ }).click();
  await expect(page.getByRole('button', { name: /^Slot on page/ })).toHaveCount(6);
  // Switching chapters must not keep showing (or exporting) chapter 1's layout.
  await chapter.selectOption({ label: 'Chapter 2 (2 panels)' });
  await expect(page.getByRole('button', { name: /Create print layout/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Slot on page/ })).toHaveCount(0);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('button', { name: 'Export PSD…' }).click();
  const psd = page.getByRole('dialog', { name: 'Export PSD' });
  await expect(psd.getByRole('heading', { name: 'Chapter 2' })).toBeVisible();
  await expect(psd.getByRole('option')).toHaveCount(2);
  await expect(psd.getByRole('button', { name: /^Export \d+ pages?/ })).toHaveCount(0);
  await psd.getByRole('combobox', { name: 'Panel', exact: true }).selectOption({ index: 1 });
  const psdFile = page.waitForEvent('download');
  await psd.getByRole('button', { name: 'Export panel as PSD' }).click();
  expect((await psdFile).suggestedFilename()).toMatch(/chapter-2-panel-2\.psd$/i);
  await psd.getByRole('button', { name: 'Close', exact: true }).click();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: /Create print layout/ }).click();
  await expect(page.getByRole('button', { name: /^Slot on page/ })).toHaveCount(2);
  const pdf = page.waitForEvent('download');
  await page.getByRole('button', { name: /^PDF/ }).click();
  expect((await pdf).suggestedFilename()).toMatch(/chapter-2.*\.pdf$/i);
  await chapter.selectOption({ label: 'Episode 1: The Note (6 panels)' });
  await expect(page.getByRole('button', { name: /^Slot on page/ })).toHaveCount(6);
});

test('undo moves adjustment sliders back', async ({ page }) => {
  await openDemo(page);
  await page.getByRole('tab', { name: 'Draw' }).click();
  await page.getByRole('button', { name: 'New adjustment layer' }).click();
  await page.getByRole('menuitem', { name: 'Brightness / contrast' }).click();
  const slider = page.getByRole('slider', { name: 'Brightness' });
  await slider.fill('40');
  await expect(slider).toHaveValue('40');
  await page.locator('.statusbar').click();
  await page.keyboard.press('Control+z');
  await expect(page.locator('.toast')).toContainText('Undid');
  await expect(slider).toHaveValue('0');
  await page.keyboard.press('Control+Shift+z');
  await expect(slider).toHaveValue('40');
});

test('a scene backdrop changes only the selected scene when the location is shared', async ({ page }) => {
  await newComic(page);
  const backdrop = async (name: string) => {
    await page.getByRole('button', { name: 'Insert' }).click();
    await page.getByRole('menuitem', { name: /from the library/ }).click();
    const d = page.getByRole('dialog', { name: 'Art library' });
    await d.getByRole('button', { name: new RegExp(name) }).click();
    await d.getByLabel('Apply backdrop to').selectOption('scene');
    await d.getByRole('button', { name: 'Use as scene backdrop' }).click();
    await expect(d).toHaveCount(0);
  };
  await page.getByRole('button', { name: 'Add an empty panel' }).click();
  await page.getByRole('tab', { name: 'Draw' }).click();
  await backdrop('Neon alley');
  await page.getByRole('tab', { name: 'Write' }).click();
  await page.locator('.nav-scenes').first().getByRole('button', { name: 'Scene', exact: true }).click();
  await page.getByRole('button', { name: 'Add an empty panel' }).click();
  await page.getByRole('tab', { name: 'Draw' }).click();
  // Scene 2 inherited the location, so it shows Neon alley too.
  await expect(page.locator('#scene-bg option:checked')).toHaveText('Neon alley');
  await backdrop('School rooftop');
  await expect(page.locator('#scene-bg option:checked')).toHaveText('School rooftop at sunset');
  await page.getByRole('tab', { name: 'Write' }).click();
  await page.getByRole('button', { name: /^Scene 1/ }).click();
  await page.getByRole('tab', { name: 'Draw' }).click();
  await expect(page.locator('#scene-bg option:checked')).toHaveText('Neon alley');
});
