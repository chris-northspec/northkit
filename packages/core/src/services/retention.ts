import { sql, withScope, type Db } from '@northkit/db';
import { removeStored } from '../files/storage';
import { getSetting } from './settings';

// Retention (S5-3): two periods an Administrator sets, both "keep" (0) until they do.
//   * retention.fault_photo_days: a fault report's photo is removed after this many days;
//     the report, with what was said, stays. The row records when the photo went.
//   * retention.audit_days: whole months of the audit log older than this are dropped, by
//     an owner function; rows are never deleted one by one (the log is append-only).
// The worker runs applyRetention once a day; running it twice does nothing more.

export interface RetentionRun {
  photosRemoved: number;
  auditMonthsDropped: number;
}

export async function removeOldFaultPhotos(db: Db, now = new Date()): Promise<number> {
  const days = await getSetting(db, 'retention.fault_photo_days');
  if (days <= 0) return 0;
  const before = new Date(now.getTime() - days * 86_400_000);
  let removed = 0;
  for (;;) {
    const { rows } = await sql<{ report_id: string; site_id: string; photo_key: string }>`
      SELECT report_id, site_id, photo_key FROM faults.photos_to_remove(${before}, 200)`.execute(
      db,
    );
    if (!rows.length) break;
    for (const r of rows) {
      await withScope(db, { siteIds: [r.site_id], userId: null }, (tx) =>
        tx
          .updateTable('faults.reports')
          .set({
            photo_key: null,
            photo_content_type: null,
            photo_byte_size: null,
            photo_sha256: null,
            photo_removed_at: now,
          })
          .where('id', '=', r.report_id)
          .execute(),
      );
      await removeStored(r.photo_key).catch(() => {});
      removed += 1;
    }
    if (rows.length < 200) break;
  }
  return removed;
}

export async function dropOldAuditMonths(db: Db): Promise<number> {
  const days = await getSetting(db, 'retention.audit_days');
  if (days <= 0) return 0;
  const { rows } = await sql<{
    n: number;
  }>`SELECT audit.drop_partitions_before(${days}) AS n`.execute(db);
  return rows[0]?.n ?? 0;
}

export async function applyRetention(db: Db, now = new Date()): Promise<RetentionRun> {
  return {
    photosRemoved: await removeOldFaultPhotos(db, now),
    auditMonthsDropped: await dropOldAuditMonths(db),
  };
}

/** The worker's evening snapshot of the Overview's figures (S5-1). */
export async function snapshotDailyFigures(db: Db, now = new Date()): Promise<number> {
  const { rows } = await sql<{ n: number }>`SELECT core.snapshot_figures(${now}) AS n`.execute(db);
  return rows[0]?.n ?? 0;
}
