import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { nextCode } from '../helpers';

// S6-4: a clean install from the README alone, driven as a new customer would drive it.
//
//   RELEASE_URL          the fresh install (default http://localhost:3031)
//   RELEASE_SETUP_FILE   the file deploy/install.sh printed to (the set-up code is read from it)
//   RELEASE_STATE_FILE   where this run keeps what the restore check needs (the admin's
//                        email, password and two-factor key); never printed
//   RELEASE_MODE         "install" (default) sets up, imports, checks out and records an
//                        inspection; "journey" does the second part on an install already set
//                        up; "restored" signs in on a second install made by deploy/restore.sh
//                        and checks the same data is there.
//
// Nothing here uses the test database or the e2e users: the install is a black box.

const MODE = process.env.RELEASE_MODE ?? 'install';
const STATE = process.env.RELEASE_STATE_FILE ?? 'release-state.json';
const PASSWORD = 'Granite-Harbour-Ladder-2026';
const ADMIN = 'owner@fresh-install.test';

interface State {
  admin: string;
  password: string;
  totp: string;
  assets: string[];
}

async function hydrated(page: Page) {
  await page.waitForFunction(() => document.documentElement.dataset.hydrated === 'true', null, {
    timeout: 30_000,
  });
}

/** A code is accepted once a time step: wait for the next step before asking for one. */
async function freshCode(page: Page, secret: string): Promise<string> {
  await page.waitForTimeout(30_000 - (Date.now() % 30_000) + 500);
  return nextCode(secret);
}

async function signIn(page: Page, state: State) {
  await page.goto('/login');
  await hydrated(page);
  await page.getByLabel('Email').fill(state.admin);
  await page.getByLabel('Password').fill(state.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Code').fill(await freshCode(page, state.totp));
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL('/', { timeout: 30_000 });
}

test.describe.configure({ mode: 'serial' });

test('a new customer: set-up code, first administrator, two-factor, depot', async ({ page }) => {
  test.skip(MODE !== 'install', 'the install run only');
  const out = readFileSync(process.env.RELEASE_SETUP_FILE!, 'utf8');
  const code = /set-up code:\s+([A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4})/.exec(out)?.[1];
  expect(code, 'the set-up code printed by deploy/install.sh').toBeTruthy();

  // README step 4: the first visit goes to Set up.
  await page.goto('/');
  await expect(page).toHaveURL(/\/setup/);
  await hydrated(page);
  await page.getByLabel('Set-up code').fill(code!);
  await page.getByLabel('Organisation name').fill('Fresh Install Plant Hire Ltd');
  await page.getByLabel('Your name').fill('Owner Fresh');
  await page.getByLabel('Email').fill(ADMIN);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Password again').fill(PASSWORD);
  await page.getByLabel('Depot reference').fill('MAIN');
  await page.getByLabel('Depot name').fill('Main depot');
  await page.getByRole('button', { name: 'Finish set-up' }).click();

  // Then two-factor set-up, which an Administrator cannot skip.
  await expect(page).toHaveURL(/two-factor/, { timeout: 30_000 });
  await hydrated(page);
  await page.getByRole('button', { name: 'Set up two-factor sign-in' }).click();
  const secret = await page.locator('.secret[data-secret]').getAttribute('data-secret');
  expect(secret, 'the set-up key').toBeTruthy();
  await page.getByLabel('Code from your app').fill(nextCode(secret!));
  await page.getByRole('button', { name: 'Turn on two-factor sign-in' }).click();
  await expect(page).toHaveURL('/', { timeout: 30_000 });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  writeFileSync(
    STATE,
    JSON.stringify({ admin: ADMIN, password: PASSWORD, totp: secret!, assets: [] } satisfies State),
  );

  // The set-up code works once: a second visit to Set up is refused.
  const again = await page.request.get('/setup', { maxRedirects: 0 });
  expect([302, 307, 404]).toContain(again.status());
});

test('import, check out, record an inspection', async ({ page }) => {
  test.skip(MODE !== 'install' && MODE !== 'journey', 'the install run only');
  const state = JSON.parse(readFileSync(STATE, 'utf8')) as State;
  await signIn(page, state);

  // Import three items from a CSV made by hand, as the user guide shows.
  const assets = ['MAIN-LAD-001', 'MAIN-DRL-002', 'MAIN-HAR-003'];
  await page.goto('/import');
  await hydrated(page);
  await page.getByLabel('CSV or Excel (.xlsx) file').setInputFiles({
    name: 'first-items.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'Asset number,Kind,Depot,Make,Model\n' +
        `${assets[0]},Ladder,MAIN,Youngman,Trade 200\n` +
        `${assets[1]},Power tool,MAIN,Makita,DHP486\n` +
        `${assets[2]},Harness,MAIN,Petzl,Newton\n`,
    ),
  });
  await page.getByRole('button', { name: 'Check the file' }).click();
  await expect(page.getByRole('heading', { name: 'No problems found' })).toBeVisible({
    timeout: 60_000,
  });
  await page.getByRole('button', { name: /^Store 3 items/ }).click();
  await expect(page.getByText(/3 items stored\./)).toBeVisible({ timeout: 120_000 });

  // Check the ladder out to myself.
  await page.goto('/move/out');
  await hydrated(page);
  await page.getByLabel('Or type the asset number').fill(assets[0]!);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('list', { name: 'Items to check out' })).toContainText(assets[0]!);
  await page.getByRole('button', { name: /^Next: pre-use check/ }).click();
  for (let i = 0; i < 20; i++) {
    const ok = page.getByRole('button', { name: 'Everything OK' });
    if ((await ok.count()) === 0) break;
    await ok.first().click();
  }
  await page.getByRole('button', { name: /Next: where is it going/ }).click();
  await page.getByText('To me', { exact: true }).click();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('button', { name: 'Check out', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Checked out' })).toBeVisible({
    timeout: 30_000,
  });

  // Record a passed inspection on the harness.
  await page.goto('/items');
  await hydrated(page);
  await page.getByRole('link', { name: assets[2]! }).first().click();
  await expect(page).toHaveURL(/\/items\/[0-9a-f-]{36}$/);
  const itemId = /\/items\/([0-9a-f-]{36})$/.exec(page.url())![1];
  await page.goto(`/inspections/record?item=${itemId}`);
  await hydrated(page);
  await page.getByText('Passed', { exact: true }).click();
  await page.getByRole('button', { name: 'Record the result' }).click();
  await expect(page).toHaveURL(new RegExp(`/items/${itemId}`), { timeout: 30_000 });
  await expect(page.locator('section[aria-labelledby="safe-heading"]')).toContainText(/Passed/);

  writeFileSync(STATE, JSON.stringify({ ...state, assets } satisfies State));
});

test('the restored install has the same people and kit', async ({ page }) => {
  test.skip(MODE !== 'restored', 'the restore check only');
  const state = JSON.parse(readFileSync(STATE, 'utf8')) as State;
  // The first visit is sign-in, not Set up: the restore brought the administrator across.
  await page.goto('/');
  await expect(page).toHaveURL(/\/login/);
  await signIn(page, state);
  await page.goto('/items');
  await hydrated(page);
  for (const asset of state.assets) await expect(page.getByText(asset).first()).toBeVisible();
  // The ladder is still out to the owner, and the harness still shows its passed result.
  await page.goto('/who-has-what');
  await hydrated(page);
  await expect(page.getByText(state.assets[0]!).first()).toBeVisible();
  await page.goto('/items');
  await page.getByRole('link', { name: state.assets[2]! }).first().click();
  await expect(page.locator('section[aria-labelledby="safe-heading"]')).toContainText(/Passed/);
});
