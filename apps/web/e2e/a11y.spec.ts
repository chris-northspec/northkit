import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { signItemCode } from '@northkit/core';
import { E2E } from './global-setup';
import {
  expectAccessible,
  expectBigTargets,
  expectNoSideways,
  expectTouchTargets,
  itemRow,
  makeItems,
  makeStore,
  nextCode,
  password,
  projectKey,
  ready,
  runTag,
  signIn,
  withDb,
} from './helpers';

// The accessibility audit beyond axe (S6-1, standard 05, WCAG 2.2 AA), at both sizes:
//  - every main journey done with the keyboard alone (Tab, Enter, Space, arrows and typing;
//    the only exceptions are the file choosers and the native date pickers, which Playwright
//    sets directly because no browser lets a script drive the dialog, and the field is
//    reached by Tab like any other);
//  - a Tab through every focusable element on each main page: the focus order never traps,
//    every stop shows a focus ring, and no stop is hidden under a sticky bar or the menu
//    (2.4.11 Focus not obscured);
//  - 200% zoom and 320 px reflow, tablet widths, reduced motion, 44 px targets (56 px on the
//    scanner), and the screen-reader names of charts, the share bar and stage rails.
// docs/accessibility-statement.md records what this covers and what it found.

const noLogin = { storageState: { cookies: [], origins: [] } };
/** A11Y_DEBUG=1 prints each step, to see where a slow keyboard journey spends its time. */
const mark = (label: string) => {
  if (process.env.A11Y_DEBUG)
    process.stdout.write(`  · ${new Date().toISOString().slice(11, 19)} ${label}\n`);
};

/** Presses Tab until the target has focus. */
async function focusOn(page: Page, target: Locator, max = 300): Promise<void> {
  const t = target.first();
  for (let i = 0; i < max; i++) {
    if (await t.evaluate((el) => el === document.activeElement).catch(() => false)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Could not reach ${String(target)} with Tab in ${max} presses`);
}
const pressOn = async (page: Page, target: Locator) => {
  await focusOn(page, target);
  await page.keyboard.press('Enter');
};
/** A radio group is one Tab stop: Tab to the group, then arrow to the option wanted. */
async function chooseRadio(page: Page, radio: Locator, max = 300): Promise<void> {
  const wanted = radio.first();
  const name = await wanted.getAttribute('name');
  const group = page.locator(`input[type="radio"][name="${name}"]`);
  for (let i = 0; i < max; i++) {
    if (
      await group.evaluateAll((els) =>
        (els as Element[]).includes(document.activeElement as Element),
      )
    )
      break;
    await page.keyboard.press('Tab');
    if (i === max - 1) throw new Error(`Could not reach the ${name} radios with Tab`);
  }
  for (let i = 0; i < 12; i++) {
    if (await wanted.isChecked()) return;
    await page.keyboard.press('ArrowRight');
  }
  throw new Error(`Could not reach ${String(radio)} with the arrow keys`);
}
const typeInto = async (page: Page, target: Locator, text: string) => {
  await focusOn(page, target);
  await page.keyboard.type(text);
};
/** Arrow down a focused select until its value matches. */
async function arrowTo(page: Page, select: Locator, wanted: RegExp, max = 12): Promise<void> {
  await focusOn(page, select);
  for (let i = 0; i < max; i++) {
    if (wanted.test(await select.first().inputValue())) return;
    await page.keyboard.press('ArrowDown');
  }
  throw new Error(`No option matching ${wanted} reached by arrow keys`);
}
async function signInAs(page: Page, email: string) {
  await signIn(page, email);
  await expect(page).toHaveURL('/', { timeout: 20_000 });
}
const tag = (info: { project: { name: string } }) =>
  `A11Y${info.project.name.slice(0, 1).toUpperCase()}${runTag()}`;

interface Stop {
  key: string;
  ring: boolean;
  obscured: boolean;
  hit: string;
}

/**
 * Tabs from the top of the page until focus comes back round, and reports each stop: whether
 * it shows a focus ring (an outline or a box shadow) and whether the point at its centre is
 * the element itself (so nothing sticky covers it). Hidden inputs behind styled labels (pill
 * radios) are skipped: the label shows the ring for them.
 */
async function tabThrough(page: Page, max = 400): Promise<Stop[]> {
  const stops: Stop[] = [];
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    (window as unknown as { __tabSeen: WeakSet<Element> }).__tabSeen = new WeakSet();
  });
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const seen = (window as unknown as { __tabSeen: WeakSet<Element> }).__tabSeen;
      if (seen.has(el)) return null;
      seen.add(el);
      const r = el.getBoundingClientRect();
      const text = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40);
      const key = `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''} "${text}"`;
      if (r.width === 0 || r.height === 0) return { key, skip: true };
      const cs = getComputedStyle(el);
      const ring =
        (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== 'none';
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const x = Math.min(vw - 1, Math.max(0, r.left + Math.min(r.width / 2, 24)));
      const y = Math.min(vh - 1, Math.max(0, r.top + Math.min(r.height / 2, 20)));
      const hit = document.elementFromPoint(x, y);
      const label = el.closest('label');
      const obscured =
        !!hit && !(el.contains(hit) || hit.contains(el) || (label !== null && label.contains(hit)));
      return {
        key,
        skip: false,
        ring,
        obscured,
        hit: hit ? `${hit.tagName.toLowerCase()}.${(hit as HTMLElement).className}` : '',
      };
    });
    if (!info) break;
    if (!info.skip)
      stops.push({ key: info.key, ring: info.ring!, obscured: info.obscured!, hit: info.hit! });
  }
  return stops;
}

async function expectKeyboardClean(page: Page, label: string) {
  const stops = await tabThrough(page);
  expect(stops.length, `${label}: nothing reachable by Tab`).toBeGreaterThan(0);
  expect(
    stops.filter((s) => s.obscured).map((s) => `${s.key} under ${s.hit}`),
    `${label}: focus hidden under something`,
  ).toEqual([]);
  expect(
    stops.filter((s) => !s.ring).map((s) => s.key),
    `${label}: focus stop without a visible ring`,
  ).toEqual([]);
}

// ---------------------------------------------------------------- keyboard journeys

test.describe('keyboard-only journeys', () => {
  // Every step is a Tab press or more, checked one at a time: slower than a click.
  test.describe.configure({ timeout: 240_000 });

  test('sign-in and two-factor', async ({ browser }, info) => {
    const context = await browser.newContext({ ...noLogin, viewport: info.project.use.viewport });
    const page = await context.newPage();
    await page.goto('/login');
    await ready(page);
    await typeInto(page, page.getByLabel('Email'), E2E.looksAdmin(projectKey(info)));
    await typeInto(page, page.getByLabel('Password'), password());
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Code')).toBeFocused();
    await page.keyboard.type(nextCode(process.env[`E2E_TOTP_${projectKey(info)}`]!));
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/');
    await expectKeyboardClean(page, 'Overview after sign-in');
    await context.close();
  });

  test('check-out of two items with the pre-use check, then check-in', async ({
    browser,
  }, info) => {
    const t = tag(info);
    const [one, two] = await makeItems(2, t);
    const context = await browser.newContext({ ...noLogin, viewport: info.project.use.viewport });
    const page = await context.newPage();
    await signInAs(page, E2E.operative);
    await page.goto('/move/out');
    await ready(page);
    const box = page.getByLabel('Or type the asset number');
    mark('check-out: first asset');
    await typeInto(page, box, one!.asset);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('list', { name: 'Items to check out' })).toContainText(one!.asset);
    mark('check-out: second asset');
    await typeInto(page, box, two!.asset);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('list', { name: 'Items to check out' })).toContainText(two!.asset);
    mark('check-out: to the pre-use check');
    await pressOn(page, page.getByRole('button', { name: /^Next: pre-use check/ }));
    await expect(page.getByRole('heading', { level: 1, name: /Pre-use check/ })).toBeVisible();
    // One Everything OK a checked-out item; the button stays after it is pressed, so each
    // item's is pressed once by position.
    const ok = page.getByRole('button', { name: 'Everything OK' });
    const items = await ok.count();
    expect(items).toBe(2);
    for (let i = 0; i < items; i++) {
      mark(`check-out: pre-use item ${i + 1}`);
      await pressOn(page, ok.nth(i));
    }
    mark('check-out: to the destination');
    await pressOn(page, page.getByRole('button', { name: /Next: where (is it|are they) going/ }));
    await expect(
      page.getByRole('heading', { level: 1, name: /Where (is it|are they) going/ }),
    ).toBeVisible();
    mark('check-out: destination');
    // The destination choices are buttons with the radio role, each a Tab stop of its own.
    await pressOn(page, page.getByRole('radio', { name: 'To me' }));
    mark('check-out: due back');
    await pressOn(page, page.getByRole('button', { name: 'Next', exact: true }));
    await expect(page.getByLabel(/Due back/)).not.toHaveValue('');
    await pressOn(page, page.getByRole('button', { name: /^Check out( \d+ items?)?$/ }));
    await expect(page.getByRole('heading', { level: 1, name: 'Checked out' })).toBeVisible();
    expect(await itemRow(one!.id)).toMatchObject({ status: 'out', holder: E2E.operative });
    expect(await itemRow(two!.id)).toMatchObject({ status: 'out', holder: E2E.operative });

    await page.goto(`/move/in?item=${one!.id}`);
    await ready(page);
    await typeInto(page, page.getByLabel('Condition note (optional)'), 'Fine');
    await pressOn(page, page.getByRole('button', { name: 'Check in', exact: true }));
    await expect(page.getByRole('heading', { level: 1, name: 'Checked in' })).toBeVisible();
    expect((await itemRow(one!.id)).status).toBe('available');
    await context.close();
  });

  test('a transfer: sent from the item page, received on the transfers page', async ({
    page,
  }, info) => {
    const [item] = await makeItems(1, tag(info));
    await page.goto(`/items/${item!.id}`);
    await ready(page);
    const send = page.locator('section[aria-labelledby="send-heading"]');
    await focusOn(page, send.getByLabel('Depot'));
    await page.keyboard.type('E2E-B');
    await expect(send.getByLabel('Depot')).toHaveValue(/./);
    await typeInto(page, send.getByLabel('Who or what is carrying it'), 'Depot van 3');
    // The native date picker: set directly, reached by Tab like any other field.
    await focusOn(page, send.getByLabel('Expected on'));
    await send
      .getByLabel('Expected on')
      .fill(new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10));
    await pressOn(page, send.getByRole('button', { name: 'Send it' }));
    await expect(page.getByText('On its way to another depot')).toBeVisible();
    expect((await itemRow(item!.id)).status).toBe('in_transit');

    await page.goto('/transfers');
    await ready(page);
    const card = page.locator(`article[aria-label="Transfer of ${item!.asset}"]`).first();
    await focusOn(page, card.getByLabel('Put it in'));
    await page.keyboard.type('Birchmoor store');
    await expect(card.getByLabel('Put it in')).toHaveValue(/./);
    await pressOn(page, card.getByRole('button', { name: 'Receive it here' }));
    await expect(card).toHaveCount(0);
    expect(await itemRow(item!.id)).toMatchObject({ status: 'available', site: 'E2E-B' });
  });

  test('a stocktake: count, finish, decide and close', async ({ browser }, info) => {
    const t = tag(info);
    const store = await makeStore(t, 2);
    const [here, gone] = store.items;
    const context = await browser.newContext({ ...noLogin, viewport: info.project.use.viewport });
    const page = await context.newPage();
    await signInAs(page, E2E.supervisor);
    await page.goto('/stocktake');
    await ready(page);
    await pressOn(page, page.getByRole('button', { name: `Count ${store.name}` }));
    await expect(
      page.getByRole('heading', { level: 1, name: new RegExp(`Count ${store.name}`) }),
    ).toBeVisible({ timeout: 20_000 });
    await typeInto(page, page.getByLabel('Or type the asset number'), here!.asset);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('list', { name: 'Counted here' })).toContainText(here!.asset);
    await pressOn(page, page.getByRole('button', { name: /Finish scanning/ }));
    await expect(page.getByRole('heading', { level: 1, name: store.name })).toBeVisible();
    await expect(page.locator('section[aria-labelledby="nf-h"]')).toContainText(gone!.asset);
    await chooseRadio(page, page.getByRole('radio', { name: 'Missing' }));
    await pressOn(page, page.getByRole('button', { name: /Close the stocktake/ }));
    await expect(page.getByText('Closed', { exact: true })).toBeVisible();
    expect((await itemRow(gone!.id)).status).toBe('missing');
    await context.close();
  });

  test('record an inspection result with a certificate', async ({ browser }, info) => {
    const t = tag(info);
    const [item] = await makeItems(1, t);
    const context = await browser.newContext({ ...noLogin, viewport: info.project.use.viewport });
    const page = await context.newPage();
    await signInAs(page, E2E.manager);
    await page.goto(`/inspections/record?item=${item!.id}`);
    await ready(page);
    await chooseRadio(page, page.getByRole('radio', { name: 'Passed' }));
    // The file chooser: set directly; the field is reached by Tab.
    await focusOn(page, page.locator('input[name="certificate"]'));
    await page.locator('input[name="certificate"]').setInputFiles({
      name: 'report.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(
        '%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n',
      ),
    });
    await typeInto(page, page.locator('input[name="certificateTitle"]'), `Report ${t}`);
    await focusOn(page, page.locator('input[name="certificateExpiresOn"]'));
    await page.locator('input[name="certificateExpiresOn"]').fill('2027-06-02');
    await pressOn(page, page.getByRole('button', { name: 'Record the result' }));
    await expect(page).toHaveURL(new RegExp(`/items/${item!.id}`));
    await expect(page.locator('section[aria-labelledby="safe-heading"]')).toContainText(
      `Report ${t}`,
    );
    await context.close();
  });

  test('a fault report from a label, and the decision on it', async ({ browser }, info) => {
    const t = tag(info);
    const [item] = await makeItems(1, t);
    const code = signItemCode(item!.id, 1);
    const context = await browser.newContext({ ...noLogin, viewport: info.project.use.viewport });
    const page = await context.newPage();
    await page.goto(`/i/${code}`);
    await ready(page);
    await expectKeyboardClean(page, 'the label page');
    await arrowTo(page, page.getByLabel('What’s wrong?'), /./);
    await typeInto(page, page.getByLabel('Tell us more'), `Guard loose ${t}`);
    await pressOn(page, page.getByRole('button', { name: 'Send the report' }));
    await expect(
      page.getByRole('heading', { level: 1, name: 'Thank you. Your report has been sent.' }),
    ).toBeVisible();
    await expectKeyboardClean(page, 'the thank-you page');

    await signInAs(page, E2E.manager);
    await page.goto('/faults');
    await ready(page);
    const row = page.getByRole('row').filter({ hasText: item!.asset });
    await pressOn(page, row.getByRole('link').first());
    await expect(page.getByRole('main')).toContainText(`Guard loose ${t}`);
    await arrowTo(page, page.getByLabel('What have you decided?'), /no_fault/);
    await typeInto(page, page.getByLabel('Note'), 'Checked it: guard refitted, nothing wrong.');
    await pressOn(page, page.getByRole('button', { name: 'Record the decision' }));
    await expect(page.getByRole('main')).toContainText('No fault found');
    expect((await itemRow(item!.id)).status).toBe('available');
    await context.close();
  });

  test('a report, its filter and a saved view', async ({ browser }, info) => {
    const t = tag(info);
    const context = await browser.newContext({ ...noLogin, viewport: info.project.use.viewport });
    const page = await context.newPage();
    await signInAs(page, E2E.manager);
    await page.goto('/reports');
    await ready(page);
    await pressOn(page, page.getByRole('link', { name: /^Item register/ }));
    await expect(page.getByRole('heading', { level: 1, name: 'Item register' })).toBeVisible();
    await arrowTo(page, page.getByLabel('Kind'), /./);
    await pressOn(page, page.getByRole('button', { name: 'Apply' }));
    await expect(page).toHaveURL(/kind=/);
    const saveView = page.locator('details').filter({ hasText: 'Save view' });
    await pressOn(page, saveView.locator('summary'));
    await typeInto(page, saveView.getByLabel('Name'), `Keyboard view ${t}`);
    await pressOn(page, saveView.getByRole('button', { name: 'Save', exact: true }));
    await expect(
      page
        .getByRole('list', { name: 'Saved views' })
        .getByRole('link', { name: `Keyboard view ${t}` }),
    ).toBeVisible();
    await context.close();
  });

  test('an import', async ({ page }, info) => {
    const t = tag(info);
    await page.goto('/import');
    await ready(page);
    await focusOn(page, page.getByLabel('CSV or Excel (.xlsx) file'));
    await page.getByLabel('CSV or Excel (.xlsx) file').setInputFiles({
      name: 'items.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(`Asset number,Kind,Depot\n${t}-1,Ladder,E2E-A\n`),
    });
    await pressOn(page, page.getByRole('button', { name: 'Check the file' }));
    await expect(page.getByRole('heading', { name: 'No problems found' })).toBeVisible();
    await pressOn(page, page.getByRole('button', { name: /^Store 1 item/ }));
    await expect(page.getByText(/1 item stored\./)).toBeVisible({ timeout: 20_000 });
  });

  test('the full export and anonymising a person who has left', async ({ page }, info) => {
    const t = tag(info);
    const leaver = await withDb(
      async (pool) =>
        (
          await pool.query<{ id: string }>(
            `INSERT INTO core.users (email, display_name) VALUES ($1, $2) RETURNING id`,
            [`leaver.${t.toLowerCase()}@northkit.test`, `Leaver ${t}`],
          )
        ).rows[0]!.id,
    );
    await page.goto('/settings/exports');
    await ready(page);
    const download = page.waitForEvent('download');
    await pressOn(page, page.locator('a[href="/settings/exports/full"]'));
    expect((await download).suggestedFilename()).toMatch(/\.zip$/);
    const anonymise = page.getByRole('region', { name: 'Anonymise a person who has left' });
    await focusOn(page, anonymise.getByLabel('Person'));
    await page.keyboard.type(`Leaver ${t}`);
    await expect(anonymise.getByLabel('Person')).toHaveValue(leaver);
    await typeInto(page, anonymise.getByLabel('Type ANONYMISE to confirm'), 'ANONYMISE');
    await pressOn(page, anonymise.getByRole('button', { name: 'Anonymise this person' }));
    await expect(page.getByText(/Done\. That person is now “Former user/)).toBeVisible();
  });

  test('settings and the appearance choice', async ({ page }) => {
    await page.goto('/settings');
    await ready(page);
    await expectKeyboardClean(page, 'Settings');
    await page.goto('/settings/appearance/preview');
    await ready(page);
    const tryIt = page.getByRole('group', { name: 'Try an appearance' });
    await chooseRadio(page, tryIt.getByRole('radio', { name: 'Dark' }));
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await pressOn(page, page.getByRole('button', { name: 'Save as my choice' }));
    await expect(page.getByText(/Saved:/).first()).toBeVisible({ timeout: 20_000 });
    await pressOn(page, page.getByRole('button', { name: 'Reset to defaults' }));
    await expect(page.getByText(/Back to the defaults/)).toBeVisible();
  });
});

// ---------------------------------------------------------------- focus order on every main page

test('focus order, a visible ring and nothing obscured on every main page', async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  const [item] = await makeItems(1, tag(info));
  const pages = [
    '/',
    '/items',
    `/items/${item!.id}`,
    '/kinds',
    '/who-has-what',
    '/my-kit',
    '/inspections',
    `/inspections/record?item=${item!.id}`,
    '/transfers',
    '/stocktake',
    '/move',
    '/move/out',
    '/reports',
    '/reports/kit-register',
    '/faults',
    `/faults/new?item=${item!.id}`,
    '/import',
    '/users',
    '/notices',
    '/settings',
    '/settings/exports',
    '/settings/appearance/preview',
  ];
  for (const path of pages) {
    await page.goto(path);
    await ready(page);
    await expectKeyboardClean(page, path);
  }
});

test('the sign-in page by keyboard, signed out', async ({ browser }, info) => {
  const context = await browser.newContext({ ...noLogin, viewport: info.project.use.viewport });
  const page = await context.newPage();
  await page.goto('/login');
  await ready(page);
  await expectKeyboardClean(page, '/login');
  await context.close();
});

// ---------------------------------------------------------------- zoom, reflow, tablets, motion

async function withViewport<T>(
  browser: Browser,
  viewport: { width: number; height: number },
  fn: (page: Page) => Promise<T>,
  options: { reducedMotion?: 'reduce' | 'no-preference'; deviceScaleFactor?: number } = {},
): Promise<T> {
  const context = await browser.newContext({
    storageState: 'e2e/.auth/desktop.json',
    viewport,
    ...options,
  });
  const page = await context.newPage();
  try {
    return await fn(page);
  } finally {
    await context.close();
  }
}

const REFLOW_PAGES = [
  '/',
  '/items',
  '/who-has-what',
  '/inspections',
  '/reports/kit-register',
  '/settings/appearance/preview',
  '/move/out',
];

test('200% zoom: every main page keeps its content and never scrolls sideways', async ({
  browser,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'One run is enough: the browser size is set here.');
  // 200% zoom of a 1280 × 800 window is a 640 × 400 CSS viewport.
  await withViewport(
    browser,
    { width: 640, height: 400 },
    async (page) => {
      for (const path of REFLOW_PAGES) {
        await page.goto(path);
        await ready(page);
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        await expectNoSideways(page);
      }
    },
    { deviceScaleFactor: 2 },
  );
});

test('320 px reflow: a single column, nothing lost', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'One run is enough: the browser size is set here.');
  await withViewport(browser, { width: 320, height: 568 }, async (page) => {
    for (const path of REFLOW_PAGES) {
      await page.goto(path);
      await ready(page);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await expectNoSideways(page);
    }
  });
});

test('tablet widths from 768 to 1023 px', async ({ browser }, info) => {
  test.setTimeout(300_000);
  test.skip(info.project.name !== 'desktop', 'One run is enough: the browser size is set here.');
  for (const width of [768, 900, 1023]) {
    await withViewport(browser, { width, height: 1024 }, async (page) => {
      for (const path of [
        '/',
        '/items',
        '/who-has-what',
        '/inspections',
        '/reports/kit-register',
      ]) {
        await page.goto(path);
        await ready(page);
        await expectNoSideways(page);
        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
          .analyze();
        expect(results.violations.map((v) => `${width}px ${path}: ${v.id}`)).toEqual([]);
      }
    });
  }
});

test('reduced motion turns every duration to zero', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'One run is enough: the setting is the browser’s.');
  await withViewport(
    browser,
    { width: 1280, height: 800 },
    async (page) => {
      await page.goto('/');
      await ready(page);
      const durations = await page.evaluate(() => {
        const root = getComputedStyle(document.documentElement);
        const read = (n: string) => root.getPropertyValue(n).trim();
        const running = [...document.querySelectorAll<HTMLElement>('body *')]
          .map((el) => getComputedStyle(el))
          .filter(
            (cs) => cs.animationName !== 'none' && parseFloat(cs.animationDuration) > 0,
          ).length;
        return {
          fast: read('--duration-fast'),
          base: read('--duration-base'),
          press: read('--dur-press'),
          panel: read('--dur-panel'),
          running,
        };
      });
      // Browsers give a zero duration back as 0s or 0ms.
      expect(durations.running).toBe(0);
      for (const [token, value] of Object.entries(durations)) {
        if (token !== 'running') expect(value, `--${token}`).toMatch(/^0m?s$/);
      }
    },
    { reducedMotion: 'reduce' },
  );
});

// ---------------------------------------------------------------- targets and names

test('44 px targets on the main pages and 56 px on the scanner', async ({ page }, info) => {
  test.setTimeout(180_000);
  const [item] = await makeItems(1, tag(info));
  for (const path of [
    '/',
    '/items',
    `/items/${item!.id}`,
    '/inspections',
    '/reports/kit-register',
    '/faults',
    '/settings',
  ]) {
    await page.goto(path);
    await ready(page);
    await expectTouchTargets(page);
  }
  await page.goto('/move/out');
  await ready(page);
  await expectBigTargets(page);
  await page.goto('/stocktake');
  await ready(page);
  await expectTouchTargets(page);
});

test('charts, the share bar, stage rails and icons have names a screen reader can use', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const [item] = await makeItems(1, tag(info));
  await page.goto('/');
  await ready(page);
  for (const chart of await page
    .locator('.chart-svg[role="img"], .share-bar[role="img"], .kpi svg[role="img"]')
    .all()) {
    expect(await chart.getAttribute('aria-label'), 'a chart without a name').toMatch(/\S/);
  }
  const named = await page.locator('[role="img"][aria-label]').count();
  expect(named, 'no named figure on the Overview').toBeGreaterThan(0);
  await expect(page.getByRole('list', { name: 'Key figures' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'In order of urgency' })).toBeVisible();
  // Decorative icons in the menu are hidden from the accessibility tree.
  const bare = await page.locator('nav svg:not([aria-hidden="true"])').count();
  expect(bare).toBe(0);
  await page.goto(`/items/${item!.id}`);
  await ready(page);
  const rail = page.locator('.stage-rail:not(.compact)').first();
  await expect(rail).toHaveAttribute('aria-label', /./);
  await expectAccessible(page);
});
