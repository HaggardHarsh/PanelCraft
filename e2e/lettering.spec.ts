import { expect, test } from '@playwright/test';
import { newComic, watch } from './helpers';

test('add captions from Draw, type on the canvas, restyle only one caption, undo each step', async ({ page }) => {
  const w = watch(page);
  await newComic(page, 'Vertical episode', true);
  await page.getByRole('tab', { name: 'Draw' }).click();
  await page.getByRole('button', { name: 'Panel', exact: true }).click();
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const savedStyle = page.getByLabel('Saved style');

  // Insert → Caption opens a text box on the canvas; typing edits the caption.
  await page.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('menuitem', { name: /^Caption/ }).click();
  const inline = page.getByLabel('Balloon text');
  await expect(inline).toBeFocused();
  await inline.fill('Meanwhile, across the city.');
  await page.keyboard.press('Escape');
  await expect(inline).toHaveCount(0);
  await expect(page.locator('#balloon-text')).toHaveValue('Meanwhile, across the city.');
  await expect(undo).toHaveAttribute('title', /Edit text/);

  // A second caption from the panel's "Text in this panel" list.
  await page.getByRole('button', { name: 'Panel 1', exact: true }).click();
  await page.getByRole('group', { name: 'Add text' }).getByRole('button', { name: /Caption/ }).click();
  await expect(page.getByLabel('Balloon text')).toBeFocused();
  await page.keyboard.type('Later.');
  await page.keyboard.press('Escape');
  await expect(page.locator('#balloon-text')).toHaveValue('Later.');

  // Restyling it copies the shared style, so the first caption keeps its look. One undo step.
  await page.getByRole('button', { name: 'Dark box look' }).click();
  await expect(undo).toHaveAttribute('title', /Change lettering design/);
  await expect(savedStyle).toHaveValue(/^style_(?!caption$)/);
  await page.getByRole('button', { name: 'Panel 1', exact: true }).click();
  await page.locator('.letter-item', { hasText: 'Meanwhile' }).click();
  await expect(savedStyle).toHaveValue('style_caption');

  // The Text tool adds a caption where you click.
  await page.keyboard.press('Escape');
  await page.keyboard.press('k');
  const box = (await page.locator('.canvas-base').boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.7);
  await expect(page.getByLabel('Balloon text')).toBeFocused();
  await page.keyboard.type('Click caption');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Panel 1', exact: true }).click();
  await expect(page.locator('.letter-item')).toHaveCount(3);

  await undo.click();
  await undo.click();
  await expect(page.locator('.letter-item')).toHaveCount(2);
  expect(w.errors).toEqual([]);
});
