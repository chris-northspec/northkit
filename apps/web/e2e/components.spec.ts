import { expect, test } from '@playwright/test';
import { expectAccessible, expectNoSideways, makeItems, ready, runTag } from './helpers';

// Standard 16 components (Industrial PR B), at both sizes, with axe: the row menu is a real
// menu (arrow keys, Escape back to the button), Quick look opens the side panel from the
// address and Escape shuts it, filter tokens read as field, operator and value with Clear
// all, a saved view is kept in this browser under its name, and the one tab component marks
// the current tab.

test('the row menu opens a quick look in the side panel, and Escape returns to the row', async ({
  page,
}) => {
  const tag = runTag();
  const [item] = await makeItems(1, tag);
  await page.goto(`/items?q=${item!.asset}`);
  await ready(page);

  const button = page.getByRole('button', { name: `Actions for ${item!.asset}` });
  await button.click();
  const menu = page.getByRole('menu', { name: `Actions for ${item!.asset}` });
  await expect(menu).toBeVisible();
  // Focus starts on the first item and arrows move through the list.
  await expect(page.getByRole('menuitem', { name: 'Quick look' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Open the item' })).toBeFocused();
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: `Copy ${item!.asset}` })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(button).toBeFocused();

  // Quick look: the panel is in the address, so the back button and a link work.
  await button.click();
  await page.getByRole('menuitem', { name: 'Quick look' }).click();
  await expect(page).toHaveURL(new RegExp(`panel=${item!.id}`));
  const panel = page.getByRole('dialog', { name: item!.asset });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('heading', { level: 2 })).toBeFocused();
  await expect(panel.getByText('Cordless drill')).toBeVisible();
  await expect(panel.getByRole('link', { name: 'Open the item' })).toHaveAttribute(
    'href',
    `/items/${item!.id}`,
  );
  await expectAccessible(page);
  await expectNoSideways(page);

  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(page).not.toHaveURL(/panel=/);
  await expect(button).toBeFocused();
});

test('filter tokens, Clear all and a saved view kept in this browser', async ({ page }) => {
  const tag = runTag();
  await makeItems(2, tag);
  await page.goto(`/items?q=MV-${tag}&status=available`);
  await ready(page);

  // Each filter is one token, read as field, operator and value, with a remove link.
  const filters = page.getByRole('group', { name: 'Filters' });
  const token = filters.locator('.ftoken').first();
  await expect(token.locator('.ftoken-field')).toHaveText('Search');
  await expect(token.locator('.ftoken-op')).toHaveText('for');
  await expect(token.locator('.ftoken-value')).toHaveText(`MV-${tag}`);
  await expect(filters.locator('.ftoken').nth(1)).toContainText('Available');
  await expect(filters.getByRole('link', { name: /^Remove filter: Status/ })).toBeVisible();

  // Save the view under a name: it appears as a link to this address, current now.
  await page.getByRole('button', { name: 'Save view' }).click();
  await page.getByLabel('Name this view').fill(`Spare drills ${tag}`);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const view = page.getByRole('link', { name: `Spare drills ${tag}` });
  await expect(view).toHaveAttribute('aria-current', 'true');

  // Clear all removes both filters; the view stays, no longer current.
  await page.getByRole('link', { name: 'Clear all' }).click();
  await expect(page).toHaveURL(/\/items$/);
  await expect(filters).toBeHidden();
  await expect(view).not.toHaveAttribute('aria-current', 'true');
  await view.click();
  await expect(page).toHaveURL(new RegExp(`q=MV-${tag}`));
  await expect(view).toHaveAttribute('aria-current', 'true');

  // Remove it: it is gone from this browser.
  await page.getByRole('button', { name: `Remove view: Spare drills ${tag}` }).click();
  await expect(view).toBeHidden();
  await expectAccessible(page);
});

test('who has what groups by the one tab component', async ({ page }) => {
  await page.goto('/who-has-what');
  await ready(page);
  const tabs = page.getByRole('navigation', { name: 'Group by' });
  await expect(tabs.getByRole('link', { name: 'By person' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await tabs.getByRole('link', { name: 'By van' }).click();
  await expect(page).toHaveURL(/view=van/);
  await expect(tabs.getByRole('link', { name: 'By van' })).toHaveAttribute('aria-current', 'page');
  await expect(tabs.getByRole('link', { name: 'By person' })).not.toHaveAttribute(
    'aria-current',
    'page',
  );
  await expectAccessible(page);
  await expectNoSideways(page);
});
