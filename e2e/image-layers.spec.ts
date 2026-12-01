import { test, expect } from '@playwright/test';
import { newComic } from './helpers';

test('two uploaded files become independent image layers in one undo step', async ({ page }) => {
  await newComic(page, 'Vertical episode', true);
  await page.getByRole('tab', { name: 'Draw' }).click();
  await page.getByRole('button', { name: 'Panel', exact: true }).click();
  const uploads = [];
  for (const [name, color] of [['Sun', '#ff0000'], ['Sky', '#0000ff']]) {
    const base64 = await page.evaluate((fill) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 128;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, 128, 128);
      return canvas.toDataURL().split(',')[1];
    }, color);
    uploads.push({ name: name + '.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') });
  }

  await page.keyboard.press('b');
  await page.getByRole('button', { name: 'Add image layer…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add image layers' });
  const files = dialog.getByLabel('Choose image files');
  await files.setInputFiles([uploads[0], { name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('invalid') }]);
  await expect(dialog.getByRole('alert')).toContainText('broken.png');
  await expect(dialog.getByRole('button', { name: 'Add', exact: true })).toBeDisabled();
  await files.setInputFiles(uploads);
  await expect(dialog.getByRole('listitem')).toHaveCount(2);
  await dialog.getByRole('button', { name: 'Add 2 layers' }).click();

  const sun = page.getByRole('treeitem', { name: 'Sun, image layer', exact: true });
  const sky = page.getByRole('treeitem', { name: 'Sky, image layer', exact: true });
  await expect(sky).toHaveAttribute('aria-selected', 'true');
  await expect(sun).toBeVisible();
  await expect(page.locator('[data-resize-corner]')).toHaveCount(4);
  const centerPixel = () => page.locator('canvas.canvas-base').evaluate((el) => {
    const canvas = el as HTMLCanvasElement;
    return Array.from(canvas.getContext('2d')!.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data).slice(0, 3);
  });
  await expect.poll(centerPixel).toEqual([0, 0, 255]);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(sky).toHaveCount(0);
  await expect(sun).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await sky.click();
  const x = page.getByRole('spinbutton', { name: 'X', exact: true });
  await x.fill('600');
  await x.press('Enter');
  await expect.poll(centerPixel).toEqual([255, 0, 0]);
  await sun.click();
  await expect(x).toHaveValue('400');
  await expect(page.locator('.save-pill')).toHaveText('Saved locally');
  await page.reload();
  await page.getByRole('tab', { name: 'Draw' }).click();
  await sky.click();
  await expect(x).toHaveValue('600');
  await expect(sun).toBeVisible();
});

test('stack two catalog backdrops as image layers without replacing the panel background', async ({ page }) => {
  await newComic(page, 'Vertical episode', true);
  await page.getByRole('tab', { name: 'Draw' }).click();
  await page.getByRole('button', { name: 'Add image layer…' }).click();
  await page.getByRole('button', { name: 'Browse artwork catalog…' }).click();
  const catalog = page.getByRole('dialog', { name: 'Artwork catalog' });
  for (const name of ['Classroom windows', 'School lockers']) {
    await catalog.getByLabel('Search the catalog').fill(name);
    await catalog.getByRole('list', { name: 'Catalog entries' }).getByRole('button').first().click();
    await catalog.getByRole('button', { name: 'Add image layer', exact: true }).click();
    await expect(catalog.getByRole('status').filter({ hasText: name + ' inserted' })).toBeVisible();
  }
  await catalog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('treeitem', { name: 'School lockers, image layer' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('treeitem', { name: 'Classroom windows, image layer' })).toBeVisible();
  await page.getByRole('treeitem', { name: 'Background, background layer' }).click();
  await expect(page.getByLabel('Artwork', { exact: true })).toHaveValue('');
});
