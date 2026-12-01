import { expect, type Page } from '@playwright/test';

export function watch(page: Page) {
  const errors: string[] = [];
  const external: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('/api/ai') && errors.push(m.text()));
  page.on('request', (r) => {
    const u = r.url();
    if (!u.startsWith('http://localhost') && !u.startsWith('blob:') && !u.startsWith('data:')) external.push(u);
  });
  return { errors, external };
}

/** Open a demo comic from the gallery (demos are never shown unless asked for). */
export async function openDemo(page: Page, title = 'Petals on the Rooftop') {
  await page.goto('/');
  await page.getByRole('button', { name: 'Browse demos' }).click();
  await page.getByRole('button', { name: `Open demo ${title}` }).click();
  await expect(page.locator('.save-pill')).toHaveText('Saved locally', { timeout: 20_000 });
}

export async function newComic(page: Page, format = 'Vertical episode', sample = false) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start creating' }).click();
  const d = page.getByRole('dialog', { name: 'New comic' });
  const family = /Vertical|Tapas/.test(format) ? 'Manhwa / webtoon' : /Manhua/.test(format) ? 'Manhua' : /Manga/.test(format) ? 'Manga' : 'Western / custom';
  await d.getByRole('tab', { name: family }).click();
  await d.getByRole('button', { name: new RegExp(format.replace(/[()]/g, '.')) }).first().click();
  await d.getByRole('button', { name: sample ? 'Start from sample' : 'Start blank' }).click();
  await expect(page.locator('.save-pill')).toHaveText('Saved locally', { timeout: 15_000 });
  if (!sample) await page.getByRole('tab',{name:'Write'}).click();
}

export async function openProjects(page: Page) {
  await page.getByRole('link', { name: 'Continue with your projects' }).click();
  return page.getByRole('dialog', { name: 'Your projects' });
}
