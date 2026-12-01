import { openProjects } from './helpers';
import { expect, test } from '@playwright/test';
import { cpus, totalmem } from 'node:os';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Measurement run (not a pass/fail benchmark). Results are written to docs/performance-results.json.
test('performance: 100-panel project and a painted 4096 px panel', async ({ page, browserName }) => {
  test.setTimeout(300_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Start creating' }).click();
  await page.getByRole('dialog', { name: 'New comic' }).getByRole('tab', { name: 'Manhwa / webtoon' }).click();
  await page.getByRole('dialog', { name: 'New comic' }).getByRole('button', { name: /Vertical episode \(WEBTOON/ }).click();
  await page.getByRole('dialog', { name: 'New comic' }).getByRole('button', { name: 'Start blank' }).click();
  await expect(page.locator('.save-pill')).toHaveText(/Saved locally|Unsaved changes|Saving/, { timeout: 15_000 });

  await page.getByRole('tab', { name: 'Write' }).click();

  // 100 panels across 2 scenes via paste (beats of two lines each).
  const beats = (n: number, off: number) => Array.from({ length: n }, (_, i) => `[Beat ${i + off}]\nKai: Line ${i + off} for the long chapter.\nMina: Reply ${i + off}.`).join('\n\n');
  for (const [n, off] of [
    [50, 1],
    [50, 51],
  ]) {
    if (off > 1) {
      await page.locator('.nav-scenes').first().getByRole('button', { name: 'Scene', exact: true }).click();
      await expect(page.locator('.film-item')).toHaveCount(0);
    }
    await page.getByRole('button', { name: 'Paste script…' }).first().click();
    await page.getByLabel('Script text').fill(beats(n, off));
    await page.getByRole('button', { name: 'Preview panels' }).click();
    const t0 = Date.now();
    await page.getByRole('button', { name: /Stage 50 panels/ }).click();
    await expect(page.locator('.film-item')).toHaveCount(50, { timeout: 60_000 });
    console.log(`staged 50 panels in ${Date.now() - t0} ms`);
  }
  const typing = await page.evaluate(async () => {
    const ta = document.querySelector<HTMLTextAreaElement>('textarea[aria-label^="Dialogue for"]')!;
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t = performance.now();
      ta.focus();
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      setter.call(ta, ta.value + 'x');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    return { median: times[10], p95: times[18] };
  });

  // Painted panel at 4096 px wide (density 5.12 on a fresh project before painting).
  await page.getByRole('button', { name: 'Back to projects' }).click();
  await openProjects(page);
  await page.getByRole('button', { name: 'Open Untitled comic' }).first().click();
  await page.getByRole('tab', { name: 'Write' }).click();
  const big = await page.evaluate(() => (window as unknown as { __pc: { panels: () => number } }).__pc.panels());
  console.log('panels in big project', big);
  await page.getByRole('button', { name: 'Back to projects' }).click();
  await page.getByRole('button', { name: 'Start creating' }).click();
  await page.getByRole('dialog', { name: 'New comic' }).getByRole('tab', { name: 'Manhwa / webtoon' }).click();
  await page.getByRole('dialog', { name: 'New comic' }).getByRole('button', { name: /Vertical episode \(WEBTOON/ }).click();
  await page.getByRole('dialog', { name: 'New comic' }).getByRole('button', { name: 'Start blank' }).click();
  await page.getByRole('tab', { name: 'Write' }).click();
  await page.getByRole('button', { name: 'Add an empty panel' }).click();
  // Set density through the domain command exposed for diagnostics.
  await page.evaluate(() => (window as unknown as { __pc?: { dispatch: (c: unknown) => unknown } }).__pc?.dispatch({ type: 'setCanvas', density: 5.12 }));
  await page.getByRole('tab', { name: 'Draw' }).click();
  await page.keyboard.press('b');
  const box = (await page.locator('.canvas-base').boundingBox())!;
  const strokes: number[] = [];
  for (let s = 0; s < 8; s++) {
    await page.mouse.move(box.x + 40, box.y + 40 + s * 40);
    const t = Date.now();
    await page.mouse.down();
    for (let i = 0; i < 40; i++) await page.mouse.move(box.x + 40 + i * 15, box.y + 40 + s * 40 + Math.sin(i) * 10);
    await page.mouse.up();
    await expect(page.getByRole('button', { name: 'Undo' })).toHaveAttribute('title', /Paint/);
    await expect(page.locator('.viewport-busy')).toHaveCount(0, { timeout: 30_000 });
    strokes.push(Date.now() - t);
  }
  const rasterWidth = await page.evaluate(() => (window as unknown as { __pc?: { raster: () => number } }).__pc?.raster());
  // Export the 100-panel project as webtoon strips.
  await page.getByRole('button', { name: 'Back to projects' }).click();
  await openProjects(page);
  await page.getByRole('button', { name: 'Open Untitled comic' }).nth(1).click();
  await page.getByRole('tab', { name: 'Publish' }).click();
  await page.getByRole('tab', { name: /Webtoon strips/ }).click();
  const t1 = Date.now();
  const dl = page.waitForEvent('download', { timeout: 240_000 });
  await page.getByRole('button', { name: 'Export strips' }).click();
  await dl;
  const exportMs = Date.now() - t1;
  const result = {
    measuredAt: new Date().toISOString(),
    browser: `${browserName} ${page.context().browser()?.version()}`,
    hardware: { cpu: cpus()[0]?.model, cores: cpus().length, memoryGiB: Math.round(totalmem() / 2 ** 30) },
    hundredPanelProject: { panels: big, typingToFrameMs: typing, webtoonExportMs: exportMs },
    paintedPanel: { rasterWidthPx: rasterWidth ?? null, strokeCommitMs: strokes, medianStrokeCommitMs: [...strokes].sort((a, b) => a - b)[Math.floor(strokes.length / 2)] },
    note: 'Stroke time includes pointer input replay at Playwright speed plus tile encoding and commit. Measured headless; real-pen feedback is drawn on a live canvas before commit.',
  };
  mkdirSync('docs', { recursive: true });
  writeFileSync(process.env.PANELCRAFT_PERF_RESULTS || join('docs', 'performance-results.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
});
