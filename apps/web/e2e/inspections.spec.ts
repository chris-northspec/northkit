import { expect, test, type Page } from '@playwright/test';
import { E2E } from './global-setup';
import {
  expectAccessible,
  expectBigTargets,
  expectNoSideways,
  itemRow,
  makeItems,
  projectKey,
  runTag,
  signIn,
  withDb,
} from './helpers';

// Sprint 4 journeys (acceptance A11 to A13), at both sizes, with axe: a Kit Manager records a
// failed result and the item is quarantined and can't be checked out; a passed result by a
// named competent person clears it; an operative's pre-use check at check-out fails and
// quarantines the item on the spot; the Inspections list shows what is due and what is
// quarantined; the Overview says so. Each test makes the kit it needs.

async function signInAs(page: Page, email: string) {
  await signIn(page, email);
  await expect(page).toHaveURL('/');
}
async function pick(page: Page, asset: string) {
  const box = page.getByLabel('Or type the asset number');
  await box.fill(asset);
  await box.press('Enter');
}
const noLogin = { storageState: { cookies: [], origins: [] } };

/** A Lifting gear item with a purchase date, so it carries a LOLER schedule from that date. */
async function liftingGear(tag: string, purchasedOn: string) {
  return withDb(async (pool) => {
    const site = (await pool.query(`SELECT id FROM core.sites WHERE code = 'E2E-A'`)).rows[0]!.id;
    const location = (
      await pool.query(`SELECT id FROM core.locations WHERE code = 'A-STORE' AND site_id = $1`, [
        site,
      ])
    ).rows[0]!.id;
    const kind = (await pool.query(`SELECT id FROM register.kinds WHERE name = 'Lifting gear'`))
      .rows[0]!.id;
    const asset = `LG-${tag}`;
    const row = await pool.query<{ id: string }>(
      `INSERT INTO register.items (site_id, kind_id, asset_number, location_id, description, purchase_date)
       VALUES ($1, $2, $3, $4, 'Chain block', $5) RETURNING id`,
      [site, kind, asset, location, purchasedOn],
    );
    return { id: row.rows[0]!.id, asset };
  });
}

test.describe('as a Kit Manager', () => {
  test.use(noLogin);

  test('records a defect, which quarantines the item; a passed inspection by a named person clears it (A12)', async ({
    page,
  }, info) => {
    const tag = `${projectKey(info).slice(0, 2).toUpperCase()}${runTag()}`;
    const item = await liftingGear(tag, '2024-01-15');
    await signInAs(page, E2E.manager);

    await page.goto(`/items/${item.id}`);
    const safe = page.locator('section[aria-labelledby="safe-heading"]');
    await expect(safe).toContainText('overdue');
    await expect(safe.getByRole('region', { name: 'Inspections due' })).toContainText(
      'Thorough examination',
    );
    await expectAccessible(page);
    await page.getByRole('link', { name: 'Record inspection' }).first().click();
    await expect(
      page.getByRole('heading', { level: 1, name: /Record an inspection of/ }),
    ).toBeVisible();
    await expectAccessible(page);
    await expectNoSideways(page);

    // A failed result needs the defect written down.
    await page.getByRole('radio', { name: 'Failed: defect found' }).check();
    await page.getByRole('button', { name: 'Record the result' }).click();
    await expect(page.getByText(/Say what the defect is/).first()).toBeVisible();
    await page.getByRole('radio', { name: 'Failed: defect found' }).check();
    await page.getByLabel(/Defect/).fill('Safety latch bent');
    await page.getByRole('button', { name: 'Record the result' }).click();

    await expect(page).toHaveURL(new RegExp(`/items/${item.id}`));
    await expect(safe).toContainText('Quarantined: a defect is recorded');
    await expect(safe).toContainText('Safety latch bent');
    expect(await itemRow(item.id)).toMatchObject({ status: 'quarantined' });
    await expectAccessible(page);

    // The passed result by an external competent person, with their name and company.
    await page.getByRole('link', { name: 'Record inspection' }).first().click();
    await page.getByRole('radio', { name: 'Passed' }).check();
    await page.getByRole('radio', { name: 'An external competent person' }).check();
    await page.getByLabel('Their name').fill('K Ahmed');
    await page.getByLabel('Their company').fill('Lifting Ltd');
    await page.getByRole('button', { name: 'Record the result' }).click();
    await expect(page).toHaveURL(new RegExp(`/items/${item.id}`));
    await expect(safe).not.toContainText('Quarantined: a defect is recorded');
    await expect(safe).toContainText('K Ahmed, Lifting Ltd');
    expect(await itemRow(item.id)).toMatchObject({ status: 'available' });
  });

  test('the Inspections list shows what is due and what is quarantined, and the Overview names it (A13)', async ({
    page,
  }, info) => {
    const tag = `${projectKey(info).slice(0, 2).toUpperCase()}${runTag()}`;
    const overdue = await liftingGear(`${tag}-OD`, '2024-02-02');
    const [bad] = await makeItems(1, `${tag}-Q`);
    await withDb((pool) =>
      pool.query(
        `INSERT INTO inspections.records (site_id, item_id, rule_type, title, result, inspected_on, inspector_name, defect_notes)
         SELECT site_id, id, 'puwer', 'Inspection', 'failed', current_date, 'A Person', 'Guard missing' FROM register.items WHERE id = $1`,
        [bad!.id],
      ),
    );
    await signInAs(page, E2E.manager);

    await page.goto('/inspections?tab=overdue');
    await expect(page.getByRole('heading', { level: 1, name: 'Inspections' })).toBeVisible();
    const due = page.getByRole('region', { name: 'Inspections due' });
    await expect(due).toContainText(overdue.asset);
    await expect(due.getByRole('row').filter({ hasText: overdue.asset })).toContainText('Overdue');
    await expectAccessible(page);
    await expectNoSideways(page);

    await page
      .getByRole('navigation', { name: 'Filter by what is due' })
      .getByRole('link', { name: /^Quarantined/ })
      .click();
    const quarantined = page.getByRole('region', { name: 'Quarantined items' });
    await expect(quarantined).toContainText(bad!.asset);
    await expect(quarantined).toContainText('Guard missing');
    await expect(quarantined).toContainText('A Person');
    await expectAccessible(page);

    await page.goto('/');
    const needs = page.getByRole('region', { name: 'Needs action now' });
    await expect(needs.getByRole('link', { name: /^Inspections overdue/ })).toBeVisible();
    await expect(needs.getByRole('link', { name: /^Quarantined/ })).toBeVisible();
    await expect(needs).toContainText(bad!.asset);
  });
});

test.describe('as an operative', () => {
  test.use(noLogin);

  test('a failed pre-use check at check-out quarantines the item on the spot (A11, IN-5)', async ({
    page,
  }, info) => {
    const tag = `${projectKey(info).slice(0, 2).toUpperCase()}${runTag()}`;
    const [good, bad] = await makeItems(2, tag);
    await signInAs(page, E2E.operative);

    await page.goto('/move/out');
    await expect(page.getByRole('heading', { level: 1, name: /Scan the kit/ })).toBeVisible();
    await pick(page, good!.asset);
    await pick(page, bad!.asset);
    await page.getByRole('button', { name: /Next: pre-use checks/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: /Pre-use checks/ })).toBeVisible();
    await expectBigTargets(page);
    await expectAccessible(page);

    // Everything OK on the first; a problem with the trigger on the second.
    const items = page.getByRole('list', { name: 'Pre-use checks' }).getByRole('listitem');
    const first = items.filter({ hasText: good!.asset }).first();
    const second = items.filter({ hasText: bad!.asset }).first();
    await first.getByRole('button', { name: 'Everything OK' }).click();
    for (const line of [
      'Cable and plug undamaged',
      'Guards and handles secure',
      'No cracks in the casing',
    ])
      await second.getByRole('group', { name: line }).getByRole('button', { name: 'OK' }).click();
    await second
      .getByRole('group', { name: 'Switch and trigger work' })
      .getByRole('button', { name: 'Problem' })
      .click();
    await second.getByLabel(/What is wrong with/).fill('Trigger sticks');
    await page.getByRole('button', { name: /Next: where is it going/ }).click();
    await page.getByRole('radio', { name: 'To me' }).click();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'failed its pre-use check' }),
    ).toContainText(`${bad!.asset} failed its pre-use check`);
    await page.getByRole('button', { name: /^Check out/ }).click();

    await expect(
      page.getByRole('heading', { level: 1, name: 'Checked out, with a problem' }),
    ).toBeVisible();
    const done = page.getByLabel('What was done');
    await expect(done).toContainText(`${good!.asset} checked out to you`);
    await expect(done).toContainText(`${bad!.asset}: pre-use check failed`);
    expect(await itemRow(good!.id)).toMatchObject({ status: 'out' });
    expect(await itemRow(bad!.id)).toMatchObject({ status: 'quarantined' });

    // The record says who answered what, and the item page shows the defect.
    await page.goto(`/items/${bad!.id}`);
    const safe = page.locator('section[aria-labelledby="safe-heading"]');
    await expect(safe).toContainText('Trigger sticks');
    await expect(safe).toContainText('3 of 4 OK');
    await expect(safe).toContainText('Operative A');
    await expectAccessible(page);
  });
});
