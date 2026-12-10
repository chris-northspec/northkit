import { expect, test } from '@playwright/test';
import { expectAccessible, expectNoSideways, expectTouchTargets, openMenu } from './helpers';

// S1-9: the app shell (sidebar, depot filter, overview) and the main screens pass
// WCAG 2.2 AA checks (axe) with no sideways scrolling and 44 px targets, at 1280 wide
// and on a 390 x 844 phone. Runs as each project's administrator.

const PAGES = ['/', '/sites', '/users', '/roles', '/audit', '/settings', '/account'];

test('main screens are accessible and fit the screen', async ({ page }) => {
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoSideways(page);
    await expectAccessible(page);
  }
  await page.goto('/');
  await expectTouchTargets(page);
});

test('depot pages are accessible: details, locations', async ({ page }) => {
  await page.goto('/sites');
  await page.getByRole('link', { name: 'E2E-A' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Alderbank depot');
  await expectAccessible(page);
  await expectNoSideways(page);
  await page.getByRole('link', { name: 'Locations', exact: true }).first().click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Locations at E2E-A');
  await expectAccessible(page);
  await expectNoSideways(page);
});

// The overview (standard 16, 10.5): one focal point, Needs action now, then each area's other
// figures as rows, then the depots table. Other tests add depots and kit, so the figures are
// only checked to be there; depot C (empty in global-setup) must be named as needing attention.
test('the overview shows what needs action now, the figures and the depots table', async ({
  page,
}) => {
  await page.goto('/');
  const now = page.getByRole('region', { name: 'Needs action now' });
  await expect(now).toBeVisible();
  // The one copper spine on the screen is the focal point's.
  await expect(page.locator('main .card-hero')).toHaveCount(1);
  // Sprint 5: one ordered list, urgency first, no area headings inside the focal point.
  await expect(now.getByRole('list', { name: 'In order of urgency' })).toBeVisible();
  await expect(
    now.getByRole('link', { name: /^Depots with no locations yet\s*\d+/ }),
  ).toBeVisible();
  await expect(now.getByRole('link', { name: /E2E-C Cedarfield depot/ })).toBeVisible();
  await expect(now).toContainText('It has no stores, vans or yards yet');
  // Every other figure is a row, one link each, in its area.
  const areas = page.getByRole('region', { name: 'Everything else' });
  await expect(areas.getByRole('link', { name: /^Items on the register\s*\d+/ })).toBeVisible();
  await expect(areas.getByRole('link', { name: /^Items out\s*\d+/ })).toBeVisible();
  await expect(areas.getByRole('link', { name: /^In transit between depots\s*\d+/ })).toBeVisible();
  // A figure that needs action isn't shown twice.
  await expect(areas.getByRole('link', { name: /^Depots with no locations yet/ })).toHaveCount(0);
  await expect(page.locator('#depots-card')).toContainText('E2E-C');
  await expectAccessible(page);
});

test('the menu and the depot filter work', async ({ page }) => {
  await page.goto('/');
  await openMenu(page);
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Depots and locations' })
    .click();
  await expect(page).toHaveURL('/sites');
  // On a phone the menu folds away after a link; open it to see where we are.
  await openMenu(page);
  await expect(
    page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Depots and locations' }),
  ).toHaveAttribute('aria-current', 'page');

  // Choosing a depot narrows the overview to it, and stays chosen.
  await page.goto('/');
  await page
    .getByLabel('Depot', { exact: true })
    .selectOption({ label: 'E2E-B · Birchmoor depot' });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('E2E-B · Birchmoor depot');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('E2E-B · Birchmoor depot');
  await page.getByLabel('Depot', { exact: true }).selectOption({ index: 0 });
  // An administrator works at every depot, so "all" says so.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('All depots');
  await expectAccessible(page);
});
