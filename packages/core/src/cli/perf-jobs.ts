import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createDb, createPool, optionalEnv, sql, withScope, type Db } from '@northkit/db';
import { loadActor } from '../auth/sessions';
import { fullExport } from '../services/exports';
import {
  checkItemImport,
  itemImportTemplateCsv,
  loadItemImport,
  requestItemImportLoad,
  startItemImport,
} from '../services/item-import';
import { sendDailyReminders } from '../services/reminders';
import { applyRetention, snapshotDailyFigures } from '../services/retention';
import { fail, say } from './output';

// pnpm perf:jobs — development only (S6-3). On the volume database (pnpm db:seed-volume),
// times what the worker and the big buttons do: the daily figures job, the reminders job,
// the retention job, an import of 2,000 rows, and the full export (streamed; the peak
// memory of this process is sampled while it runs). Then the isolation probe at scale
// (S6-2): as the app role scoped to one depot, every site-owned table shows no row of any
// other depot. Writes docs/performance/jobs.json (or PERF_OUT).

const OUT =
  optionalEnv('PERF_OUT') ??
  path.join(process.cwd(), '..', '..', 'docs', 'performance', 'jobs.json');
const admin = createPool('admin', { max: 4 });
const app = createPool('app', { max: 2 });

async function timed<T>(
  label: string,
  fn: () => Promise<T>,
): Promise<{ label: string; ms: number; result: T }> {
  const t = performance.now();
  const result = await fn();
  const ms = Math.round(performance.now() - t);
  say(`${String(ms).padStart(7)} ms  ${label}`);
  return { label, ms, result };
}

try {
  const database = optionalEnv('NORTHKIT_DB_NAME') ?? 'northkit';
  if (!/test/.test(database))
    throw new Error(`NORTHKIT_DB_NAME is "${database}"; this runs on a test database only.`);
  const db: Db = createDb(admin);
  const adminId = (
    await admin.query<{ id: string }>(
      `SELECT id FROM core.users WHERE email = 'volume.admin@northkit.test'`,
    )
  ).rows[0]?.id;
  if (!adminId) throw new Error('Run pnpm db:seed-volume first.');
  const actor = await db.transaction().execute((tx) => loadActor(tx, adminId, { allSites: true }));
  const jobs: { label: string; ms: number; note: string }[] = [];

  const figures = await timed('figures-daily (10 depots)', () => snapshotDailyFigures(db));
  jobs.push({ ...figures, note: `${figures.result} depot rows written` });
  const reminders = await timed('reminders-daily', () => sendDailyReminders(db));
  jobs.push({ ...reminders, note: `${reminders.result} emails queued to the outbox` });
  const retention = await timed('retention-daily (nothing to remove: periods are 0)', () =>
    applyRetention(db),
  );
  jobs.push({ ...retention, note: JSON.stringify(retention.result) });

  // An import of 2,000 rows: checked, then loaded, as the worker does it. A previous run's
  // rows go first, so the check does not refuse them as duplicates.
  await admin.query(
    `DELETE FROM inspections.schedules WHERE item_id IN (SELECT id FROM register.items WHERE asset_number LIKE 'IMP-%')`,
  );
  await admin.query(
    `DELETE FROM register.items WHERE asset_number LIKE 'IMP-%' AND status = 'available'`,
  );
  const header = itemImportTemplateCsv().split('\n')[0]!;
  const rows = Array.from({ length: 2000 }, (_, i) =>
    [
      `IMP-${String(i + 1).padStart(6, '0')}`,
      'Ladder',
      'V10',
      `SN-IMP-${i + 1}`,
      'Werner',
      'Model 1',
      `Imported ladder ${i + 1}`,
      '2025-01-15',
      '120',
      'owned',
      '',
      '',
      '',
      'V10-STORE',
      'no',
      '',
      '',
    ].join(','),
  );
  const csv = Buffer.from([header, ...rows].join('\n') + '\n', 'utf8');
  const started = await timed('import: store the file', () =>
    startItemImport(db, actor, 'volume-import.csv', csv),
  );
  const checked = await timed('import: check 2,000 rows', () =>
    checkItemImport(db, started.result.id),
  );
  if (checked.result.status !== 'ready')
    throw new Error(
      `Import check ended ${checked.result.status}: ${JSON.stringify(checked.result).slice(0, 500)}`,
    );
  await requestItemImportLoad(db, actor, started.result.id);
  const loaded = await timed('import: load 2,000 rows', () =>
    loadItemImport(db, started.result.id),
  );
  jobs.push({ label: 'import of 2,000 rows (check)', ms: checked.ms, note: checked.result.status });
  jobs.push({ label: 'import of 2,000 rows (load)', ms: loaded.ms, note: loaded.result.status });

  // The full export, streamed to nothing, with the process's peak memory sampled.
  const baseline = process.memoryUsage().rss;
  let peak = baseline;
  const sampler = setInterval(() => {
    peak = Math.max(peak, process.memoryUsage().rss);
  }, 100);
  let bytes = 0;
  const exported = await timed('full export (ZIP, streamed)', async () => {
    for await (const chunk of fullExport(db, actor)) bytes += chunk.length;
    return bytes;
  });
  clearInterval(sampler);
  const mb = (n: number) => `${(n / 1024 / 1024).toFixed(0)} MB`;
  jobs.push({
    label: 'full export',
    ms: exported.ms,
    note: `${mb(bytes)} written; process memory ${mb(baseline)} before, peak ${mb(peak)} during`,
  });
  say(`export: ${mb(bytes)}; memory ${mb(baseline)} before, peak ${mb(peak)}`);

  // Isolation at scale: as the app role scoped to depot V01, no site-owned table shows another depot.
  const siteId = (await admin.query<{ id: string }>(`SELECT id FROM core.sites WHERE code = 'V01'`))
    .rows[0]!.id;
  const tables = (
    await admin.query<{ schema: string; name: string }>(
      `SELECT n.nspname AS schema, c.relname AS name
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'site_id' AND NOT a.attisdropped
        WHERE c.relkind IN ('r', 'p') AND c.relrowsecurity AND NOT c.relispartition
          AND n.nspname NOT IN ('pg_catalog', 'information_schema')
        ORDER BY 1, 2`,
    )
  ).rows;
  const appDb = createDb(app);
  const isolation: { table: string; visible: number; otherDepots: number }[] = [];
  for (const t of tables) {
    const row = await withScope(
      appDb,
      { siteIds: [siteId], userId: adminId, readOnly: true },
      async (tx) => {
        const r = await sql<{ visible: string; others: string }>`
        SELECT count(*) AS visible, count(*) FILTER (WHERE site_id <> ${siteId}::uuid) AS others
          FROM ${sql.raw(`${t.schema}.${t.name}`)}`.execute(tx);
        return r.rows[0]!;
      },
    );
    isolation.push({
      table: `${t.schema}.${t.name}`,
      visible: Number(row.visible),
      otherDepots: Number(row.others),
    });
  }
  const leaks = isolation.filter((r) => r.otherDepots > 0);
  say(
    `isolation at scale: ${tables.length} site-owned tables as the app role scoped to V01, ${leaks.length} showing another depot`,
  );
  for (const r of isolation)
    say(`  ${r.visible.toString().padStart(8)} visible  ${r.otherDepots} others  ${r.table}`);
  if (leaks.length) throw new Error(`Isolation failed: ${leaks.map((l) => l.table).join(', ')}`);

  mkdirSync(path.dirname(OUT), { recursive: true });
  writeFileSync(
    OUT,
    JSON.stringify({ measuredAt: new Date().toISOString(), jobs, isolation }, null, 2) + '\n',
  );
  say(`written ${OUT}`);
} catch (error) {
  fail(error);
} finally {
  await Promise.all([admin.end(), app.end()]);
}
