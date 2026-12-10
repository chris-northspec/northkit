import { connectionSettings, createDb, createPool, optionalEnv } from '@northkit/db';
import {
  deleteOldSessions,
  makePendingThumbnails,
  rollAuditPartitions,
  runItemImports,
  sendDailyReminders,
  applyRetention,
  snapshotDailyFigures,
} from '@northkit/core';
import { PgBoss } from 'pg-boss';
import { log } from './log';

// Scheduled jobs (copied from NorthKeep main, 944121d). The queue lives in PostgreSQL
// (schema pgboss), so there is nothing else to install. Times are UTC. Later sprints add
// their jobs here.
const pool = createPool('app', { max: 3 });
const db = createDb(pool);

const JOBS = [
  { name: 'audit-roll-partitions', cron: '15 1 * * *', run: () => rollAuditPartitions(db) },
  { name: 'sessions-delete-old', cron: '30 1 * * *', run: () => deleteOldSessions(db) },
  // S2-3: thumbnails for item photos, made here so uploads stay quick.
  { name: 'photo-thumbnails', cron: '* * * * *', run: () => makePendingThumbnails(db) },
  // S2-5: spreadsheet imports of items: checks the queued ones, stores the ones asked for.
  { name: 'item-imports', cron: '* * * * *', run: () => runItemImports(db) },
  // S4, IN-4: inspection and certificate reminders at 30, 14 and 3 days, and overdue returns,
  // through the customer's own mail server (or the outbox on the files volume). Each goes once.
  {
    name: 'reminders-daily',
    cron: '0 7 * * *',
    run: () => sendDailyReminders(db, optionalEnv('NORTHKIT_PUBLIC_URL') ?? null),
  },
  // S5-1: the day's Overview figures for every depot, for the "vs same day last week" chips.
  { name: 'figures-daily', cron: '30 23 * * *', run: () => snapshotDailyFigures(db) },
  // S5-3: retention: fault-report photos past their period, and whole audit months past theirs.
  {
    name: 'retention-daily',
    cron: '0 2 * * *',
    run: async () => {
      const r = await applyRetention(db);
      return r.photosRemoved + r.auditMonthsDropped;
    },
  },
] as const;

const boss = new PgBoss({
  ...connectionSettings('app'),
  schema: 'pgboss',
  // Migration 0001 creates the schema (owned by northkit_app); the app role can't create schemas.
  createSchema: false,
  application_name: 'northkit-worker',
  max: 4,
  options: '-c TimeZone=UTC',
  openTelemetry: { enabled: false },
});
boss.on('error', (error: Error) => log('error', 'queue error', { error: error.message }));

await boss.start();
for (const job of JOBS) {
  await boss.createQueue(job.name);
  await boss.schedule(job.name, job.cron);
  await boss.work(job.name, async () => {
    const count = await job.run();
    if (count) log('info', 'job finished', { job: job.name, count });
  });
  // Run once at start-up as well, so nothing waits for the first tick.
  log('info', 'job finished', { job: job.name, count: await job.run(), at: 'startup' });
}
log('info', 'worker started', { jobs: JOBS.map((job) => job.name) });

async function shutdown(signal: string): Promise<void> {
  log('info', 'worker stopping', { signal });
  await boss.stop({ graceful: true });
  await db.destroy();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
