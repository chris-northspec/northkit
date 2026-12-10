import { mkdtempSync } from 'node:fs';
import { rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ActorContext } from '../src/context';
import { ValidationError } from '../src/errors';
import { filePath } from '../src/files/storage';
import { getFault, submitPublicFault } from '../src/services/faults';
import { createItem } from '../src/services/items';
import { listKinds } from '../src/services/kinds';
import { itemLabelCode } from '../src/services/labels';
import { applyRetention } from '../src/services/retention';
import { updateSetting } from '../src/services/settings';
import { fixtures, type Fixtures } from './fixtures';
import { jpegWithExif } from './samples';

// S5-3 (A49): retention periods for fault-report photos and the audit log, both "keep" until an
// Administrator sets them, applied by the worker. A photo past its period is removed and the
// report says when; the report itself stays. Audit months older than the period are dropped
// whole (the database function is proved in packages/db/test/sprint5.test.ts).

let f: Fixtures;
let siteA: string;
let storeA: string;
let admin: ActorContext;
let manager: ActorContext;
let kindId: string;
let dir: string;
const JPEG = jpegWithExif();

beforeAll(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'nk-retention-'));
  process.env.NORTHKIT_FILES_DIR = dir;
  f = fixtures();
  siteA = await f.site(`RT${f.tag}`, 'Retention depot');
  storeA = (
    await f.admin.query<{ id: string }>(
      `INSERT INTO core.locations (site_id, kind, code, name) VALUES ($1, 'store', 'STORE', 'Store') RETURNING id`,
      [siteA],
    )
  ).rows[0]!.id;
  const adm = await f.user({ roles: ['admin'], allSites: true, mfa: true });
  const mgr = await f.user({ roles: ['kit_manager'], siteIds: [siteA] });
  admin = await f.actor(adm.id);
  manager = await f.actor(mgr.id);
  kindId = (await listKinds(f.db, manager)).find((k) => k.name === 'Power tool')!.id;
});
afterAll(async () => {
  await updateSetting(f.db, admin, 'retention.fault_photo_days', 0);
  await updateSetting(f.db, admin, 'retention.audit_days', 0);
  await f.close();
  delete process.env.NORTHKIT_FILES_DIR;
  await rm(dir, { recursive: true, force: true });
});

describe('retention (A49)', () => {
  it('keeps everything until a period is set, then removes only photos past it', async () => {
    const item = await createItem(f.db, manager, {
      siteId: siteA,
      kindId,
      assetNumber: `RT1${f.tag}`,
      locationId: storeA,
    });
    const code = await itemLabelCode(f.db, manager, item.id);
    const old = await submitPublicFault(
      f.db,
      code,
      { problem: 'damaged', details: 'Old report' },
      { bytes: JPEG },
      {
        ipAddress: '203.0.113.50',
      },
    );
    const fresh = await submitPublicFault(
      f.db,
      code,
      { problem: 'damaged', details: 'New report' },
      { bytes: JPEG },
      {
        ipAddress: '203.0.113.51',
      },
    );
    // Back-date the old report for the test only: the guard otherwise keeps a report as reported.
    await f.admin.query('ALTER TABLE faults.reports DISABLE TRIGGER guard_change');
    try {
      await f.admin.query(
        `UPDATE faults.reports SET reported_at = now() - interval '100 days' WHERE id = $1`,
        [old.reportId],
      );
    } finally {
      await f.admin.query('ALTER TABLE faults.reports ENABLE TRIGGER guard_change');
    }
    const { rows } = await f.admin.query<{ photo_key: string }>(
      'SELECT photo_key FROM faults.reports WHERE id = $1',
      [old.reportId],
    );
    const oldKey = rows[0]!.photo_key;
    await expect(stat(filePath(oldKey))).resolves.toBeTruthy();

    // Default: keep.
    expect(await applyRetention(f.db)).toEqual({ photosRemoved: 0, auditMonthsDropped: 0 });
    await expect(stat(filePath(oldKey))).resolves.toBeTruthy();

    await updateSetting(f.db, admin, 'retention.fault_photo_days', 90);
    const run = await applyRetention(f.db);
    expect(run.photosRemoved).toBe(1);
    await expect(stat(filePath(oldKey))).rejects.toThrow();
    const gone = await getFault(f.db, manager, old.reportId);
    expect(gone.hasPhoto).toBe(false);
    expect(gone.photoRemovedAt).not.toBeNull();
    expect(gone.details).toBe('Old report');
    expect((await getFault(f.db, manager, fresh.reportId)).hasPhoto).toBe(true);
    // Running again does nothing more.
    expect((await applyRetention(f.db)).photosRemoved).toBe(0);
  });

  it('refuses an audit period under 30 days and keeps the log at 0', async () => {
    const err = await updateSetting(f.db, admin, 'retention.audit_days', 7).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ValidationError);
    expect(JSON.stringify((err as ValidationError).fields)).toMatch(/30 days/);
    await updateSetting(f.db, admin, 'retention.audit_days', 0);
    expect((await applyRetention(f.db)).auditMonthsDropped).toBe(0);
    // With a long period and no old partitions in the test database, nothing is dropped.
    await updateSetting(f.db, admin, 'retention.audit_days', 3650);
    expect((await applyRetention(f.db)).auditMonthsDropped).toBe(0);
  });
});
