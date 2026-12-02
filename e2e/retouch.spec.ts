import { expect, test } from '@playwright/test';
import { newComic } from './helpers';

test('warp and smudge edit the stamped pixels, with live feedback, cancellation and one undo per drag', async ({ page }) => {
  await newComic(page, 'Vertical episode', true);
  await page.getByRole('tab', { name: 'Draw' }).click();
  await page.getByRole('button', { name: 'Panel', exact: true }).click();
  const encoded = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 240;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(0, 0, 120, 240);
    ctx.fillStyle = '#0000ff';
    ctx.fillRect(120, 0, 120, 240);
    return c.toDataURL().split(',')[1];
  });
  await page.getByRole('button', { name: 'Add image layer…' }).click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByLabel('Choose image files')
    .setInputFiles({ name: 'Ink.png', mimeType: 'image/png', buffer: Buffer.from(encoded, 'base64') });
  await dialog.getByRole('button', { name: /^Add( 1 layer)?$/ }).click();
  await page.getByRole('button', { name: 'Stamp visible' }).click();
  await expect(page.getByRole('treeitem', { name: 'Visible artwork, paint layer' })).toHaveAttribute('aria-selected', 'true');
  const opacity = page.getByRole('spinbutton', { name: 'Layer opacity (%)', exact: true });
  await opacity.fill('73');
  await opacity.press('Enter');
  await expect(page.getByRole('slider', { name: 'Opacity', exact: true })).toHaveValue('73');
  await opacity.fill('100');
  await opacity.press('Enter');
  const canvas = page.locator('.canvas-base');
  const edge = await canvas.evaluate((el: HTMLCanvasElement) => {
    const pixels = el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data;
    const box = el.getBoundingClientRect();
    for (let y = Math.floor(el.height / 2); y < el.height; y++) {
      for (let x = 5; x < el.width - 5; x++) {
        const i = (y * el.width + x) * 4;
        if (pixels[i - 16] > 245 && pixels[i - 14] < 10 && pixels[i + 18] > 245 && pixels[i + 16] < 10)
          return { x: box.left + (x * box.width) / el.width, y: box.top + (y * box.height) / el.height };
      }
    }
    throw Error('Color boundary missing from the rendered panel');
  });
  const snapshot = () => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL());
  const before = await snapshot();
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  for (const [tool, label] of [
    ['Warp push', 'Warp pixels'],
    ['Smudge', 'Smudge pixels'],
  ]) {
    await page.getByRole('button', { name: tool, exact: true }).click();
    await page.getByLabel('Retouch diameter').fill('120');
    await page.getByLabel('Retouch diameter').press('Enter');
    await page.mouse.move(edge.x - 8, edge.y);
    await page.mouse.down();
    await page.mouse.move(edge.x + 12, edge.y, { steps: 4 });
    await expect
      .poll(() => page.locator('.canvas-live').evaluate((el: HTMLCanvasElement) => el.getContext('2d')!.getImageData(1, 1, 1, 1).data[3]))
      .toBe(255);
    await page.mouse.up();
    await expect(undo).toHaveAttribute('title', new RegExp(label));
    await expect.poll(async () => (await snapshot()) !== before).toBe(true);
    const after = await snapshot();
    await undo.click();
    await expect.poll(async () => (await snapshot()) === before).toBe(true);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect.poll(async () => (await snapshot()) === after).toBe(true);
    await undo.click();
    await expect.poll(async () => (await snapshot()) === before).toBe(true);
  }
  await page.mouse.move(edge.x - 6, edge.y);
  await page.mouse.down();
  await page.mouse.move(edge.x + 10, edge.y);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect.poll(async () => (await snapshot()) === before).toBe(true);
  await expect(page.getByRole('button', { name: 'Redo', exact: true })).toBeEnabled();
});
