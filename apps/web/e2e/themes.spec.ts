import { expect, test } from '@playwright/test';
import { expectAccessible, expectNoSideways, ready } from './helpers';

// Standard 16 (K39): the one interactive colour is muted teal with white words on it;
// Hi-Vis Yellow is identity only (the logo tile and the wordmark). Axe (WCAG 2.2 AA,
// including colour contrast) runs on the main screens in BOTH colour schemes at both sizes,
// and the primary button really is white on teal, never yellow.

for (const scheme of ['light', 'dark'] as const) {
  test(`the main screens pass axe in ${scheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    for (const path of [
      '/',
      '/items',
      '/items/new',
      '/kinds',
      '/import',
      '/sites',
      '/users',
      '/settings',
    ]) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await ready(page);
      await expectNoSideways(page);
      await expectAccessible(page);
    }
  });
}

test('the primary button is white on teal, never Hi-Vis Yellow', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/items');
  const button = page.getByRole('link', { name: 'Add an item' });
  const style = await button.evaluate((el) => {
    const s = getComputedStyle(el);
    return { color: s.color, background: s.backgroundColor };
  });
  expect(style).toEqual({ color: 'rgb(255, 255, 255)', background: 'rgb(57, 124, 118)' });
});

test('the sign-in page and the scan page pass axe in dark mode', async ({ browser }) => {
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    colorScheme: 'dark',
  });
  const page = await context.newPage();
  await page.goto('/login');
  await ready(page);
  await expectAccessible(page);
  await page.goto('/i/not-a-real-label');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Label not recognised');
  await expectAccessible(page);
  await context.close();
});
