import { expect, test, type Page } from '@playwright/test';

// S6-4: the licence lapse. Against an install whose organisation was set up more than 30 days
// ago and has no licence (the release check moves `core.organisations.created_at` back, which
// is the same to the licence check as moving the clock forward):
//   - the banner says the evaluation has ended and NorthKit is read-only;
//   - signing in, reading and downloading still work;
//   - adding or changing anything is refused with a plain message, by the database.
//
//   RELEASE_URL       the install (default http://localhost:3242)
//   LAPSE_EMAIL       a Kit Manager (no two-factor needed) on that install
//   LAPSE_PASSWORD    their password
//   RELEASE_MODE      must be "lapsed" or this file is skipped

const MODE = process.env.RELEASE_MODE ?? 'install';

async function hydrated(page: Page) {
  await page.waitForFunction(() => document.documentElement.dataset.hydrated === 'true', null, {
    timeout: 30_000,
  });
}

test('after 30 days with no licence: read-only, but everyone can still sign in, read and export', async ({
  page,
}) => {
  test.skip(MODE !== 'lapsed', 'the licence-lapse check only');
  await page.goto('/login');
  await hydrated(page);
  await page.getByLabel('Email').fill(process.env.LAPSE_EMAIL!);
  await page.getByLabel('Password').fill(process.env.LAPSE_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL('/', { timeout: 30_000 });

  // The banner says so, in words.
  const banner = page.getByRole('status').or(page.locator('.licence-banner, [data-licence]'));
  await expect(page.getByText(/read-only/i).first()).toBeVisible();

  // Reading works: the list, an item, a report.
  await page.goto('/items');
  await hydrated(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const rows = page.getByRole('row');
  expect(await rows.count()).toBeGreaterThan(1);
  const itemHref = await page
    .locator('main a[href^="/items/"]')
    .evaluateAll((as) =>
      as.map((a) => a.getAttribute('href') ?? '').find((h) => /\/items\/[0-9a-f-]{36}$/.test(h)),
    );
  expect(itemHref, 'an item link on the list').toBeTruthy();
  await page.goto(itemHref!);
  await hydrated(page);
  await expect(page).toHaveURL(/\/items\/[0-9a-f-]{36}/);
  await page.goto('/reports/kit-register');
  await hydrated(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Item register' })).toBeVisible();

  // Exporting works.
  const csv = await page.request.get('/items/export');
  expect(csv.status()).toBe(200);
  expect(csv.headers()['content-type']).toMatch(/csv/);
  expect((await csv.text()).split('\n').length).toBeGreaterThan(2);

  // Writing is refused, with a plain message and nothing stored.
  await page.goto('/items/new');
  await hydrated(page);
  const depot = page.getByLabel('Which depot does it belong to?');
  if (await depot.count()) {
    await depot.selectOption({ index: 1 });
    await page.getByRole('button', { name: /Continue|Next/ }).click();
    await hydrated(page);
  }
  await page.getByLabel(/Asset number/).fill('LAPSE-0001');
  const kind = page.getByLabel(/Kind/).first();
  if ((await kind.count()) && (await kind.evaluate((el) => el.tagName)) === 'SELECT') {
    await kind.selectOption({ index: 1 });
  }
  await page.getByRole('button', { name: 'Add item' }).click();
  await expect(page.getByText(/read-only|licence|renew/i).first()).toBeVisible({ timeout: 30_000 });
  const search = await page.request.get('/items/export?q=LAPSE-0001');
  expect(await search.text()).not.toContain('LAPSE-0001');
  void banner;
});
