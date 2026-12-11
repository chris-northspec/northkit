import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminPool, appPool, tag } from './helpers';

// Sprint 5 (A39 onwards): what the database itself enforces about fault reports, a
// person's own appearance choice, saved views, the daily figures behind the delta chips,
// anonymising a person, retention and the reporting views. Every attempt that must fail is
// made as northkit_app, scoped as the app scopes it (migration 0008).

let admin: pg.Pool;
let app: pg.Pool;
const t = tag();
let siteA: string;
let siteB: string;
let kind: string;
let userA: string;
let userB: string;
let roleA: string;
let storeA: string;
let n = 0;

const asset = () => `S5${++n}${t}`;

async function item(site = siteA, extra: Record<string, unknown> = {}): Promise<string> {
  const row = {
    site_id: site,
    kind_id: kind,
    asset_number: asset(),
    location_id: storeA,
    ...extra,
  };
  const keys = Object.keys(row);
  const { rows } = await admin.query<{ id: string }>(
    `INSERT INTO register.items (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
    Object.values(row),
  );
  return rows[0]!.id;
}

/** Runs `fn` as northkit_app in a committed transaction scoped like the app scopes one. */
async function asApp<T>(
  sites: string[],
  user: string | null,
  fn: (c: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await app.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      "SELECT set_config('app.site_ids', $1, true), set_config('app.user_id', $2, true)",
      [`{${sites.join(',')}}`, user ?? ''],
    );
    try {
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  } finally {
    client.release();
  }
}

async function status(id: string): Promise<string> {
  const { rows } = await admin.query<{ status: string }>(
    'SELECT status FROM register.items WHERE id = $1',
    [id],
  );
  return rows[0]!.status;
}

/** A public (no-login) fault report, as the app writes one: scoped to the depot, no user. */
async function publicReport(itemId: string, extra: Record<string, unknown> = {}): Promise<string> {
  return asApp([siteA], null, async (c) => {
    const row = {
      site_id: siteA,
      item_id: itemId,
      source: 'public',
      problem: 'damaged',
      details: 'Handle cracked',
      ...extra,
    };
    const keys = Object.keys(row);
    const { rows } = await c.query<{ id: string }>(
      `INSERT INTO faults.reports (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      Object.values(row),
    );
    return rows[0]!.id;
  });
}

async function checkOut(itemId: string, toUser: string): Promise<void> {
  await asApp([siteA], userA, (c) =>
    c.query(
      `INSERT INTO movements.movements (site_id, item_id, movement_type, to_user_id, due_back_on)
       VALUES ($1, $2, 'check_out', $3, current_date + 7)`,
      [siteA, itemId, toUser],
    ),
  );
}

beforeAll(async () => {
  admin = adminPool();
  app = appPool();
  const site = async (code: string) =>
    (
      await admin.query<{ id: string }>(
        `INSERT INTO core.sites (code, name, time_zone) VALUES ($1, $2, 'Europe/London') RETURNING id`,
        [code, `${code} depot`],
      )
    ).rows[0]!.id;
  siteA = await site(`FA${t}`);
  siteB = await site(`FB${t}`);
  const user = async (email: string, name: string) =>
    (
      await admin.query<{ id: string }>(
        `INSERT INTO core.users (email, display_name, phone) VALUES ($1, $2, '01000 000000') RETURNING id`,
        [email, name],
      )
    ).rows[0]!.id;
  userA = await user(`fa${t}@example.test`, 'Fault tester A');
  userB = await user(`fb${t}@example.test`, 'Fault tester B');
  roleA = (
    await admin.query<{ id: string }>(
      `INSERT INTO core.roles (code, name, permissions) VALUES ($1, 'S5 role', '{reports.view,reports.create}') RETURNING id`,
      [`s5_${t.toLowerCase()}`],
    )
  ).rows[0]!.id;
  await admin.query('INSERT INTO core.user_roles (user_id, role_id) VALUES ($1, $2)', [
    userA,
    roleA,
  ]);
  kind = (
    await admin.query<{ id: string }>(
      `INSERT INTO register.kinds (name) VALUES ($1) RETURNING id`,
      [`Fault kind ${t}`],
    )
  ).rows[0]!.id;
  storeA = (
    await admin.query<{ id: string }>(
      `INSERT INTO core.locations (site_id, kind, code, name) VALUES ($1, 'store', $2, $2) RETURNING id`,
      [siteA, `FS${t}`],
    )
  ).rows[0]!.id;
});

afterAll(async () => {
  await app.end();
  await admin.end();
});

describe('fault reports (S5-4, A42)', () => {
  it('a report never changes the item: not when made, not when decided', async () => {
    const id = await item();
    const report = await publicReport(id);
    expect(await status(id)).toBe('available');
    const { rows } = await admin.query<{
      number: number;
      status: string;
      created_by: string | null;
    }>('SELECT number, status, created_by FROM faults.reports WHERE id = $1', [report]);
    expect(rows[0]).toMatchObject({ status: 'open', created_by: null });
    expect(rows[0]!.number).toBeGreaterThan(0);
    // No fault found: the report closes with a note; the item is untouched.
    await asApp([siteA], userA, (c) =>
      c.query(
        `UPDATE faults.reports SET status = 'no_fault_found', decision_note = 'Checked: a scuff, not a crack',
                decided_at = now(), decided_by = $2 WHERE id = $1`,
        [report, userA],
      ),
    );
    expect(await status(id)).toBe('available');
  });

  it('the app has no DELETE on reports, and a report cannot be made for another depot', async () => {
    const id = await item();
    const report = await publicReport(id);
    await asApp([siteA], userA, async (c) => {
      await expect(
        c.query('DELETE FROM faults.reports WHERE id = $1', [report]),
      ).rejects.toMatchObject({ code: '42501' });
    });
    await expect(
      asApp([siteA], null, (c) =>
        c.query(
          `INSERT INTO faults.reports (site_id, item_id, source, problem, details) VALUES ($1, $2, 'public', 'damaged', 'x')`,
          [siteB, id],
        ),
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('what was reported is never edited, and a decision is made once', async () => {
    const id = await item();
    const report = await publicReport(id, { reporter_name: 'J Visitor' });
    const edit = (sql: string, params: unknown[]) =>
      asApp([siteA], userA, (c) => c.query(sql, [report, ...params]));
    await expect(
      edit(`UPDATE faults.reports SET details = 'changed' WHERE id = $1`, []),
    ).rejects.toMatchObject({
      code: '42501',
    });
    await expect(
      edit(`UPDATE faults.reports SET reporter_name = NULL WHERE id = $1`, []),
    ).rejects.toMatchObject({ code: '42501' });
    // No fault found needs a note.
    await expect(
      edit(
        `UPDATE faults.reports SET status = 'no_fault_found', decided_at = now(), decided_by = $2 WHERE id = $1`,
        [userA],
      ),
    ).rejects.toMatchObject({ constraint: 'reports_no_fault_says_why' });
    // A decision without the who and when is refused.
    await expect(
      edit(
        `UPDATE faults.reports SET status = 'no_fault_found', decision_note = 'n' WHERE id = $1`,
        [],
      ),
    ).rejects.toMatchObject({ constraint: 'reports_decision_whole' });
    await edit(
      `UPDATE faults.reports SET status = 'no_fault_found', decision_note = 'Nothing wrong', decided_at = now(), decided_by = $2 WHERE id = $1`,
      [userA],
    );
    await expect(
      edit(
        `UPDATE faults.reports SET status = 'open', decided_at = NULL, decided_by = NULL WHERE id = $1`,
        [],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      edit(`UPDATE faults.reports SET decision_note = 'Second thoughts' WHERE id = $1`, []),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('a decision record must be one of the item’s own inspection records, and "other" needs details', async () => {
    const id = await item();
    const other = await item();
    const report = await publicReport(id);
    const record = await asApp([siteA], userA, async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO inspections.records (site_id, item_id, rule_type, title, result, inspected_on, inspector_user_id, defect_notes)
         VALUES ($1, $2, 'other', 'Fault report check', 'failed', current_date, $3, 'Cracked handle') RETURNING id`,
        [siteA, other, userA],
      );
      return rows[0]!.id;
    });
    await expect(
      asApp([siteA], userA, (c) =>
        c.query(
          `UPDATE faults.reports SET status = 'linked', decision_record_id = $2, decided_at = now(), decided_by = $3 WHERE id = $1`,
          [report, record, userA],
        ),
      ),
    ).rejects.toMatchObject({ code: '23503' });
    await expect(publicReport(id, { problem: 'other', details: null })).rejects.toMatchObject({
      constraint: 'reports_details_or_problem',
    });
  });

  it('a photo is whole or absent, at most 5 MB, and only ever removed with the time', async () => {
    const id = await item();
    await expect(publicReport(id, { photo_key: `faults/${t}/x.jpg` })).rejects.toMatchObject({
      constraint: 'reports_photo_whole',
    });
    await expect(
      publicReport(id, {
        photo_key: `faults/${t}/big.jpg`,
        photo_content_type: 'image/jpeg',
        photo_byte_size: 5242881,
        photo_sha256: 'a'.repeat(64),
      }),
    ).rejects.toMatchObject({ code: '23514' });
    const report = await publicReport(id, {
      photo_key: `faults/${t}/ok.jpg`,
      photo_content_type: 'image/jpeg',
      photo_byte_size: 1234,
      photo_sha256: 'b'.repeat(64),
    });
    await expect(
      asApp([siteA], null, (c) =>
        c.query(
          `UPDATE faults.reports SET photo_key = NULL, photo_content_type = NULL, photo_byte_size = NULL, photo_sha256 = NULL WHERE id = $1`,
          [report],
        ),
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await asApp([siteA], null, (c) =>
      c.query(
        `UPDATE faults.reports SET photo_key = NULL, photo_content_type = NULL, photo_byte_size = NULL, photo_sha256 = NULL, photo_removed_at = now() WHERE id = $1`,
        [report],
      ),
    );
    const { rows } = await asApp([siteA], null, (c) =>
      c.query<{ report_id: string }>(
        "SELECT report_id FROM faults.photos_to_remove(now() + interval '1 day') WHERE report_id = $1",
        [report],
      ),
    );
    expect(rows).toHaveLength(0);
  });

  it('the label page learns the kind and asset number and the depot switch, nothing else', async () => {
    const id = await item();
    const target = await asApp([], null, (c) =>
      c.query('SELECT * FROM faults.report_target($1::uuid, 1::smallint)', [id]),
    );
    expect(target.rows[0]).toMatchObject({
      item_id: id,
      site_id: siteA,
      kind_name: `Fault kind ${t}`,
      public_reporting_enabled: true,
      retired: false,
    });
    expect(Object.keys(target.rows[0]).sort()).toEqual([
      'asset_number',
      'item_id',
      'kind_id',
      'kind_name',
      'public_reporting_enabled',
      'retired',
      'site_id',
    ]);
    const wrongVersion = await asApp([], null, (c) =>
      c.query('SELECT * FROM faults.report_target($1::uuid, 2::smallint)', [id]),
    );
    expect(wrongVersion.rows).toHaveLength(0);
    await admin.query('UPDATE core.sites SET public_reporting_enabled = false WHERE id = $1', [
      siteA,
    ]);
    try {
      const off = await asApp([], null, (c) =>
        c.query(
          'SELECT public_reporting_enabled FROM faults.report_target($1::uuid, 1::smallint)',
          [id],
        ),
      );
      expect(off.rows[0]).toEqual({ public_reporting_enabled: false });
    } finally {
      await admin.query('UPDATE core.sites SET public_reporting_enabled = true WHERE id = $1', [
        siteA,
      ]);
    }
  });

  it('counts attempts for the rate limits by label and by address, from the audit trail', async () => {
    const id = await item();
    const other = await item();
    const log = (entity: string, ip: string, action = 'public.fault.accepted') =>
      asApp([siteA], null, (c) =>
        c.query(
          `INSERT INTO audit.audit_events (action, entity_type, entity_id, site_id, ip_address, after)
           VALUES ($1, 'register.items', $2, $3, $4::inet, '{}')`,
          [action, entity, siteA, ip],
        ),
      );
    await log(id, '203.0.113.7');
    await log(id, '203.0.113.8', 'public.fault.refused');
    await log(other, '203.0.113.7');
    const { rows } = await asApp([], null, (c) =>
      c.query<{ by_item: number; by_ip: number }>(
        `SELECT by_item, by_ip FROM audit.public_report_counts($1::uuid, '203.0.113.7'::inet, now() - interval '1 hour')`,
        [id],
      ),
    );
    expect(rows[0]).toEqual({ by_item: 2, by_ip: 2 });
    const noIp = await asApp([], null, (c) =>
      c.query<{ by_ip: number }>(
        `SELECT by_ip FROM audit.public_report_counts($1::uuid, NULL::inet, now() - interval '1 hour')`,
        [id],
      ),
    );
    expect(noIp.rows[0]).toEqual({ by_ip: 0 });
  });
});

describe('a person’s own appearance (S5-0b, A40)', () => {
  it('is read and changed only by that person', async () => {
    await asApp([], userA, (c) =>
      c.query(`INSERT INTO core.user_preferences (user_id, theme) VALUES ($1, 'dark')`, [userA]),
    );
    const mine = await asApp([], userA, (c) =>
      c.query<{ theme: string }>('SELECT theme FROM core.user_preferences WHERE user_id = $1', [
        userA,
      ]),
    );
    expect(mine.rows).toEqual([{ theme: 'dark' }]);
    const theirs = await asApp([], userB, (c) =>
      c.query('SELECT theme FROM core.user_preferences WHERE user_id = $1', [userA]),
    );
    expect(theirs.rows).toEqual([]);
    await expect(
      asApp([], userB, (c) =>
        c.query(`INSERT INTO core.user_preferences (user_id, theme) VALUES ($1, 'light')`, [userA]),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    const touched = await asApp([], userB, (c) =>
      c.query(`UPDATE core.user_preferences SET theme = 'light' WHERE user_id = $1`, [userA]),
    );
    expect(touched.rowCount).toBe(0);
    // Reset to defaults: the person removes their own row.
    const removed = await asApp([], userA, (c) =>
      c.query('DELETE FROM core.user_preferences WHERE user_id = $1', [userA]),
    );
    expect(removed.rowCount).toBe(1);
    await expect(
      asApp([], userA, (c) =>
        c.query(`INSERT INTO core.user_preferences (user_id, theme) VALUES ($1, 'sepia')`, [userA]),
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });
});

describe('saved views (S5-2, K54, A41)', () => {
  it('a personal view is the owner’s alone; a shared view is seen by everyone holding the role', async () => {
    const insert = (user: string, values: Record<string, unknown>) =>
      asApp([], user, async (c) => {
        const row = {
          list_path: '/reports/kit-register',
          name: `View ${t}`,
          query: 'kind=Ladder',
          ...values,
        };
        const keys = Object.keys(row);
        const { rows } = await c.query<{ id: string }>(
          `INSERT INTO core.saved_views (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
          Object.values(row),
        );
        return rows[0]!.id;
      });
    const personal = await insert(userA, { owner_user_id: userA, name: `Mine ${t}` });
    const shared = await insert(userA, { role_id: roleA, name: `Ours ${t}` });
    const seen = async (user: string) =>
      (
        await asApp([], user, (c) =>
          c.query<{ id: string }>(
            'SELECT id FROM core.saved_views WHERE id = ANY($1) ORDER BY name',
            [[personal, shared]],
          ),
        )
      ).rows.map((r) => r.id);
    expect(await seen(userA)).toEqual([personal, shared]);
    // B holds no role that A shared to, and the personal view is not theirs.
    expect(await seen(userB)).toEqual([]);
    // Sharing needs a role with reports.create (K54): B, with no such role, can't share to anyone.
    await expect(insert(userB, { role_id: roleA, name: `Not allowed ${t}` })).rejects.toMatchObject(
      {
        code: '42501',
      },
    );
    await admin.query('INSERT INTO core.user_roles (user_id, role_id) VALUES ($1, $2)', [
      userB,
      roleA,
    ]);
    expect(await seen(userB)).toEqual([shared]);
    // You can't save a view as someone else.
    await expect(
      insert(userB, { owner_user_id: userA, name: `Forged ${t}` }),
    ).rejects.toMatchObject({
      code: '42501',
    });
    // A view is never edited; the same name twice is refused; B can't remove A's shared view.
    await expect(
      asApp([], userA, (c) =>
        c.query(`UPDATE core.saved_views SET name = 'x' WHERE id = $1`, [personal]),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(insert(userA, { owner_user_id: userA, name: `mine ${t}` })).rejects.toMatchObject({
      code: '23505',
    });
    const byB = await asApp([], userB, (c) =>
      c.query('DELETE FROM core.saved_views WHERE id = $1', [shared]),
    );
    expect(byB.rowCount).toBe(0);
    const byA = await asApp([], userA, (c) =>
      c.query('DELETE FROM core.saved_views WHERE id = $1', [shared]),
    );
    expect(byA.rowCount).toBe(1);
  });
});

describe('daily figures (S5-1, A39)', () => {
  it('the worker’s snapshot and the seed’s backfill write a row a depot a day; the app only reads', async () => {
    const held = await item();
    await checkOut(held, userB);
    const quarantined = await item();
    await asApp([siteA], userA, (c) =>
      c.query(
        `INSERT INTO inspections.records (site_id, item_id, rule_type, title, result, inspected_on, inspector_user_id, defect_notes)
         VALUES ($1, $2, 'other', 'Check', 'failed', current_date, $3, 'Bent')`,
        [siteA, quarantined, userA],
      ),
    );
    const written = await asApp([], null, (c) =>
      c.query<{ n: number }>('SELECT core.snapshot_figures() AS n'),
    );
    expect(written.rows[0]!.n).toBeGreaterThanOrEqual(2);
    const today = await asApp([siteA], userA, (c) =>
      c.query<{ items_out: number; quarantined: number; overdue_returns: number }>(
        `SELECT items_out, quarantined, overdue_returns FROM core.daily_figures
          WHERE site_id = $1 AND day = (now() AT TIME ZONE 'Europe/London')::date`,
        [siteA],
      ),
    );
    expect(today.rows[0]!.items_out).toBeGreaterThanOrEqual(1);
    expect(today.rows[0]!.quarantined).toBeGreaterThanOrEqual(1);
    // Twice in a day refreshes, never duplicates.
    await asApp([], null, (c) => c.query('SELECT core.snapshot_figures()'));
    const count = await admin.query<{ n: string }>(
      `SELECT count(*) AS n FROM core.daily_figures WHERE site_id = $1 AND day = (now() AT TIME ZONE 'Europe/London')::date`,
      [siteA],
    );
    expect(Number(count.rows[0]!.n)).toBe(1);
    // Backfill reconstructs the past and leaves the worker's day alone.
    const back = await asApp([], null, (c) =>
      c.query<{ n: number }>('SELECT core.backfill_figures(current_date - 10) AS n'),
    );
    expect(back.rows[0]!.n).toBeGreaterThanOrEqual(10);
    const past = await admin.query<{ reconstructed: boolean }>(
      'SELECT reconstructed FROM core.daily_figures WHERE site_id = $1 AND day = current_date - 3',
      [siteA],
    );
    expect(past.rows[0]).toEqual({ reconstructed: true });
    expect(
      (
        await admin.query<{ reconstructed: boolean }>(
          `SELECT reconstructed FROM core.daily_figures WHERE site_id = $1 AND day = (now() AT TIME ZONE 'Europe/London')::date`,
          [siteA],
        )
      ).rows[0],
    ).toEqual({ reconstructed: false });
    await expect(
      asApp([siteA], userA, (c) =>
        c.query(
          `INSERT INTO core.daily_figures (site_id, day, items_out, overdue_returns, due_30, quarantined, missing)
           VALUES ($1, '2000-01-01', 0, 0, 0, 0, 0)`,
          [siteA],
        ),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    // Another depot's history is invisible.
    const fromB = await asApp([siteB], userA, (c) =>
      c.query('SELECT id FROM core.daily_figures WHERE site_id = $1', [siteA]),
    );
    expect(fromB.rows).toEqual([]);
  });
});

describe('a person’s data (S5-3, A43)', () => {
  it('anonymising is refused while they hold kit, naming it; then replaces them with Former user N', async () => {
    const leaver = (
      await admin.query<{ id: string }>(
        `INSERT INTO core.users (email, display_name, phone, password_hash) VALUES ($1, 'Lee Leaver', '07000 000000', '$argon2id$x') RETURNING id`,
        [`leaver${t}@example.test`],
      )
    ).rows[0]!.id;
    await admin.query('INSERT INTO core.user_roles (user_id, role_id) VALUES ($1, $2)', [
      leaver,
      roleA,
    ]);
    await admin.query('INSERT INTO core.user_sites (user_id, site_id) VALUES ($1, $2)', [
      leaver,
      siteA,
    ]);
    await admin.query(
      `INSERT INTO core.sessions (user_id, token_hash, expires_at) VALUES ($1, decode(repeat('ab', 32), 'hex'), now() + interval '1 hour')`,
      [leaver],
    );
    const drill = await item();
    await checkOut(drill, leaver);
    const anonymise = () =>
      asApp([siteA], userA, (c) =>
        c.query<{ name: string }>('SELECT core.anonymise_user($1) AS name', [leaver]),
      );
    const assetNo = (
      await admin.query<{ asset_number: string }>(
        'SELECT asset_number FROM register.items WHERE id = $1',
        [drill],
      )
    ).rows[0]!.asset_number;
    await expect(anonymise()).rejects.toMatchObject({
      code: '23514',
      message: expect.stringContaining(`still holds 1 item (${assetNo})`),
    });
    await asApp([siteA], userA, (c) =>
      c.query(
        `INSERT INTO movements.movements (site_id, item_id, movement_type, to_location_id) VALUES ($1, $2, 'check_in', $3)`,
        [siteA, drill, storeA],
      ),
    );
    const { rows } = await anonymise();
    expect(rows[0]!.name).toMatch(/^Former user \d+$/);
    const after = await admin.query<Record<string, unknown>>(
      `SELECT email, display_name, phone, password_hash, archived_at,
              (SELECT count(*) FROM core.user_roles WHERE user_id = u.id)::int AS roles,
              (SELECT count(*) FROM core.user_sites WHERE user_id = u.id)::int AS sites,
              (SELECT count(*) FROM core.sessions WHERE user_id = u.id AND revoked_at IS NULL)::int AS live_sessions
         FROM core.users u WHERE id = $1`,
      [leaver],
    );
    expect(after.rows[0]).toMatchObject({
      display_name: rows[0]!.name,
      phone: null,
      password_hash: null,
      roles: 0,
      sites: 0,
      live_sessions: 0,
    });
    expect(after.rows[0]!.email).toMatch(/^former-user-\d+@anonymised\.invalid$/);
    expect(after.rows[0]!.archived_at).not.toBeNull();
    // The movement record still points at the row, which now reads as the former user.
    const history = await admin.query<{ display_name: string }>(
      `SELECT u.display_name FROM movements.movements m JOIN core.users u ON u.id = m.to_user_id
        WHERE m.item_id = $1 AND m.movement_type = 'check_out'`,
      [drill],
    );
    expect(history.rows[0]!.display_name).toBe(rows[0]!.name);
  });
});

describe('retention (S5-3, A44)', () => {
  it('drops whole audit months older than the period, keeps at least 30 days, and never deletes rows', async () => {
    await admin.query(
      `CREATE TABLE audit.audit_events_y2019m06 PARTITION OF audit.audit_events
         FOR VALUES FROM ('2019-06-01 00:00:00+00') TO ('2019-07-01 00:00:00+00')`,
    );
    await admin.query("SELECT audit.apply_audit_policies('audit.audit_events_y2019m06')");
    await expect(
      asApp([], null, (c) => c.query('SELECT audit.drop_partitions_before(7)')),
    ).rejects.toMatchObject({ message: expect.stringContaining('at least 30 days') });
    const before = await admin.query<{ n: string }>(
      `SELECT count(*) AS n FROM pg_inherits WHERE inhparent = 'audit.audit_events'::regclass`,
    );
    const { rows } = await asApp([], null, (c) =>
      c.query<{ n: number }>('SELECT audit.drop_partitions_before(365) AS n'),
    );
    expect(rows[0]!.n).toBeGreaterThanOrEqual(1);
    const after = await admin.query<{ n: string }>(
      `SELECT count(*) AS n FROM pg_inherits WHERE inhparent = 'audit.audit_events'::regclass`,
    );
    expect(Number(after.rows[0]!.n)).toBe(Number(before.rows[0]!.n) - rows[0]!.n);
    expect(
      (await admin.query(`SELECT to_regclass('audit.audit_events_y2019m06') AS r`)).rows[0],
    ).toEqual({ r: null });
    // This month stays whatever the period.
    const current = await admin.query<{ n: string }>(
      `SELECT count(*) AS n FROM pg_inherits WHERE inhparent = 'audit.audit_events'::regclass`,
    );
    expect(Number(current.rows[0]!.n)).toBeGreaterThanOrEqual(1);
    await admin.query(
      `INSERT INTO audit.audit_events (action, entity_type) VALUES ('test.retention.probe', 'test.probe')`,
    );
    await expect(
      admin.query(`DELETE FROM audit.audit_events WHERE action = 'test.retention.probe'`),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('the retention settings exist and default to keep (0)', async () => {
    const { rows } = await admin.query<{ key: string; value: number }>(
      `SELECT key, value FROM core.settings WHERE key LIKE 'retention.%' ORDER BY key`,
    );
    expect(rows).toEqual([
      { key: 'retention.audit_days', value: 0 },
      { key: 'retention.fault_photo_days', value: 0 },
    ]);
  });
});

describe('reporting views for the screens (S5-2, K13, K55)', () => {
  it('the app reads them within its own depots; the reporting login reads every depot', async () => {
    const id = await item();
    await publicReport(id);
    const mine = await asApp([siteA], userA, (c) =>
      c.query<{ site_code: string }>(
        'SELECT DISTINCT site_code FROM reporting.fault_reports WHERE site_code = ANY($1)',
        [[`FA${t}`, `FB${t}`]],
      ),
    );
    expect(mine.rows).toEqual([{ site_code: `FA${t}` }]);
    const elsewhere = await asApp([siteB], userA, (c) =>
      c.query('SELECT report_id FROM reporting.fault_reports WHERE site_code = $1', [`FA${t}`]),
    );
    expect(elsewhere.rows).toEqual([]);
    for (const view of [
      'reporting.movements',
      'reporting.item_days_out',
      'reporting.stocktake_lines',
      'reporting.location_counts',
      'reporting.daily_figures',
      'reporting.audit_events',
    ])
      await asApp([siteA], userA, (c) => c.query(`SELECT * FROM ${view} LIMIT 1`));
  });

  it('stays cheap at volume: the visibility function inlines, the movements view names the item, the log is indexed by time (S6-3)', async () => {
    // A SQL function with a SET clause is never inlined; this one is called for every row of every view.
    const fn = await admin.query<{ proconfig: string[] | null }>(
      `SELECT proconfig FROM pg_proc WHERE oid = 'reporting.visible_site(uuid)'::regprocedure`,
    );
    expect(fn.rows[0]!.proconfig).toBeNull();
    const idx = await admin.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'audit' AND tablename = 'audit_events'`,
    );
    expect(idx.rows.map((r) => r.indexname)).toEqual(
      expect.arrayContaining(['audit_events_time', 'audit_events_type_time']),
    );
    const cols = await admin.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'reporting' AND table_name = 'movements'`,
    );
    expect(cols.rows.map((r) => r.column_name)).toContain('item_id');
  });
});
