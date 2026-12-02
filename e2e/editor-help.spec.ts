import { expect, test } from '@playwright/test';
import { openDemo } from './helpers';

test('keyboard workspace tabs and searchable help lead to the current comic’s warnings', async ({ page }) => {
  await openDemo(page);
  const tabs = page.getByRole('tablist', { name: 'Workspace', exact: true });
  await tabs.getByRole('tab', { name: 'Write' }).click();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.getByRole('tab', { name: 'Draw' })).toBeFocused();
  await expect(page.getByRole('tabpanel', { name: 'draw', exact: true })).toBeVisible();

  const help = page.getByRole('button', { name: 'Help', exact: true });
  await help.click();
  const dialog = page.getByRole('dialog', { name: 'Editor help' });
  const query = dialog.getByRole('searchbox');
  await expect(query).toBeFocused();
  await query.fill("can't crop background");
  await dialog.getByText('Move, resize, or crop artwork', { exact: true }).click();
  await expect(dialog.getByText(/Drag the crop edges and apply/)).toBeVisible();
  await query.fill('xyzzy');
  await expect(dialog.getByText(/No topics match/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Clear search' }).click();
  await page.keyboard.press('Escape');
  await expect(help).toBeFocused();
  await help.click();
  await dialog.getByRole('button', { name: /Review .*continuity warning/ }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Resolve…' }).first()).toBeVisible();
});

test('the compact header keeps all workspaces, menus and Help reachable', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await openDemo(page);
  for (const name of ['Write', 'Draw', 'Publish']) {
    await page.getByRole('tablist', { name: 'Workspace', exact: true }).getByRole('tab', { name }).click();
    const header = page.locator('.editor-header');
    expect(await header.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await header.getByRole('button', { name: 'More' }).click();
    await expect(page.getByRole('menuitem', { name: 'Diagnostics' })).toBeInViewport();
    await page.keyboard.press('Escape');
    await header.getByRole('button', { name: 'Help' }).click();
    await expect(page.getByRole('searchbox')).toBeVisible();
    await page.keyboard.press('Escape');
  }
});
