import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ActorContext } from '../src/context';
import { ForbiddenError, NotFoundError, ValidationError } from '../src/errors';
import { dashboard, personFigures, weekStartOf } from '../src/services/dashboard';
import { createItem } from '../src/services/items';
import { listKinds } from '../src/services/kinds';
import { checkIn, checkOut } from '../src/services/movements';
import {
  REPORTS,
  REPORT_PAGE_SIZE,
  REPORT_SLUGS,
  emptyFilters,
  reportCsv,
  reportDefinition,
  reportKinds,
  runReport,
  siteCodesFor,
} from '../src/services/reports';
import { snapshotDailyFigures } from '../src/services/retention';
import { fixtures, type Fixtures } from './fixtures';

// S5-1 (A40): the Overview's KPI band shows a delta chip only when the same day last week was
// recorded, the share bar adds up to the kit, and the chart has twelve weeks with the twelve
// before. S5-2 (A47, A48): every report runs from the reporting views, sorted and paged, and
// exports as CSV with an audit event.

let f: Fixtures;
let siteA: string;
let siteB: string;
let storeA: string;
let manager: ActorContext;
let operative: ActorContext;
let viewer: ActorContext;
let kindId: string;
let n = 0;

async function newItem(site = siteA, location = storeA) {
  return createItem(f.db, manager, {
    siteId: site,
    kindId,
    assetNumber: `DR${++n}${f.tag}`,
    locationId: location,
  });
}

beforeAll(async () => {
  f = fixtures();
  siteA = await f.site(`DA${f.tag}`, 'Dashboard depot A');
  siteB = await f.site(`DB${f.tag}`, 'Dashboard depot B');
  const loc = async (site: string) =>
    (
      await f.admin.query<{ id: string }>(
        `INSERT INTO core.locations (site_id, kind, code, name) VALUES ($1, 'store', 'STORE', 'Store') RETURNING id`,
        [site],
      )
    ).rows[0]!.id;
  storeA = await loc(siteA);
  await loc(siteB);
  const mgr = await f.user({ roles: ['kit_manager'], siteIds: [siteA, siteB] });
  const op = await f.user({ roles: ['operative'], siteIds: [siteA] });
  const view = await f.user({ roles: ['viewer'], siteIds: [siteA] });
  manager = await f.actor(mgr.id);
  operative = await f.actor(op.id);
  viewer = await f.actor(view.id);
  kindId = (await listKinds(f.db, manager)).find((k) => k.name === 'Power tool')!.id;
});
afterAll(async () => f.close());

describe('the Overview figures (A40)', () => {
  it('shows no delta chip without a row for the same day last week, then a real one', async () => {
    const a = await newItem();
    await newItem();
    await checkOut(f.db, operative, { itemId: a.id, destination: { kind: 'me' } });
    const before = await dashboard(f.db, manager, [siteA]);
    const out = before.kpis!.find((k) => k.key === 'out')!;
    expect(out.value).toBe(1);
    expect(out.delta).toBeNull();
    expect(out.spark).toBeNull();
    expect(before.share!.find((s) => s.key === 'out')!.value).toBe(1);
    expect(before.share!.find((s) => s.key === 'available')!.value).toBe(1);
    expect(before.chart!.weeks.length).toBe(12);
    expect(before.chart!.previous.length).toBe(12);
    expect(before.chart!.weeks.at(-1)!.out).toBeGreaterThanOrEqual(1);

    // A week ago, this depot had three items out: today's figure is two fewer.
    const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
    await f.admin.query(
      `INSERT INTO core.daily_figures (site_id, day, items_out, overdue_returns, due_30, quarantined, missing, reconstructed)
       VALUES ($1, $2, 3, 1, 0, 0, 0, true)`,
      [siteA, weekAgo],
    );
    const after = await dashboard(f.db, manager, [siteA]);
    expect(after.kpis!.find((k) => k.key === 'out')!.delta).toBe(-2);
    expect(after.kpis!.find((k) => k.key === 'overdue')!.delta).toBe(-1);
    // With depot B in the filter too, B has no row that day, so no chip.
    const both = await dashboard(f.db, manager, [siteA, siteB]);
    expect(both.kpis!.find((k) => k.key === 'out')!.delta).toBeNull();
    expect(both.faults.total).toBe(0);
  });

  it('has a sparkline only from seven recorded days, and the worker snapshot writes today', async () => {
    const written = await snapshotDailyFigures(f.db);
    expect(written).toBeGreaterThanOrEqual(1);
    for (let ago = 1; ago <= 8; ago += 1)
      await f.admin.query(
        `INSERT INTO core.daily_figures (site_id, day, items_out, overdue_returns, due_30, quarantined, missing, reconstructed)
         VALUES ($1, current_date - $2::int, $2, 0, 0, 0, 0, true) ON CONFLICT DO NOTHING`,
        [siteB, ago],
      );
    const d = await dashboard(f.db, manager, [siteB]);
    const out = d.kpis!.find((k) => k.key === 'out')!;
    expect(out.spark!.length).toBeGreaterThanOrEqual(7);
    expect(out.spark![0]).toBe(8);
  });

  it('gives a viewer the figures read-only and refuses someone with no role at all', async () => {
    const d = await dashboard(f.db, viewer, [siteA]);
    expect(d.kpis).not.toBeNull();
    const nobody = await f.actor((await f.user({ siteIds: [siteA] })).id);
    await expect(dashboard(f.db, nobody, [siteA])).rejects.toThrow(ForbiddenError);
  });

  it('counts one person’s kit the same way, with no chips', async () => {
    const mine = await personFigures(f.db, operative, operative.userId);
    expect(mine.holding).toBe(1);
    expect(mine.byKind).toEqual([{ key: 'Power tool', label: 'Power tool', value: 1 }]);
    expect(mine.checkedOut30).toBeGreaterThanOrEqual(1);
    await expect(personFigures(f.db, operative, manager.userId)).rejects.toThrow(ForbiddenError);
    expect((await personFigures(f.db, manager, operative.userId)).holding).toBe(1);
  });

  it('starts weeks on a Monday', () => {
    expect(weekStartOf(new Date('2026-12-10T12:00:00Z'))).toBe('2026-12-07');
    expect(weekStartOf(new Date('2026-12-06T23:00:00Z'))).toBe('2026-11-30');
  });
});

describe('the reports area (A47, A48)', () => {
  it('runs every report from the reporting views, sorted and paged, under the time limit on test data', async () => {
    const codes = await siteCodesFor(f.db, manager, [siteA, siteB]);
    expect(codes!.length).toBe(2);
    for (const slug of REPORT_SLUGS) {
      const page = await runReport(
        f.db,
        manager,
        slug,
        { ...emptyFilters(), siteCodes: codes },
        1,
        10,
      );
      expect(page.definition.slug).toBe(slug);
      expect(page.rows.length).toBeLessThanOrEqual(10);
      expect(page.total).toBeGreaterThanOrEqual(page.rows.length);
      expect(page.ms, slug).toBeLessThan(500);
      for (const row of page.rows)
        for (const col of page.definition.columns)
          expect(Object.keys(row), `${slug}.${col.key}`).toContain(col.key);
    }
    expect(REPORTS.map((r) => r.section)).toEqual(
      expect.arrayContaining(['kit', 'movements', 'safe', 'stocktakes', 'audit']),
    );
  });

  it('filters by depot and kind, and refuses bad dates', async () => {
    const codes = await siteCodesFor(f.db, manager, [siteA]);
    const page = await runReport(f.db, manager, 'kit-register', {
      ...emptyFilters(),
      siteCodes: codes,
      kind: 'Power tool',
    });
    expect(page.total).toBeGreaterThanOrEqual(2);
    expect(page.rows.every((r) => r.site_code === codes![0] && r.kind_name === 'Power tool')).toBe(
      true,
    );
    const none = await runReport(f.db, manager, 'kit-register', {
      ...emptyFilters(),
      siteCodes: codes,
      kind: 'Lifting gear',
    });
    expect(none.total).toBe(0);
    await expect(
      runReport(f.db, manager, 'missing-found', {
        ...emptyFilters(),
        from: '2026-13-01',
        to: null,
      }),
    ).rejects.toThrow(ValidationError);
    await expect(runReport(f.db, manager, 'no-such-report', emptyFilters())).rejects.toThrow(
      NotFoundError,
    );
    expect(reportDefinition('utilisation')!.groups!.length).toBe(2);
  });

  it('lists what is out by person from each item’s latest check-out (S6-3)', async () => {
    const a = await newItem();
    await checkOut(f.db, operative, { itemId: a.id, destination: { kind: 'me' } });
    const codes = await siteCodesFor(f.db, manager, [siteA]);
    const page = await runReport(
      f.db,
      manager,
      'movements-out',
      { ...emptyFilters(), siteCodes: codes, group: 'person' },
      1,
      REPORT_PAGE_SIZE,
    );
    const row = page.rows.find((r) => r.asset_number === a.asset_number);
    expect(row).toBeDefined();
    const name = await f.admin.query<{ display_name: string }>(
      'SELECT display_name FROM core.users WHERE id = $1',
      [operative.userId],
    );
    expect(row!.holder).toBe(name.rows[0]!.display_name);
    expect(row!.overdue).toBe('');
    expect(page.rows.every((r) => typeof r.holder === 'string' && r.holder !== '')).toBe(true);
    // Checked back in, it leaves the report.
    await checkIn(f.db, operative, { itemId: a.id });
    const after = await runReport(
      f.db,
      manager,
      'movements-out',
      { ...emptyFilters(), siteCodes: codes, group: 'person' },
      1,
      REPORT_PAGE_SIZE,
    );
    expect(after.rows.find((r) => r.asset_number === a.asset_number)).toBeUndefined();
    expect(await reportKinds(f.db, manager)).toContain('Power tool');
  });

  it('needs reports.view; a viewer with it reads only their depots', async () => {
    const all = await runReport(f.db, viewer, 'kit-register', emptyFilters());
    expect(all.rows.every((r) => String(r.site_code).startsWith('DA'))).toBe(true);
    await expect(runReport(f.db, operative, 'kit-register', emptyFilters())).rejects.toThrow(
      ForbiddenError,
    );
  });

  it('exports the whole report as CSV, formula-safe, with an audit event', async () => {
    const codes = await siteCodesFor(f.db, manager, [siteA]);
    let text = '';
    for await (const chunk of reportCsv(f.db, manager, 'kit-register', {
      ...emptyFilters(),
      siteCodes: codes,
    }))
      text += chunk;
    const lines = text
      .replace(/^\uFEFF/, '')
      .trim()
      .split(/\r?\n/);
    expect(lines[0]).toBe('Asset number,Kind,Depot,Location,Status,Make,Model,Serial,Bought');
    expect(lines.length).toBeGreaterThanOrEqual(3);
    expect(text).toContain(`DR1${f.tag}`);
    const { rows } = await f.admin.query<{ after: { report: string } }>(
      `SELECT after FROM audit.audit_events WHERE action = 'reports.export' AND created_by = $1 ORDER BY created_at DESC LIMIT 1`,
      [manager.userId],
    );
    expect(rows[0]!.after.report).toBe('kit-register');
  });
});
