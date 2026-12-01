import { expect, test } from '@playwright/test';
import { watch, openProjects } from './helpers';

test('edit a featured balloon, reopen offline, then make a fresh copy', async ({ page, context }) => {
  const observed = watch(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Letter a comic' }).click();
  await page.getByRole('button', { name: /Edit this panel · 2/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#balloon-text')).toHaveValue('Do you hear that?');
  await page.locator('#balloon-text').fill('A storm is coming.');
  await page.getByRole('button', { name: 'Back to projects' }).click();
  await openProjects(page);
  await expect(page.locator('.comic-cover img')).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload();
  await openProjects(page);
  await page.getByRole('button', { name: 'Open Before the wave' }).click();
  await page.getByRole('tab', { name: 'Write' }).click();
  await expect(page.getByLabel('Dialogue for Fisher').first()).toHaveValue('A storm is coming.');
  await page.getByRole('button', { name: 'Back to projects' }).click();
  await expect(page.getByRole('heading', { name: 'PanelCraft Studio' })).toBeVisible();
  await page.getByRole('button', { name: 'Letter a comic' }).click();
  await page.getByRole('button', { name: /Edit this panel · 2/ }).click();
  await expect(page.locator('#balloon-text')).toHaveValue('Do you hear that?');
  expect(observed.errors).toEqual([]);
});

test('page drawing, panel editing, archive and print share a single layout', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Letter a comic' }).click();
  await page.getByRole('button', { name: /Edit this panel · 2/ }).click();
  await page.getByRole('button', { name: 'Draw on Page' }).click();
  await expect(page.locator('.frame-mark')).toHaveCount(3);
  await page.getByRole('button', { name: 'Ink across panels' }).click();
  const paper = await page.getByRole('application', { name: 'Draw page ink' }).boundingBox();
  if (!paper) throw Error('Page surface missing');
  await page.mouse.move(paper.x + 15, paper.y + 30);
  await page.mouse.down();
  await page.mouse.move(paper.x + paper.width - 20, paper.y + paper.height - 30, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('.page-ink polyline')).toHaveCount(1);
  await page.getByRole('button', { name: 'Draw Panel by Panel', exact: true }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Draw on Page', exact: true }).click();
  await expect(page.locator('.page-ink polyline')).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo' }).click();
  await page.getByRole('tab', { name: 'Publish' }).click();
  await page.getByRole('tab', { name: /Print pages/ }).click();
  await expect(page.getByLabel('Page width (mm)')).toHaveValue('182');
  await expect(page.locator('.page-ink polyline')).toHaveCount(1);
  await page.getByRole('button', { name: 'File', exact: true }).click();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: /Download project/ }).click();
  const archive = await (await downloaded).path();
  await page.getByRole('button', { name: 'Back to projects' }).click();
  await page.getByLabel('Import a PanelCraft project file').setInputFiles(archive!);
  await page.getByRole('tab', { name: 'Publish' }).click();
  await page.getByRole('tab', { name: /Print pages/ }).click();
  await expect(page.locator('.page-ink polyline')).toHaveCount(1);
});

test('catalog supports repeated scoped insertions and undo', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Letter a comic' }).click();
  await page.getByRole('button', { name: /Edit this panel · 1/ }).click();
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  const d = page.getByRole('dialog', { name: 'Artwork catalog' });
  for (const query of ['classroom windows', 'short sword', 'lightning branches']) {
    await d.getByLabel('Search the catalog').fill(query);
    await d.getByLabel('Catalog entries').getByRole('button').first().click();
    if (query === 'classroom windows') await d.getByLabel('Apply backdrop to').selectOption('panel');
    await d.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect(page.locator('.toast')).toContainText('licence record');
    await expect(d).toBeVisible();
  }
  await d.getByRole('button', { name: 'Close', exact: true }).click();
  const layers = page.locator('.layer-row');
  const count = await layers.count();
  for (let i = 1; i <= 2; i++) {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(layers).toHaveCount(count - i);
  }
  await page.locator('.layer-row', { hasText: 'Background' }).click();
  const background = page.getByLabel('Artwork', { exact: true });
  await expect(background).toHaveValue(/^[a-f0-9]{64}$/);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(background).toHaveValue('');
});

test('a vertical Manhua has an editable episode and a phone reader', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start creating' }).click();
  await page.getByRole('tab', { name: 'Manhua' }).click();
  await page.getByRole('button', { name: /Manhua vertical scroll/ }).click();
  await expect(page.getByRole('img', { name: /layout preview/ })).toBeVisible();
  await page.getByRole('button', { name: 'Start from sample' }).click();
  await page.getByRole('button', { name: 'Episode', exact: true }).click();
  await expect(page.getByLabel('Edit vertical episode')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Back to projects' }).click();
  await openProjects(page);
  await page.getByRole('button', { name: 'Open Untitled comic' }).click();
  await expect(page.getByLabel('Reader preview')).toBeVisible();
  await page.getByRole('button', { name: 'Edit panel 1', exact: true }).click();
  await page.getByRole('button', { name: 'Layers', exact: true }).click();
  await expect(page.getByLabel('Layers and properties')).toBeVisible();
  await page.getByRole('button', { name: 'Close drawer' }).click();
  await expect(page.getByLabel('Layers and properties')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('home lettering updates the preview and carries edits into the new comic', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Letter a comic' }).click();
  await page.getByLabel('Dialogue', { exact: true }).fill('The tide is turning.');
  await expect(page.locator('.spread-panel').nth(2)).toContainText('The tide is turning.');
  await page.getByRole('button', { name: 'Preview panel 1' }).click();
  await page.getByLabel('Caption', { exact: true }).fill('Early that morning.');
  await page.getByRole('button', { name: 'Edit this comic' }).click();
  await expect(page.locator('#balloon-text')).toHaveValue('Early that morning.');
  await page.getByRole('tab', { name: 'Write' }).click();
  await expect(page.getByLabel('Dialogue for Fisher').last()).toHaveValue('The tide is turning.');
});

test('home shortcuts open the matching sample or browse artwork without creating a project', async ({ page }) => {
  await page.goto('/');
  const modal = page.getByRole('dialog');
  for (const [name, family, layout] of [
    ['Manga', 'Manga', 'classic'],
    ['Manhwa', 'Manhwa / webtoon', 'episode-opener'],
    ['Manhua', 'Manhua', 'dialogue'],
    ['Western', 'Western / custom', 'six-panel'],
  ]) {
    await page.getByRole('region', { name: 'Format starters' }).getByRole('button', { name: new RegExp(name) }).click();
    await expect(modal.getByRole('tab', { name: family, exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(modal.getByLabel('Sample layout')).toHaveValue(layout);
    await page.keyboard.press('Escape');
  }
  await page.getByRole('button', { name: 'Characters', exact: true }).click();
  await expect(modal.getByRole('tab', { name: 'Cast' })).toHaveAttribute('aria-selected', 'true');
  await modal.getByLabel('Catalog entries').getByRole('button').first().click();
  await modal.getByRole('button', { name: 'Add to favorites' }).click();
  await expect(modal.getByRole('button', { name: 'Insert', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Browse all' }).click();
  await modal.getByRole('tab', { name: 'Favorites' }).click();
  await expect(modal.getByLabel('Catalog entries').getByRole('button')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(await openProjects(page)).toContainText('No comics yet.');
});

test('saved comics stay in the drawer and return keyboard focus when closed', async ({ page }) => {
  await page.goto('/');
  for (let i = 0; i < 4; i++) {
    await page.getByRole('button', { name: 'Letter a comic' }).click();
    await page.getByRole('button', { name: 'Edit this comic' }).click();
    await page.getByRole('button', { name: 'Back to projects' }).click();
  }
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const drawer = await openProjects(page);
  await expect(drawer.getByRole('listitem')).toHaveCount(4);
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Continue with your projects' })).toBeFocused();
});

test('gallery pieces open their own catalog record and restore focus on close', async ({ page }) => {
  await page.goto('/');
  for (const [title, artist] of [['Swamp at sunset', 'JAP'], ['Dragon portrait', 'MetaShinryu'], ['Sudden shower', 'Utagawa Hiroshige']]) {
    const opener = page.getByRole('button', { name: `View ${title} by ${artist}` });
    await opener.click();
    const details = page.getByLabel('Entry details');
    await expect(details.getByRole('heading', { name: new RegExp(title) })).toBeVisible();
    await expect(details).toContainText(artist);
    await expect(details.getByRole('link', { name: /CC/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(opener).toBeFocused();
  }
  await expect(await openProjects(page)).toContainText('No comics yet.');
});

test('the landing page leads to creation, AI details, and contact on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('PanelCraft Studio');
  await page.getByRole('button', { name: 'Start creating' }).click();
  await expect(page.getByRole('dialog', { name: 'New comic' })).toBeVisible();
  await page.keyboard.press('Escape');
  const ai = page.getByRole('region', { name: 'AI in the studio' });
  await ai.getByText('How AI drafts work').click();
  await expect(ai.getByText(/AI service is connected/)).toBeVisible();
  await page.getByRole('link', { name: 'About', exact: true }).click();
  const footer = page.getByRole('contentinfo');
  await expect(footer.getByRole('heading', { name: 'Contact' })).toBeInViewport();
  await expect(footer.getByRole('link', { name: 'harshit989111@gmail.com' })).toHaveAttribute('href', 'mailto:harshit989111@gmail.com');
});

test('homepage dialogs isolate the background and restore keyboard focus', async ({ page }) => {
  await page.goto('/');
  for (const name of ['Start creating', 'Browse all', 'Browse demos', 'Letter a comic', 'About the studio']) {
    const opener = page.getByRole('button', { name, exact: true });
    await opener.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.locator('.home-inner')).toHaveJSProperty('inert', true);
    await opener.evaluate((button) => button.focus());
    await expect.poll(() => page.getByRole('dialog').evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('main')).toBeVisible();
    await expect(opener).toBeFocused();
  }
});

test('format and catalog tabs follow arrow keys, wrap, and use one tab stop', async ({ page }) => {
  await page.goto('/');
  for (const [opener, group, first, second] of [
    ['Start creating', 'Comic family', 'Manga', 'Manhwa / webtoon'],
    ['Browse all', 'Category', 'All', 'Favorites'],
  ]) {
    await page.getByRole('button', { name: opener }).click();
    const tabs = page.getByRole('tablist', { name: group }).getByRole('tab');
    await tabs.first().focus();
    await page.keyboard.press('ArrowLeft');
    await expect(tabs.last()).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: first, exact: true, selected: true })).toBeFocused();
    await page.keyboard.press('End');
    await expect(tabs.last()).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: second, exact: true, selected: true })).toBeFocused();
    await expect(page.getByRole('tabpanel', { name: second, exact: true })).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(tabs.nth(2)).not.toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(tabs.nth(1)).toBeFocused();
    await page.keyboard.press('Escape');
  }
});

test('cancel and delete return focus inside the project drawer, including after the last deletion', async ({ page }) => {
  await page.goto('/');
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: 'Letter a comic' }).click();
    await page.getByRole('button', { name: 'Edit this comic' }).click();
    await page.getByRole('button', { name: 'Back to projects' }).click();
  }
  const drawer = await openProjects(page);
  const rows = drawer.getByRole('listitem');
  const remove = rows.nth(1).getByRole('button', { name: /^Delete / });
  await remove.click();
  await page.keyboard.press('Escape');
  await expect(remove).toBeFocused();
  for (const index of [1, 1, 0]) {
    await rows.nth(index).getByRole('button', { name: /^Delete / }).click();
    await page.getByRole('button', { name: 'Delete permanently' }).click();
    if (index === 1) await expect(rows.last().getByRole('button', { name: /^Open / })).toBeFocused();
  }
  await expect(drawer.getByRole('button', { name: 'Close dialog' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(drawer.getByRole('button', { name: 'Import .panelcraft' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'Continue with your projects' })).toBeFocused();
});

test('the projects fragment opens a single drawer and Escape focuses its link', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start creating' }).click();
  await page.goto('/#projects');
  await expect(page.getByRole('dialog', { name: 'Your projects' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'Continue with your projects' })).toBeFocused();
  await expect(page).not.toHaveURL(/#projects$/);
});

test('homepage artwork credits and bundled font licenses open offline', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }));
    }
  });
  await context.setOffline(true);
  await page.getByRole('button', { name: 'About the studio' }).click();
  const opensCredits = context.waitForEvent('page');
  await page.getByRole('link', { name: 'Homepage artwork credits' }).click();
  const credits = await opensCredits;
  await expect(credits.locator('body')).toContainText('Breaking wave — Katsushika Hokusai');
  const opensLicenses = context.waitForEvent('page');
  await page.getByRole('link', { name: 'Font licenses' }).click();
  const licenses = await opensLicenses;
  await expect(licenses.getByRole('heading', { name: 'Bundled font licenses' })).toBeVisible();
  await licenses.getByRole('link', { name: 'Comic Neue' }).click();
  await expect(licenses.locator('body')).toContainText('SIL OPEN FONT LICENSE');
});
