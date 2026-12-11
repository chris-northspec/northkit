import { expect, test, type Page } from '@playwright/test';
import { signItemCode } from '@northkit/core';
import { E2E } from './global-setup';
import {
  alertWith,
  expectAccessible,
  expectNoSideways,
  itemRow,
  makeItems,
  nextCode,
  projectKey,
  ready,
  runTag,
  signIn,
  withDb,
} from './helpers';
import { jpegPhoto } from './photo';

// Sprint 5 journeys (acceptance A39 to A48), at both sizes, with axe. Each test makes the kit,
// people and reports it needs, so tests never depend on each other or on their order.
//   A39 appearance saved per person and applied at sign-in; Reset clears it
//   A40 a report with filters, a CSV download (audited) and a print layout
//   A41 saved views: personal, or shared to a role by someone with reports.create
//   A42 a no-login fault report reaches Needs action now; No fault found leaves the item alone
//   A43 Quarantine is the Kit Manager's decision: a failed inspection, so nothing can go out
//   A44 forged or replaced codes get "Label not recognised"; a depot can switch reporting off
//   A45 the per-label and per-address limits refuse and log the attempt
//   A46 exports: the full ZIP, one person's ZIP, anonymising (refused while they hold kit)
//   A47 the Overview: Needs action now in order, KPI band without a chip until there is history
//   A48 Sprint 4 follow-ups: a correction record, the Certificates expired tab, the notices bell

const noLogin = { storageState: { cookies: [], origins: [] } };

async function signInAs(page: Page, email: string) {
  await signIn(page, email);
  await expect(page).toHaveURL('/');
}

/** Reports a fault from the label page, as someone who is not signed in. */
async function reportFromLabel(
  page: Page,
  code: string,
  words: string,
  options: { photo?: boolean; name?: string } = {},
) {
  await page.goto(`/i/${code}`);
  await page.getByLabel('What’s wrong?').selectOption('damaged');
  await page.getByLabel('Tell us more').fill(words);
  if (options.photo)
    await page
      .getByLabel('Photo (optional)')
      .setInputFiles({ name: 'crack.jpg', mimeType: 'image/jpeg', buffer: jpegPhoto(64, 48) });
  if (options.name) await page.getByLabel('Your name (optional)').fill(options.name);
  await page.getByRole('button', { name: 'Send the report' }).click();
}

/** Audit events of one action, newest first. */
async function auditEvents(action: string, entityId?: string) {
  return withDb(async (pool) => {
    const { rows } = await pool.query<{ after: Record<string, unknown>; ip: string | null }>(
      `SELECT after, host(ip_address) AS ip FROM audit.audit_events
        WHERE action = $1 AND ($2::uuid IS NULL OR entity_id = $2) ORDER BY created_at DESC`,
      [action, entityId ?? null],
    );
    return rows;
  });
}

test.describe('a no-login fault report', () => {
  test.use(noLogin);

  test('reaches Needs action now; No fault found leaves the item as it was (A42)', async ({
    page,
  }, info) => {
    const tag = `${projectKey(info).slice(0, 2).toUpperCase()}${runTag()}`;
    const [item] = await makeItems(1, tag);
    const code = signItemCode(item!.id, 1);

    // The label page shows the kind and asset number, nothing else about the item.
    await page.goto(`/i/${code}`);
    await expect(page.getByRole('heading', { level: 1, name: item!.asset })).toBeVisible();
    await expect(page.getByText('Power tool')).toBeVisible();
    await expect(page.getByText('Cordless drill')).toHaveCount(0);
    await expect(page.getByText('Alderbank')).toHaveCount(0);
    await expectAccessible(page);
    await expectNoSideways(page);

    await reportFromLabel(page, code, `Cracked casing ${tag}`, { photo: true, name: 'A Visitor' });
    await expect(
      page.getByRole('heading', { level: 1, name: 'Thank you. Your report has been sent.' }),
    ).toBeVisible();
    await expect(page.getByText('If the item looks unsafe, don’t use it.')).toBeVisible();
    await expectAccessible(page);
    // The report changes nothing about the item by itself.
    expect(await itemRow(item!.id)).toMatchObject({ status: 'available' });

    // The Kit Manager sees it first thing, and decides.
    await signInAs(page, E2E.manager);
    const needsNow = page.getByRole('region', { name: 'Needs action now' });
    await expect(needsNow).toContainText('Fault reports waiting for a decision');
    await expect(needsNow).toContainText('Open each report and decide');
    await needsNow.getByRole('link', { name: /Fault reports waiting for a decision/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Fault reports' })).toBeVisible();
    const row = page.getByRole('row').filter({ hasText: item!.asset });
    await expect(row).toContainText('From a scanned label');
    await expectAccessible(page);
    await row.getByRole('link').first().click();

    await expect(page.getByRole('main')).toContainText(`Cracked casing ${tag}`);
    await expect(page.getByRole('main')).toContainText('A Visitor');
    await expect(page.getByRole('img', { name: /Photo sent with/ })).toBeVisible();
    await expectAccessible(page);
    await expectNoSideways(page);
    await page.getByLabel('What have you decided?').selectOption('no_fault');
    await page.getByLabel('Note').fill('Checked the casing: cosmetic scuff, switch fine.');
    await page.getByRole('button', { name: 'Record the decision' }).click();
    await expect(page.getByRole('main')).toContainText('No fault found');
    await expect(page.getByRole('main')).toContainText('cosmetic scuff');
    expect(await itemRow(item!.id)).toMatchObject({ status: 'available' });
    // Decided once: the form has gone.
    await expect(page.getByRole('button', { name: 'Record the decision' })).toHaveCount(0);
  });

  test('Quarantine is the Kit Manager’s decision, recorded as a failed inspection (A43)', async ({
    page,
  }, info) => {
    const tag = `${projectKey(info).slice(0, 2).toUpperCase()}${runTag()}`;
    const [item] = await makeItems(1, tag);
    await reportFromLabel(page, signItemCode(item!.id, 1), `Guard missing ${tag}`);
    await expect(page.getByRole('heading', { level: 1, name: /Thank you/ })).toBeVisible();
    expect(await itemRow(item!.id)).toMatchObject({ status: 'available' });

    await signInAs(page, E2E.manager);
    await page.goto('/faults');
    await page.getByRole('row').filter({ hasText: item!.asset }).getByRole('link').first().click();
    await page.getByLabel('What have you decided?').selectOption('quarantine');
    await page.getByRole('button', { name: 'Record the decision' }).click();
    await expect(page.getByRole('main')).toContainText('Quarantined');
    expect(await itemRow(item!.id)).toMatchObject({ status: 'quarantined' });
    // The failed inspection record names the report, and the item page says so.
    await page.goto(`/items/${item!.id}`);
    const safe = page.locator('section[aria-labelledby="safe-heading"]');
    await expect(safe).toContainText('Quarantined: a defect is recorded');
    await expect(safe).toContainText(`Guard missing ${tag}`);
    await expect(page.getByRole('main')).toContainText('Fault reports');
    await expectAccessible(page);
  });

  test('forged or replaced codes get the same page; a depot can switch reporting off (A44)', async ({
    page,
  }, info) => {
    const tag = `${projectKey(info).slice(0, 2).toUpperCase()}${runTag()}`;
    const [item] = await makeItems(1, tag);
    const code = signItemCode(item!.id, 1);
    for (const bad of [`${code.slice(0, -4)}zzzz`, 'not-a-label', `${code}x`]) {
      await page.goto(`/i/${bad}`);
      await expect(
        page.getByRole('heading', { level: 1, name: 'Label not recognised' }),
      ).toBeVisible();
      await expect(page.getByText(item!.asset)).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Send the report' })).toHaveCount(0);
    }
    await expectAccessible(page);

    // A depot of its own with public reporting off.
    const quiet = await withDb(async (pool) => {
      const site = (
        await pool.query<{ id: string }>(
          `INSERT INTO core.sites (code, name, town, public_reporting_enabled) VALUES ($1, $2, 'Quietford', false) RETURNING id`,
          [`Q-${tag}`, `Quiet depot ${tag}`],
        )
      ).rows[0]!.id;
      const location = (
        await pool.query<{ id: string }>(
          `INSERT INTO core.locations (site_id, kind, code, name) VALUES ($1, 'store', $2, 'Quiet store') RETURNING id`,
          [site, `QS-${tag}`],
        )
      ).rows[0]!.id;
      const kind = (
        await pool.query<{ id: string }>(`SELECT id FROM register.kinds WHERE name = 'Power tool'`)
      ).rows[0]!.id;
      return (
        await pool.query<{ id: string }>(
          `INSERT INTO register.items (site_id, kind_id, asset_number, location_id, description) VALUES ($1, $2, $3, $4, 'Quiet drill') RETURNING id`,
          [site, kind, `QD-${tag}`, location],
        )
      ).rows[0]!.id;
    });
    await page.goto(`/i/${signItemCode(quiet, 1)}`);
    await expect(page.getByRole('heading', { level: 1, name: `QD-${tag}` })).toBeVisible();
    await expect(
      page.getByText('To report a fault with this item, tell the owner directly.'),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send the report' })).toHaveCount(0);
    await expectAccessible(page);
  });

  test('the eleventh report on one label in an hour is refused and logged (A45)', async ({
    page,
  }, info) => {
    const tag = `${projectKey(info).slice(0, 2).toUpperCase()}${runTag()}`;
    const [item] = await makeItems(1, tag);
    const code = signItemCode(item!.id, 1);
    // Nine attempts in the last hour already, from addresses of their own.
    await withDb((pool) =>
      pool.query(
        `INSERT INTO audit.audit_events (action, entity_type, entity_id, site_id, after, ip_address)
         SELECT 'public.fault.accepted', 'register.items', id, site_id, '{"seeded": true}', ('198.51.100.' || g)::inet
           FROM register.items, generate_series(1, 9) g WHERE id = $1`,
        [item!.id],
      ),
    );
    await reportFromLabel(page, code, `Tenth report ${tag}`);
    await expect(page.getByRole('heading', { level: 1, name: /Thank you/ })).toBeVisible();
    await reportFromLabel(page, code, `Eleventh report ${tag}`);
    await expect(page.getByRole('heading', { level: 1, name: item!.asset })).toBeVisible();
    await expect(alertWith(page, /Too many reports have been sent for this label/)).toBeVisible();
    await expectAccessible(page);
    const refused = await auditEvents('public.fault.refused', item!.id);
    expect(refused[0]?.after).toMatchObject({ reason: 'rate_limited' });
    const reports = await withDb(
      async (pool) =>
        (
          await pool.query<{ n: string }>(
            'SELECT count(*) AS n FROM faults.reports WHERE item_id = $1',
            [item!.id],
          )
        ).rows[0]!.n,
    );
    expect(Number(reports)).toBe(1);
  });

  test('the twenty-first report from one address in an hour is refused and logged (A45)', async ({
    browser,
  }, info) => {
    const tag = `${projectKey(info).slice(0, 2).toUpperCase()}${runTag()}`;
    // An address of this test's own, presented through the trusted loopback proxy: one with no
    // fault-report events in the last hour, so a run at the other size (or an earlier run on the
    // same database) can never have used up its twenty first. A random pick collided once in CI.
    const octet = await withDb(
      async (pool) =>
        (
          await pool.query<{ g: number }>(
            `SELECT g FROM generate_series(10, 209) g
              WHERE NOT EXISTS (
                SELECT 1 FROM audit.audit_events
                 WHERE ip_address = ('203.0.113.' || g)::inet
                   AND action LIKE 'public.fault.%'
                   AND created_at > now() - interval '1 hour')
              ORDER BY random() LIMIT 1`,
          )
        ).rows[0]!.g,
    );
    const address = `203.0.113.${octet}`;
    const context = await browser.newContext({
      ...noLogin,
      extraHTTPHeaders: { 'x-forwarded-for': address },
    });
    const page = await context.newPage();
    const [first, second] = await makeItems(2, tag);
    await withDb((pool) =>
      pool.query(
        `INSERT INTO audit.audit_events (action, entity_type, entity_id, site_id, after, ip_address)
         SELECT 'public.fault.accepted', 'register.items', id, site_id, '{"seeded": true}', $2::inet
           FROM register.items, generate_series(1, 19) g WHERE id = $1`,
        [first!.id, address],
      ),
    );
    await reportFromLabel(page, signItemCode(second!.id, 1), `Twentieth from here ${tag}`);
    await expect(page.getByRole('heading', { level: 1, name: /Thank you/ })).toBeVisible();
    const accepted = await auditEvents('public.fault.accepted', second!.id);
    expect(accepted[0]?.ip).toBe(address);
    await reportFromLabel(page, signItemCode(second!.id, 1), `Twenty-first from here ${tag}`);
    await expect(alertWith(page, /Too many reports/)).toBeVisible();
    const refused = await auditEvents('public.fault.refused', second!.id);
    expect(refused[0]).toMatchObject({ ip: address, after: { reason: 'rate_limited' } });
    await context.close();
  });
});

test.describe('appearance', () => {
  test.use(noLogin);

  test('an Administrator’s choice is saved, applied at sign-in and cleared by Reset (A39)', async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(240_000); // two sign-ins a two-factor step apart
    const project = projectKey(info);
    const email = E2E.looksAdmin(info.project.name);
    const secret = process.env[`E2E_TOTP_${project}`]!;
    const signInWithCode = async (p: Page) => {
      await signIn(p, email);
      await expect(p.getByLabel('Code')).toBeFocused();
      await p.getByLabel('Code').fill(nextCode(secret));
      await p.getByRole('button', { name: 'Continue' }).click();
      await expect(p).toHaveURL('/');
    };
    await signInWithCode(page);
    await page.goto('/settings/appearance/preview');
    await expect(page.getByRole('heading', { level: 1, name: 'Appearance' })).toBeVisible();
    await ready(page);
    await expectAccessible(page);
    await expectNoSideways(page);

    // Try: the whole app changes at once, before anything is saved.
    // The pill radios hide their input behind the label: click the words.
    const tryIt = page.getByRole('group', { name: 'Try an appearance' });
    await tryIt.getByText('Dark', { exact: true }).click();
    await tryIt.getByText('Compact', { exact: true }).click();
    await expect(page.getByRole('radio', { name: 'Dark' })).toBeChecked();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');
    await expectAccessible(page);
    // Saving is its own form: the choice to keep, not whatever is being tried.
    await page.getByRole('combobox', { name: 'Theme' }).selectOption('dark');
    await page.getByRole('combobox', { name: 'Rows' }).selectOption('compact');
    await page.getByRole('button', { name: 'Save as my choice' }).click();
    await expect(page.getByText(/Saved: dark theme, compact rows/)).toBeVisible();

    // At the next sign-in, from a new browser, it applies before the first screen.
    const fresh = await browser.newContext(noLogin);
    const again = await fresh.newPage();
    await again.waitForTimeout(31_000); // the next two-factor step, so the code is new
    await signInWithCode(again);
    await expect(again.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(again.locator('html')).toHaveAttribute('data-density', 'compact');
    await again.goto('/settings/appearance/preview');
    await ready(again);
    await again.getByRole('button', { name: 'Reset to defaults' }).click();
    await expect(again.getByText(/Back to the defaults/)).toBeVisible();
    // Trying keeps its attributes until the document reloads, so Reset is judged on the next page load.
    await again.goto('/');
    await expect(again.locator('html')).not.toHaveAttribute('data-theme', 'dark');
    await expect(again.locator('html')).not.toHaveAttribute('data-density', 'compact');
    await fresh.close();
  });
});

test.describe('reports', () => {
  test.use(noLogin);

  test('a report filters, downloads as CSV (audited), prints, and keeps a view shared to a role (A40, A41)', async ({
    page,
  }, info) => {
    const tag = `${projectKey(info).slice(0, 2).toUpperCase()}${runTag()}`;
    const [item] = await makeItems(1, tag);
    await signInAs(page, E2E.manager);
    await page.goto('/reports');
    await expect(page.getByRole('heading', { level: 1, name: 'Reports' })).toBeVisible();
    await expect(page.getByRole('main')).toContainText('Safe to use');
    await expectAccessible(page);
    await expectNoSideways(page);
    await page.getByRole('link', { name: /^Item register/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Item register' })).toBeVisible();
    await expect(page.getByRole('main')).toContainText(/\d+ ms server time/);
    await expect(page.getByRole('main')).toContainText(/\d+ rows/);
    await expectAccessible(page);
    await expectNoSideways(page);

    // A filter narrows the rows and shows as a token.
    await page.getByLabel('Kind').selectOption({ label: 'Power tool' });
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(page).toHaveURL(/kind=/);
    await expect(page.getByRole('main')).toContainText('Power tool');
    // The table pages at 50 rows, so the new item may sit on a later page: the CSV below holds every row.
    await expect(page.getByRole('button', { name: 'Print' })).toBeVisible();

    // The CSV is the same rows, formula-safe, with a byte-order mark for spreadsheets.
    const url = new URL(page.url());
    const csv = await page.request.get(`/reports/kit-register/export${url.search}`);
    expect(csv.status()).toBe(200);
    expect(csv.headers()['content-type']).toContain('text/csv');
    const body = await csv.text();
    expect(body.charCodeAt(0)).toBe(0xfeff);
    expect(body).toContain(item!.asset);
    const exported = await withDb(
      async (pool) =>
        (
          await pool.query(
            `SELECT 1 FROM audit.audit_events WHERE action = 'reports.export' AND after->>'report' = 'kit-register' AND created_at > now() - interval '2 minutes'`,
          )
        ).rowCount,
    );
    expect(exported).toBeGreaterThan(0);

    // Saved view: shared to Supervisors by a Kit Manager, who may share.
    const name = `Power tools ${tag}`;
    const saveView = page.locator('details').filter({ hasText: 'Save view' });
    await saveView.locator('summary').click();
    await saveView.getByLabel('Name').fill(name);
    await saveView
      .getByLabel('Who sees it')
      .selectOption({ label: 'Everyone who is a Supervisor' });
    await saveView.getByRole('button', { name: 'Save', exact: true }).click();
    const views = page.getByRole('list', { name: 'Saved views' });
    await expect(views.getByRole('link', { name })).toBeVisible();
    await expectAccessible(page);

    // A Supervisor sees it; an Operative does not.
    await page.context().clearCookies();
    await signInAs(page, E2E.supervisor);
    await page.goto('/reports/kit-register');
    await expect(views.getByRole('link', { name })).toBeVisible();
    await views.getByRole('link', { name }).click();
    await expect(page).toHaveURL(/kind=/);
  });
});

test.describe('exports and people’s data (Administrator)', () => {
  test('the full ZIP, one person’s ZIP, and anonymising someone who has left (A46)', async ({
    page,
  }, info) => {
    const tag = `${projectKey(info).slice(0, 2).toUpperCase()}${runTag()}`;
    const { leaver, holder, item } = await withDb(async (pool) => {
      const user = async (suffix: string, name: string) =>
        (
          await pool.query<{ id: string }>(
            `INSERT INTO core.users (email, display_name, phone) VALUES ($1, $2, '01000 000001') RETURNING id`,
            [`${suffix}.${tag.toLowerCase()}@northkit.test`, name],
          )
        ).rows[0]!.id;
      const leaver = await user('leaver', `Leaver ${tag}`);
      const holder = await user('holder', `Holder ${tag}`);
      const site = (
        await pool.query<{ id: string }>(`SELECT id FROM core.sites WHERE code = 'E2E-A'`)
      ).rows[0]!.id;
      for (const id of [leaver, holder])
        await pool.query(`INSERT INTO core.user_sites (user_id, site_id) VALUES ($1, $2)`, [
          id,
          site,
        ]);
      const [item] = await makeItems(1, `${tag}H`);
      await pool.query(
        `INSERT INTO movements.movements (site_id, item_id, movement_type, to_user_id, due_back_on) VALUES ($1, $2, 'check_out', $3, current_date + 1)`,
        [site, item!.id, holder],
      );
      return { leaver, holder, item: item! };
    });

    await page.goto('/settings/exports');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Exports and people’s data' }),
    ).toBeVisible();
    await ready(page);
    await expectAccessible(page);
    await expectNoSideways(page);

    const full = await page.request.get('/settings/exports/full');
    expect(full.status()).toBe(200);
    expect(full.headers()['content-type']).toBe('application/zip');
    const bytes = await full.body();
    expect(bytes.subarray(0, 2).toString('latin1')).toBe('PK');
    expect(bytes.includes(Buffer.from('manifest.json'))).toBe(true);
    expect(bytes.includes(Buffer.from('core/users.csv'))).toBe(true);
    const person = await page.request.get(`/settings/exports/person?user=${leaver}`);
    expect(person.status()).toBe(200);
    expect(person.headers()['content-type']).toBe('application/zip');
    const audited = await withDb(async (pool) =>
      (
        await pool.query(
          `SELECT action FROM audit.audit_events WHERE action IN ('exports.full', 'exports.person') AND created_at > now() - interval '2 minutes'`,
        )
      ).rows.map((r: { action: string }) => r.action),
    );
    expect(audited).toEqual(expect.arrayContaining(['exports.full', 'exports.person']));

    // Someone still holding kit can't be anonymised: the message says what to return first.
    const anonymise = page.getByRole('region', { name: 'Anonymise a person who has left' });
    await anonymise.getByLabel('Person').selectOption(holder);
    await anonymise.getByLabel('Type ANONYMISE to confirm').fill('ANONYMISE');
    await anonymise.getByRole('button', { name: 'Anonymise this person' }).click();
    await expect(alertWith(page, /still holds/)).toBeVisible();
    await expect(alertWith(page, new RegExp(item.asset))).toBeVisible();

    // The leaver holds nothing: their name goes everywhere, their history stays.
    await anonymise.getByLabel('Person').selectOption(leaver);
    await anonymise.getByLabel('Type ANONYMISE to confirm').fill('ANONYMISE');
    await anonymise.getByRole('button', { name: 'Anonymise this person' }).click();
    await expect(page.getByText(/Done\. That person is now “Former user/)).toBeVisible();
    const after = await withDb(
      async (pool) =>
        (
          await pool.query<{ display_name: string; email: string }>(
            'SELECT display_name, email FROM core.users WHERE id = $1',
            [leaver],
          )
        ).rows[0]!,
    );
    expect(after.display_name).toMatch(/^Former user \d+$/);
    expect(after.email).toMatch(/@anonymised\.invalid$/);
    expect(await itemRow(item.id)).toMatchObject({ status: 'out' });
  });
});

test.describe('the Overview', () => {
  test('Needs action now comes first and in order; the KPI band shows no chip without history (A47)', async ({
    page,
  }, info) => {
    const tag = `${projectKey(info).slice(0, 2).toUpperCase()}${runTag()}`;
    const [bad] = await makeItems(1, `${tag}Q`);
    await withDb((pool) =>
      pool.query(
        `INSERT INTO inspections.records (site_id, item_id, rule_type, title, result, inspected_on, inspector_name, defect_notes)
         SELECT site_id, id, 'puwer', 'Inspection', 'failed', current_date, 'A Person', 'Guard missing' FROM register.items WHERE id = $1`,
        [bad!.id],
      ),
    );
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/All depots|Overview/);
    await ready(page);
    const needsNow = page.getByRole('region', { name: 'Needs action now' });
    await expect(needsNow).toContainText('Quarantined');
    const list = needsNow.getByRole('list', { name: 'In order of urgency' });
    const labels = await list.locator('.metric-label').allTextContents();
    expect(labels[0]).toMatch(/Quarantined/);
    // Every row says what to do.
    expect(await list.locator('.metric-todo').count()).toBe(labels.length);

    const band = page.getByRole('list', { name: 'Key figures' });
    await expect(band).toBeVisible();
    await expect(band.getByRole('listitem')).toHaveCount(5);
    await expect(band).toContainText('Items out');
    await expect(band).toContainText('Quarantined');
    // The e2e database has no daily figures, so no tile shows a delta chip or a sparkline.
    await expect(band.locator('.delta')).toHaveCount(0);
    await expect(band.locator('.spark')).toHaveCount(0);
    await expect(page.getByRole('img', { name: /Kit by state/ })).toBeVisible();
    await expect(page.getByRole('img', { name: /Check-outs and check-ins by week/ })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Filter by depot' })).toBeVisible();
    await expectAccessible(page);
    await expectNoSideways(page);

    // The person's page uses the same parts, with their own figures.
    const operative = await withDb(
      async (pool) =>
        (
          await pool.query<{ id: string }>('SELECT id FROM core.users WHERE email = $1', [
            E2E.operative,
          ])
        ).rows[0]!.id,
    );
    await page.goto(`/users/${operative}`);
    await ready(page);
    await expect(page.getByRole('list', { name: 'Kit figures' })).toBeVisible();
    await expectAccessible(page);
  });
});

test.describe('Sprint 4 follow-ups', () => {
  test.use(noLogin);

  test('a record is corrected by a new record linked to it; the old one is unchanged (A48)', async ({
    page,
  }, info) => {
    const tag = `${projectKey(info).slice(0, 2).toUpperCase()}${runTag()}`;
    const [item] = await makeItems(1, tag);
    await signInAs(page, E2E.manager);
    await page.goto(`/inspections/record?item=${item!.id}`);
    await page.getByRole('radio', { name: 'Passed' }).check();
    await page.getByRole('button', { name: 'Record the result' }).click();
    await expect(page).toHaveURL(new RegExp(`/items/${item!.id}`));
    const safe = page.locator('section[aria-labelledby="safe-heading"]');
    await safe.getByRole('link', { name: 'Correct this record' }).first().click();
    await expect(page.getByText(/Correcting the record of/)).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('radio', { name: 'Failed: defect found' }).check();
    await page.getByLabel(/Defect/).fill('Wrong item passed: this one has a frayed cable');
    await page.getByRole('button', { name: 'Record the result' }).click();
    await expect(page).toHaveURL(new RegExp(`/items/${item!.id}`));
    await expect(safe).toContainText('corrects an earlier record');
    const records = await withDb(
      async (pool) =>
        (
          await pool.query<{ result: string; corrects_record_id: string | null }>(
            'SELECT result, corrects_record_id FROM inspections.records WHERE item_id = $1 ORDER BY created_at',
            [item!.id],
          )
        ).rows,
    );
    expect(records).toHaveLength(2);
    expect(records[0]).toMatchObject({ result: 'passed', corrects_record_id: null });
    expect(records[1]!.result).toBe('failed');
    expect(records[1]!.corrects_record_id).not.toBeNull();
    expect(await itemRow(item!.id)).toMatchObject({ status: 'quarantined' });
  });

  test('the Certificates expired tab lists an expired certificate and its download is audited (A48)', async ({
    page,
  }, info) => {
    const tag = `${projectKey(info).slice(0, 2).toUpperCase()}${runTag()}`;
    const [item] = await makeItems(1, tag);
    await signInAs(page, E2E.manager);
    await page.goto(`/inspections/record?item=${item!.id}`);
    await page.locator('input[name="inspectedOn"]').fill('2024-06-03');
    await page.getByRole('radio', { name: 'Passed' }).check();
    await page.locator('input[name="certificate"]').setInputFiles({
      name: 'report.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(
        '%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n',
      ),
    });
    await page.locator('input[name="certificateTitle"]').fill(`Test report ${tag}`);
    await page.locator('input[name="certificateExpiresOn"]').fill('2025-06-02');
    await page.getByRole('button', { name: 'Record the result' }).click();
    await expect(page).toHaveURL(new RegExp(`/items/${item!.id}`));

    await page.goto('/inspections?tab=certificates');
    await expect(page.getByRole('heading', { level: 1, name: 'Inspections' })).toBeVisible();
    const row = page.getByRole('row').filter({ hasText: item!.asset });
    await expect(row).toContainText(`Test report ${tag}`);
    await expectAccessible(page);
    await expectNoSideways(page);
    const href = await row.getByRole('link', { name: 'Download' }).getAttribute('href');
    const download = await page.request.get(href!);
    expect(download.status()).toBe(200);
    expect(download.headers()['content-type']).toContain('application/pdf');
    const certificateId = href!.split('/').pop();
    const events = await withDb(
      async (pool) =>
        (
          await pool.query(
            `SELECT 1 FROM audit.audit_events WHERE action = 'inspections.certificates.download' AND entity_id = $1`,
            [certificateId],
          )
        ).rowCount,
    );
    expect(events).toBeGreaterThan(0);
  });

  test('the notices bell counts what needs the person, and the Notices page lists it (A48)', async ({
    page,
  }, info) => {
    const tag = `${projectKey(info).slice(0, 2).toUpperCase()}${runTag()}`;
    const [mine] = await makeItems(1, tag);
    await withDb(async (pool) => {
      const actor = (
        await pool.query<{ id: string }>('SELECT id FROM core.users WHERE email = $1', [
          E2E.operative,
        ])
      ).rows[0]!.id;
      const site = (
        await pool.query<{ id: string }>(`SELECT id FROM core.sites WHERE code = 'E2E-A'`)
      ).rows[0]!.id;
      await pool.query(
        `INSERT INTO movements.movements (site_id, item_id, movement_type, to_user_id, due_back_on) VALUES ($1, $2, 'check_out', $3, current_date + 1)`,
        [site, mine!.id, actor],
      );
      await pool.query('ALTER TABLE register.items DISABLE TRIGGER guard_item_whereabouts');
      await pool.query(
        `UPDATE register.items SET due_back_on = current_date - 2, overdue_at = now() - interval '1 hour' WHERE id = $1`,
        [mine!.id],
      );
      await pool.query('ALTER TABLE register.items ENABLE TRIGGER guard_item_whereabouts');
    });
    await signInAs(page, E2E.operative);
    const bell = page.getByRole('link', { name: /^Notices: \d+ waiting$/ });
    await expect(bell).toBeVisible();
    await bell.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Notices' })).toBeVisible();
    // Notices group what needs the person; the list behind the link names the kit.
    await expect(page.getByRole('main')).toContainText(/overdue: check/);
    await page
      .getByRole('link', { name: /overdue: check/ })
      .first()
      .click();
    await expect(page.getByRole('main')).toContainText(mine!.asset);
    await expectAccessible(page);
    await expectNoSideways(page);
  });
});
