import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { nextCode, signIn } from '../helpers';

// Server time per page on the volume database (S6-3, standard 08): every list (first page
// and a filtered search), the Overview, each report, and the offline sync of 200 queued
// changes, measured as the time to the whole response on localhost (the server's own time
// plus a loopback hop, so an upper bound on server time). Three runs a page; the fastest and
// the median are kept. Results go to PERF_OUT as JSON for docs/performance/.

const PASSWORD = process.env.PERF_PASSWORD ?? '';
const TOTP = process.env.PERF_TOTP ?? '';
const OUT = process.env.PERF_OUT ?? '../../docs/performance/pages.json';
const ADMIN = 'volume.admin@northkit.test';
// A Kit Manager at one depot, as the phone's user is: the offline copy is capped at 20,000
// items, which an Administrator over ten depots exceeds.
const KIT_MANAGER = 'volume.v02.0@northkit.test';
const RUNS = 3;
const BUDGET_MS = 500;
// Known to run over the budget at this volume, with the reason and the plan in
// docs/performance/README.md: a regression past the ceiling still fails the run.
const KNOWN_OVER: Record<string, number> = {
  'Report: utilisation': 1500,
  'Report: utilisation, one year': 2000,
};

interface Timing {
  path: string;
  label: string;
  status: number;
  fastestMs: number;
  medianMs: number;
  bytes: number;
}

const day = (daysAgo: number) =>
  new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);

async function time(request: APIRequestContext, path: string, label = path): Promise<Timing> {
  const ms: number[] = [];
  let status = 0;
  let bytes = 0;
  for (let i = 0; i < RUNS; i++) {
    const t = performance.now();
    const r = await request.get(path, { maxRedirects: 0 });
    const body = await r.body();
    ms.push(performance.now() - t);
    status = r.status();
    bytes = body.length;
  }
  ms.sort((a, b) => a - b);
  return {
    path,
    label,
    status,
    fastestMs: Math.round(ms[0]!),
    medianMs: Math.round(ms[1]!),
    bytes,
  };
}

async function firstLink(page: Page, path: string, pattern: RegExp): Promise<string> {
  await page.goto(path);
  const href = await page.locator('main a[href]').evaluateAll((as, p) => {
    const re = new RegExp(p);
    return (
      (as as HTMLAnchorElement[])
        .map((a) => a.getAttribute('href') ?? '')
        .find((h) => re.test(h)) ?? ''
    );
  }, pattern.source);
  if (!href) throw new Error(`No link matching ${pattern} on ${path}`);
  return href;
}

test('every page and report, and 200 synced changes, on the volume database', async ({
  page,
  browser,
}) => {
  test.skip(!PASSWORD || !TOTP, 'Set PERF_PASSWORD and PERF_TOTP (from the volume seed).');
  await signIn(page, ADMIN, PASSWORD);
  await page.getByLabel('Code').fill(nextCode(TOTP));
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL('/');
  const request = page.request;

  const itemPath = await firstLink(page, '/items', /^\/items\/[0-9a-f-]{36}$/);
  const personPath = await firstLink(page, '/users', /^\/users\/[0-9a-f-]{36}$/);
  const faultPath = await firstLink(page, '/faults', /^\/faults\/[0-9a-f-]{36}$/);

  const pages: [string, string][] = [
    ['/', 'Overview, all depots'],
    ['/?site=V01', 'Overview, the largest depot'],
    ['/items', 'Items, first page'],
    ['/items?q=V01-0001', 'Items, search'],
    ['/items?status=out', 'Items, out only'],
    ['/items?site=V01', 'Items, one depot'],
    [itemPath, 'Item record'],
    ['/kinds', 'Kinds'],
    ['/who-has-what', 'Who has what, by person'],
    ['/who-has-what?view=van', 'Who has what, by van'],
    ['/who-has-what?overdue=1', 'Who has what, overdue only'],
    ['/my-kit', 'My kit'],
    ['/inspections', 'Inspections, due this month'],
    ['/inspections?tab=overdue', 'Inspections, overdue'],
    ['/inspections?tab=all&q=V01-00', 'Inspections, all with a search'],
    ['/transfers', 'Transfers'],
    ['/stocktake', 'Stocktake'],
    ['/faults', 'Fault reports, open'],
    ['/faults?status=all', 'Fault reports, all'],
    [faultPath, 'Fault record'],
    ['/sites', 'Depots'],
    ['/users', 'People'],
    [personPath, 'Person view'],
    ['/roles', 'Roles'],
    ['/audit', 'Audit log, first page'],
    [`/audit?type=movement&from=${day(30)}&to=${day(0)}`, 'Audit log, movements in 30 days'],
    ['/notices', 'Notices'],
    ['/reports', 'Reports index'],
    ['/settings', 'Settings'],
    ['/settings/exports', 'Exports'],
    ['/import', 'Import'],
  ];
  const reports: [string, string][] = [
    ['/reports/kit-register', 'Report: kit register'],
    ['/reports/kit-register?kind=Ladder&q=V01', 'Report: kit register, filtered'],
    ['/reports/hired-in', 'Report: hired in'],
    ['/reports/utilisation', 'Report: utilisation'],
    [`/reports/utilisation?from=${day(365)}&to=${day(0)}`, 'Report: utilisation, one year'],
    ['/reports/movements-out', 'Report: movements out'],
    [
      `/reports/movements-out?from=${day(90)}&to=${day(0)}&group=van`,
      'Report: movements out, 90 days by van',
    ],
    ['/reports/missing-found', 'Report: missing and found'],
    ['/reports/transfers', 'Report: transfers'],
    ['/reports/inspections-due', 'Report: inspections due'],
    ['/reports/inspections-due?status=overdue', 'Report: inspections overdue'],
    ['/reports/quarantined', 'Report: quarantined'],
    ['/reports/certificates', 'Report: certificates'],
    ['/reports/pre-use-failures', 'Report: pre-use failures'],
    ['/reports/stocktake-differences', 'Report: stocktake differences'],
    ['/reports/last-counted', 'Report: last counted'],
    ['/reports/audit', 'Report: audit'],
    [`/reports/audit?from=${day(7)}&to=${day(0)}`, 'Report: audit, 7 days'],
  ];
  const results: Timing[] = [];
  for (const [path, label] of [...pages, ...reports]) {
    const t = await time(request, path, label);
    results.push(t);
    process.stdout.write(
      `${String(t.medianMs).padStart(5)} ms  ${String(t.fastestMs).padStart(5)} ms  ${t.status}  ${label}` +
        '\n',
    );
  }

  // The offline copy of the kit, then 200 queued changes sent one at a time as the phone does.
  const depot = await browser.newContext();
  const depotPage = await depot.newPage();
  await signIn(depotPage, KIT_MANAGER, PASSWORD);
  await expect(depotPage).toHaveURL('/');
  const depotRequest = depotPage.request;
  const headers = { 'x-northkit-sync': '1', origin: new URL(depotPage.url()).origin };
  const t0 = performance.now();
  const kit = await depotRequest.get('/api/offline/kit', { headers });
  const kitMs = Math.round(performance.now() - t0);
  expect(kit.status()).toBe(200);
  // The snapshot's short field names: s status, p a kit's part count, o the kit a part belongs to.
  const snapshot = (await kit.json()) as {
    items: { id: string; s: string; p?: number; o?: string }[];
  };
  const available = snapshot.items.filter((i) => i.s === 'available' && !i.p && !i.o).slice(0, 200);
  expect(available.length).toBe(200);
  const sync: number[] = [];
  const t1 = performance.now();
  for (const item of available) {
    const t = performance.now();
    const r = await depotRequest.post('/api/sync', {
      headers,
      data: {
        kind: 'check_out',
        clientId: crypto.randomUUID(),
        itemId: item.id,
        destination: { kind: 'me' },
      },
    });
    sync.push(performance.now() - t);
    expect(r.status(), await r.text()).toBe(200);
  }
  const syncTotalMs = Math.round(performance.now() - t1);
  for (const item of available) {
    const r = await depotRequest.post('/api/sync', {
      headers,
      data: { kind: 'check_in', clientId: crypto.randomUUID(), itemId: item.id },
    });
    expect(r.status(), await r.text()).toBe(200);
  }
  await depot.close();
  sync.sort((a, b) => a - b);
  const syncResult = {
    changes: available.length,
    totalMs: syncTotalMs,
    medianMs: Math.round(sync[Math.floor(sync.length / 2)]!),
    slowestMs: Math.round(sync[sync.length - 1]!),
    kitCopyMs: kitMs,
    kitCopyItems: snapshot.items.length,
  };
  process.stdout.write(
    `sync: ${syncResult.changes} changes in ${syncResult.totalMs} ms (median ${syncResult.medianMs} ms, slowest ${syncResult.slowestMs} ms); kit copy ${kitMs} ms for ${snapshot.items.length} items` +
      '\n',
  );

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(
    OUT,
    JSON.stringify(
      {
        measuredAt: new Date().toISOString(),
        budgetMs: BUDGET_MS,
        pages: results,
        sync: syncResult,
      },
      null,
      2,
    ) + '\n',
  );
  const over = results.filter(
    (r) => r.status !== 200 || r.medianMs > (KNOWN_OVER[r.label] ?? BUDGET_MS),
  );
  expect(over.map((r) => `${r.label}: ${r.status} in ${r.medianMs} ms`)).toEqual([]);
});
