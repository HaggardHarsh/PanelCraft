import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDemo } from './helpers';

const OUT = join(tmpdir(), 'panelcraft-e2e');
mkdirSync(OUT, { recursive: true });
const PY = process.env.PSD_READER_PYTHON ?? '/tmp/psdvenv/bin/python';

test('layered PSD export is readable by psd-tools and re-imports into PanelCraft', async ({ page }) => {
  test.skip(!existsSync(PY), 'Independent PSD reader (psd-tools) not installed');
  await openDemo(page);
  await page.getByRole('tab', { name: 'Draw' }).click();

  // Paint layer with multiply blend, 60% opacity, a mask, inside a group; a clipped layer above it; a hidden layer.
  await page.keyboard.press('b');
  const box = (await page.locator('.canvas-base').boundingBox())!;
  await page.mouse.move(box.x + 60, box.y + 200);
  await page.mouse.down();
  for (let i = 0; i < 25; i++) await page.mouse.move(box.x + 60 + i * 14, box.y + 200 + (i % 5) * 8, { steps: 2 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveAttribute('title', /Paint/);
  await page.getByLabel('Name', { exact: true }).fill('Ink wash');
  await page.getByLabel('Name', { exact: true }).blur();
  await page.getByLabel('Blend').selectOption('multiply');
  await page.getByRole('slider', { name: 'Opacity', exact: true }).fill('60');
  await page.getByRole('button', { name: 'Add mask' }).click();
  await page.getByRole('button', { name: 'Group selected layers' }).click();
  // A mask on the group itself (regression: group masks were dropped).
  await page.locator('.layer-row', { hasText: /^Group/ }).first().click();
  await page.getByRole('button', { name: 'Add mask' }).click();
  await page.locator('.layer-row', { hasText: 'Ink wash' }).click();
  await page.getByRole('button', { name: 'New paint layer' }).click();
  await page.getByLabel('Clip to layer below').check();
  await page.getByRole('button', { name: 'New paint layer' }).click();
  await page.locator('.layer-row[aria-selected="true"] button.vis').click();

  await page.getByRole('button', { name: 'File' }).click();
  await page.getByRole('menuitem', { name: /Photoshop/ }).click();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export current panel' }).click();
  const psdPath = join(OUT, 'panel.psd');
  await (await dl).saveAs(psdPath);

  const script = `
import json, sys
from psd_tools import PSDImage
psd = PSDImage.open(sys.argv[1])
def walk(layers, depth=0):
    out = []
    for l in layers:
        e = {"name": l.name, "kind": l.kind, "visible": l.visible, "opacity": l.opacity, "blend": str(l.blend_mode).split('.')[-1], "clipping": bool(getattr(l, 'clipping', False)), "mask": l.mask is not None, "depth": depth}
        out.append(e)
        if l.is_group(): out += walk(l, depth + 1)
    return out
comp = psd.composite()
print(json.dumps({"mode": str(psd.color_mode), "depth": psd.depth, "size": psd.size, "layers": walk(psd), "composite": comp.size if comp else None}))
`;
  const scriptPath = join(OUT, 'read_psd.py');
  writeFileSync(scriptPath, script);
  const info = JSON.parse(execFileSync(PY, [scriptPath, psdPath], { encoding: 'utf8' }));
  writeFileSync(join(OUT, 'psd-reader.json'), JSON.stringify(info, null, 2));
  expect(info.depth).toBe(8);
  expect(['3', 'RGB', 'ColorMode.RGB']).toContain(String(info.mode));
  expect(info.size).toEqual([1600, 1800]);
  const by = (n: string) => info.layers.find((l: { name: string }) => l.name === n);
  expect(by('Group').kind).toBe('group');
  expect(by('Group').mask).toBe(true);
  expect(by('Ink wash').depth).toBe(1);
  expect(by('Ink wash').blend.toUpperCase()).toBe('MULTIPLY');
  expect(by('Ink wash').opacity).toBeGreaterThan(145);
  expect(by('Ink wash').opacity).toBeLessThan(160);
  expect(by('Ink wash').mask).toBe(true);
  expect(info.layers.some((l: { clipping: boolean }) => l.clipping)).toBe(true);
  expect(info.layers.some((l: { visible: boolean }) => !l.visible)).toBe(true);
  for (const n of ['Haneul', 'Jiwoo', 'Background', 'Caption', 'Falling petals']) expect(by(n), n).toBeTruthy();
  // The letter is hidden in panel 1, so it has no pixels and is not exported.
  expect(by('Love letter')).toBeUndefined();
  expect(info.composite).toEqual([1600, 1800]);

  // Re-import the PSD into a new panel.
  await page.getByRole('dialog').getByLabel('Choose a PSD file').setInputFiles(psdPath);
  await expect(page.getByRole('button', { name: 'Import into a new panel' })).toBeEnabled({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Import into a new panel' }).click();
  await expect(page.locator('.toast')).toContainText('Imported');
  await expect(page.locator('.layer-row', { hasText: 'Ink wash' })).toBeVisible();
  await expect(page.locator('.layer-row', { hasText: 'Ink wash' }).locator('.mask-chip')).toBeVisible();
});

test('print-page PSD matches the print page size and carries crop marks', async ({ page }) => {
  test.skip(!existsSync(PY), 'Independent PSD reader (psd-tools) not installed');
  await openDemo(page);
  await page.getByRole('tab', { name: 'Publish' }).click();
  await page.getByRole('tab', { name: /Print pages/ }).click();
  await page.getByRole('button', { name: /Create print layout/ }).click();
  const png = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Pages as PNG' }).click();
  const pngPath = join(OUT, 'page-png.zip');
  await (await png).saveAs(pngPath);
  await page.getByRole('button', { name: 'File' }).click();
  await page.getByRole('menuitem', { name: /Photoshop/ }).click();
  await expect(page.getByRole('dialog').getByText(/Episode 1: The Note/)).toBeVisible();
  const dl = page.waitForEvent('download');
  await page.getByRole('dialog').getByRole('button', { name: /^Export \d+ pages?/ }).click();
  const zipPath = join(OUT, 'pages-psd.zip');
  await (await dl).saveAs(zipPath);
  const script = `
import json, sys, zipfile, io
from psd_tools import PSDImage
from PIL import Image
def first(path, ext):
    z = zipfile.ZipFile(path) if zipfile.is_zipfile(path) else None
    if z is None: return open(path, 'rb').read()
    name = sorted(n for n in z.namelist() if n.endswith(ext))[0]
    return z.read(name)
psd = PSDImage.open(io.BytesIO(first(sys.argv[1], '.psd')))
png = Image.open(io.BytesIO(first(sys.argv[2], '.png')))
print(json.dumps({"size": psd.size, "png": png.size, "names": [l.name for l in psd]}))
`;
  const scriptPath = join(OUT, 'read_pages.py');
  writeFileSync(scriptPath, script);
  const info = JSON.parse(execFileSync(PY, [scriptPath, zipPath, pngPath], { encoding: 'utf8' }));
  expect(info.names).toContain('Crop marks');
  expect(info.names.some((n: string) => /^Panel \d+$/.test(n))).toBe(true);
  expect(info.size).toEqual(info.png);
});
