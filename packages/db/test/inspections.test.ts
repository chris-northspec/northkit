import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminPool, appPool, tag } from './helpers';

// Sprint 4 (A11, A12, A13): what the database itself enforces about whether kit is safe to
// use. Every attempt that must fail is made as northkit_app, scoped to a depot as the app
// scopes it. An inspection record is evidence, made by a signed-in person; a failed one
// quarantines the item and only a passed one clears it (migration 0007).

let admin: pg.Pool;
let app: pg.Pool;
const t = tag();
let siteA: string;
let siteB: string;
let kind: string;
let kindWithRules: string;
let userA: string;
let storeA: string;
let vanA: string;
let n = 0;

const asset = () => `IN${++n}${t}`;

async function item(site = siteA, extra: Record<string, unknown> = {}): Promise<string> {
  const row = { site_id: site, kind_id: kind, asset_number: asset(), location_id: null, ...extra };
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

interface RecordInput {
  item: string;
  result: 'passed' | 'failed';
  ruleType?: string;
  title?: string;
  inspectedOn?: string;
  inspectorUser?: string | null;
  inspectorName?: string | null;
  defect?: string | null;
  scheduleId?: string | null;
  checklist?: string | null;
  corrects?: string | null;
  site?: string;
}

const recordSql = `INSERT INTO inspections.records
  (site_id, item_id, schedule_id, rule_type, title, result, inspected_on, inspector_user_id, inspector_name, defect_notes, checklist, corrects_record_id)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12) RETURNING id, item_status_before`;

function recordParams(r: RecordInput): unknown[] {
  return [
    r.site ?? siteA,
    r.item,
    r.scheduleId ?? null,
    r.ruleType ?? 'other',
    r.title ?? 'Inspection',
    r.result,
    r.inspectedOn ?? new Date().toISOString().slice(0, 10),
    r.inspectorUser === undefined ? (r.inspectorName ? null : userA) : r.inspectorUser,
    r.inspectorName ?? null,
    r.defect ?? (r.result === 'failed' ? 'Cracked' : null),
    r.checklist ?? null,
    r.corrects ?? null,
  ];
}

/** Records as the app, as the depot's kit manager would. */
async function recordA(r: RecordInput): Promise<{ id: string; item_status_before: string }> {
  return asApp([siteA], userA, async (c) => {
    const { rows } = await c.query<{ id: string; item_status_before: string }>(
      recordSql,
      recordParams(r),
    );
    return rows[0]!;
  });
}

async function status(id: string): Promise<string> {
  const { rows } = await admin.query<{ status: string }>(
    'SELECT status FROM register.items WHERE id = $1',
    [id],
  );
  return rows[0]!.status;
}

async function openQuarantine(id: string): Promise<{ defect_notes: string } | undefined> {
  const { rows } = await admin.query<{ defect_notes: string }>(
    'SELECT defect_notes FROM inspections.quarantines WHERE item_id = $1 AND cleared_at IS NULL',
    [id],
  );
  return rows[0];
}

async function moveA(m: {
  item: string;
  type: string;
  toUser?: string;
  toLocation?: string;
}): Promise<string> {
  return asApp([siteA], userA, async (c) => {
    const { rows } = await c.query<{ id: string }>(
      `INSERT INTO movements.movements (site_id, item_id, movement_type, to_user_id, to_location_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [siteA, m.item, m.type, m.toUser ?? null, m.toLocation ?? null],
    );
    return rows[0]!.id;
  });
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
  siteA = await site(`IA${t}`);
  siteB = await site(`IB${t}`);
  const user = async (email: string) =>
    (
      await admin.query<{ id: string }>(
        `INSERT INTO core.users (email, display_name) VALUES ($1, 'Inspection tester') RETURNING id`,
        [email],
      )
    ).rows[0]!.id;
  userA = await user(`ia${t}@example.test`);
  // A kind with no rules, so a plain item has no schedules; and one with a 6-month rule.
  kind = (
    await admin.query<{ id: string }>(
      `INSERT INTO register.kinds (name) VALUES ($1) RETURNING id`,
      [`Inspection kind ${t}`],
    )
  ).rows[0]!.id;
  kindWithRules = (
    await admin.query<{ id: string }>(
      `INSERT INTO register.kinds (name) VALUES ($1) RETURNING id`,
      [`Lifting kind ${t}`],
    )
  ).rows[0]!.id;
  await admin.query(
    `INSERT INTO register.kind_rules (kind_id, rule_type, title, interval_value, interval_unit, required, sort_order)
     VALUES ($1, 'pre_use', 'Pre-use check', 1, 'days', true, 1),
            ($1, 'loler', 'Thorough examination', 6, 'months', true, 2)`,
    [kindWithRules],
  );
  const loc = async (site: string, kindOf: string, code: string) =>
    (
      await admin.query<{ id: string }>(
        `INSERT INTO core.locations (site_id, kind, code, name) VALUES ($1, $2, $3, $3) RETURNING id`,
        [site, kindOf, code],
      )
    ).rows[0]!.id;
  storeA = await loc(siteA, 'store', `IS${t}`);
  vanA = await loc(siteA, 'van', `IV${t}`);
});

afterAll(async () => {
  await app.end();
  await admin.end();
});

describe('quarantine (A11, A12)', () => {
  it('a failed record quarantines an item in a store, and the check-out is refused as the app, by a direct insert too', async () => {
    const id = await item();
    const r = await recordA({ item: id, result: 'failed', defect: 'Cracked rung' });
    expect(r.item_status_before).toBe('available');
    expect(await status(id)).toBe('quarantined');
    expect(await openQuarantine(id)).toEqual({ defect_notes: 'Cracked rung' });
    await expect(moveA({ item: id, type: 'check_out', toUser: userA })).rejects.toMatchObject({
      constraint: 'movements_check_out_available',
      message: expect.stringContaining("quarantined and can't be checked out"),
    });
  });

  it('only a passed record that is not a pre-use check clears it; nothing else does', async () => {
    const id = await item();
    await recordA({ item: id, result: 'failed' });
    // A passed pre-use check doesn't clear an examination's quarantine.
    await recordA({
      item: id,
      result: 'passed',
      ruleType: 'pre_use',
      title: 'Pre-use check',
      checklist: JSON.stringify([{ line: 'Rungs', ok: true }]),
    });
    expect(await status(id)).toBe('quarantined');
    // Neither the app nor the owner can set the status by hand.
    await expect(
      asApp([siteA], userA, (c) =>
        c.query(`UPDATE register.items SET status = 'available' WHERE id = $1`, [id]),
      ),
    ).rejects.toMatchObject({ constraint: 'items_quarantine_by_record' });
    await expect(
      admin.query(`UPDATE register.items SET status = 'available' WHERE id = $1`, [id]),
    ).rejects.toMatchObject({ constraint: 'items_quarantine_by_record' });
    await expect(
      admin.query(`UPDATE inspections.quarantines SET cleared_at = now() WHERE item_id = $1`, [id]),
    ).rejects.toMatchObject({ constraint: 'quarantines_by_record' });
    // A passed inspection, by a named person, does.
    const cleared = await recordA({ item: id, result: 'passed', inspectorName: 'J Smith' });
    expect(await status(id)).toBe('available');
    expect(await openQuarantine(id)).toBeUndefined();
    const { rows } = await admin.query(
      'SELECT cleared_by_record_id FROM inspections.quarantines WHERE item_id = $1',
      [id],
    );
    expect(rows[0]).toEqual({ cleared_by_record_id: cleared.id });
    await moveA({ item: id, type: 'check_out', toUser: userA });
    expect(await status(id)).toBe('out');
  });

  it('kit that is out when the defect is recorded is quarantined the moment it comes back', async () => {
    const id = await item();
    await moveA({ item: id, type: 'check_out', toUser: userA });
    const r = await recordA({ item: id, result: 'failed', defect: 'Guard missing' });
    expect(r.item_status_before).toBe('out');
    expect(await status(id)).toBe('out');
    expect(await openQuarantine(id)).toEqual({ defect_notes: 'Guard missing' });
    await moveA({ item: id, type: 'check_in', toLocation: storeA });
    expect(await status(id)).toBe('quarantined');
    await expect(moveA({ item: id, type: 'check_out', toUser: userA })).rejects.toMatchObject({
      constraint: 'movements_check_out_available',
    });
  });

  it('a second defect while quarantined adds a record but not a second quarantine', async () => {
    const id = await item();
    await recordA({ item: id, result: 'failed', defect: 'First' });
    await recordA({ item: id, result: 'failed', defect: 'Second' });
    const { rows } = await admin.query(
      'SELECT count(*)::int AS n FROM inspections.quarantines WHERE item_id = $1',
      [id],
    );
    expect(rows[0]).toEqual({ n: 1 });
    expect(await openQuarantine(id)).toEqual({ defect_notes: 'First' });
  });

  it('a quarantined item can still be retired, and a retired item takes no record', async () => {
    const id = await item();
    await recordA({ item: id, result: 'failed' });
    await admin.query(
      `UPDATE register.items SET status = 'retired', retired_at = now(), retired_reason = 'Scrapped' WHERE id = $1`,
      [id],
    );
    await expect(recordA({ item: id, result: 'passed' })).rejects.toMatchObject({
      constraint: 'records_item_retired',
    });
  });

  it('a direct insert into quarantines is refused', async () => {
    const id = await item();
    await expect(
      admin.query(
        `INSERT INTO inspections.quarantines (site_id, item_id, opened_by_record_id, defect_notes) VALUES ($1, $2, public.uuid_v7(), 'x')`,
        [siteA, id],
      ),
    ).rejects.toMatchObject({ constraint: 'quarantines_by_record' });
  });
});

describe('the record is evidence by a person', () => {
  it('needs a signed-in person behind it and a named inspector', async () => {
    const id = await item();
    await expect(
      asApp([siteA], null, (c) => c.query(recordSql, recordParams({ item: id, result: 'passed' }))),
    ).rejects.toMatchObject({ constraint: 'records_by_a_person' });
    await expect(
      recordA({ item: id, result: 'passed', inspectorUser: null }),
    ).rejects.toMatchObject({ constraint: 'records_named_inspector' });
    await expect(
      recordA({ item: id, result: 'passed', inspectorName: 'J Smith', inspectorUser: userA }),
    ).rejects.toMatchObject({ constraint: 'records_one_inspector' });
  });

  it('a failed result says what the defect is; a date in the future is refused', async () => {
    const id = await item();
    await expect(recordA({ item: id, result: 'failed', defect: ' ' })).rejects.toMatchObject({
      constraint: 'records_failed_says_why',
    });
    await expect(
      recordA({ item: id, result: 'passed', inspectedOn: '2999-01-01' }),
    ).rejects.toMatchObject({ constraint: 'records_not_future' });
  });

  it('is never updated or deleted, by the app or the owner; a correction is a new row', async () => {
    const id = await item();
    const r = await recordA({ item: id, result: 'passed' });
    await expect(
      asApp([siteA], userA, (c) =>
        c.query(`UPDATE inspections.records SET notes = 'x' WHERE id = $1`, [r.id]),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      admin.query(`UPDATE inspections.records SET notes = 'x' WHERE id = $1`, [r.id]),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      admin.query(`DELETE FROM inspections.records WHERE id = $1`, [r.id]),
    ).rejects.toMatchObject({ code: '42501' });
    const c = await recordA({ item: id, result: 'passed', corrects: r.id });
    expect(c.id).not.toBe(r.id);
    const other = await item();
    await expect(recordA({ item: other, result: 'passed', corrects: r.id })).rejects.toMatchObject({
      constraint: 'records_corrects_item',
    });
  });

  it('is scoped to the depot: another depot’s item is not found, and a record there is refused', async () => {
    const id = await item(siteB);
    await expect(recordA({ item: id, result: 'passed', site: siteB })).rejects.toMatchObject({
      code: '42501',
    });
    await expect(recordA({ item: id, result: 'passed' })).rejects.toMatchObject({
      code: 'P0002',
    });
  });

  it('a pre-use check carries its checklist and no schedule', async () => {
    const id = await item();
    await expect(
      recordA({ item: id, result: 'passed', ruleType: 'pre_use', title: 'Pre-use check' }),
    ).rejects.toMatchObject({ constraint: 'records_pre_use_has_checklist' });
  });
});

describe('schedules (A13)', () => {
  it('come from the kind’s rules when an item is registered, counted from the purchase date, and move forward on a passed record', async () => {
    const id = await item(siteA, { kind_id: kindWithRules, purchase_date: '2026-01-15' });
    const schedules = async () =>
      (
        await admin.query<{
          id: string;
          rule_type: string;
          due_on: string;
          basis: string;
          active: boolean;
        }>(
          `SELECT id, rule_type, to_char(due_on, 'YYYY-MM-DD') AS due_on, basis, active
             FROM inspections.schedules WHERE item_id = $1 ORDER BY rule_type`,
          [id],
        )
      ).rows;
    const first = await schedules();
    // The pre-use rule makes no schedule: it is a check at check-out.
    expect(first.map((s) => [s.rule_type, s.due_on, s.basis, s.active])).toEqual([
      ['loler', '2026-07-15', 'purchase', true],
    ]);
    const loler = first[0]!;
    await recordA({
      item: id,
      result: 'passed',
      ruleType: 'loler',
      title: 'Thorough examination',
      scheduleId: loler.id,
      inspectedOn: '2026-11-03',
      inspectorName: 'K Ahmed',
    });
    expect((await schedules())[0]).toMatchObject({ due_on: '2027-05-03', basis: 'record' });
    // An older record, entered later, doesn't move it back.
    await recordA({
      item: id,
      result: 'passed',
      ruleType: 'loler',
      title: 'Thorough examination',
      scheduleId: loler.id,
      inspectedOn: '2026-05-01',
      inspectorName: 'K Ahmed',
    });
    expect((await schedules())[0]).toMatchObject({ due_on: '2027-05-03' });
    // A failed record doesn't move it either.
    await recordA({ item: id, result: 'failed', ruleType: 'loler', scheduleId: loler.id });
    expect((await schedules())[0]).toMatchObject({ due_on: '2027-05-03' });
  });

  it('follow the kind’s rules when they change, and go inactive when the rule or the item goes', async () => {
    const kindId = (
      await admin.query<{ id: string }>(
        `INSERT INTO register.kinds (name) VALUES ($1) RETURNING id`,
        [`Rule kind ${t}`],
      )
    ).rows[0]!.id;
    const id = await item(siteA, { kind_id: kindId });
    const count = async (active = true) =>
      (
        await admin.query<{ n: number }>(
          'SELECT count(*)::int AS n FROM inspections.schedules WHERE item_id = $1 AND active = $2',
          [id, active],
        )
      ).rows[0]!.n;
    expect(await count()).toBe(0);
    const rule = (
      await admin.query<{ id: string }>(
        `INSERT INTO register.kind_rules (kind_id, rule_type, title, interval_value, interval_unit) VALUES ($1, 'pat', 'PAT test', 12, 'months') RETURNING id`,
        [kindId],
      )
    ).rows[0]!.id;
    expect(await count()).toBe(1);
    await admin.query(`UPDATE register.kind_rules SET interval_value = 6 WHERE id = $1`, [rule]);
    const { rows } = await admin.query<{ interval_value: number }>(
      'SELECT interval_value FROM inspections.schedules WHERE item_id = $1',
      [id],
    );
    expect(rows[0]).toEqual({ interval_value: 6 });
    await admin.query('DELETE FROM register.kind_rules WHERE id = $1', [rule]);
    expect(await count()).toBe(0);
    expect(await count(false)).toBe(1);
  });

  it('a schedule belongs to the item the record is for', async () => {
    const a = await item(siteA, { kind_id: kindWithRules });
    const b = await item(siteA, { kind_id: kindWithRules });
    const { rows } = await admin.query<{ id: string }>(
      'SELECT id FROM inspections.schedules WHERE item_id = $1',
      [a],
    );
    await expect(
      recordA({ item: b, result: 'passed', ruleType: 'loler', scheduleId: rows[0]!.id }),
    ).rejects.toMatchObject({ constraint: 'records_schedule_item' });
  });
});

describe('certificates', () => {
  const cert = (itemId: string, expiresOn: string | null) =>
    admin.query<{ id: string }>(
      `INSERT INTO inspections.certificates (site_id, item_id, title, issued_on, expires_on, content_type, byte_size, sha256, storage_key)
       VALUES ($1, $2::uuid, 'Thorough examination report', '2025-01-01', $3, 'application/pdf', 100, repeat('b', 64), 'certificates/' || $2::text || '/' || public.uuid_v7() || '.pdf') RETURNING id`,
      [siteA, itemId, expiresOn],
    );

  it('an expired certificate blocks a check-out only when the setting is on, and says which', async () => {
    const id = await item();
    const { rows } = await cert(id, '2025-12-31');
    await moveA({ item: id, type: 'check_out', toUser: userA });
    await moveA({ item: id, type: 'check_in', toLocation: storeA });
    await admin.query(
      `UPDATE core.settings SET value = 'true' WHERE key = 'inspections.block_expired_certificate'`,
    );
    try {
      await expect(moveA({ item: id, type: 'check_out', toUser: userA })).rejects.toMatchObject({
        constraint: 'movements_certificate_expired',
        message: expect.stringContaining('Thorough examination report expired on 31 Dec 2025'),
      });
      // A newer certificate replaces it, and the item goes out again.
      const { rows: newer } = await cert(id, '2099-12-31');
      await admin.query('UPDATE inspections.certificates SET replaced_by_id = $2 WHERE id = $1', [
        rows[0]!.id,
        newer[0]!.id,
      ]);
      await moveA({ item: id, type: 'check_out', toLocation: vanA });
      expect(await status(id)).toBe('out');
    } finally {
      await admin.query(
        `UPDATE core.settings SET value = 'false' WHERE key = 'inspections.block_expired_certificate'`,
      );
    }
  });

  it('is evidence: only marking it replaced is allowed, once; never deleted by the app', async () => {
    const id = await item();
    const { rows } = await cert(id, null);
    await expect(
      admin.query(`UPDATE inspections.certificates SET title = 'x' WHERE id = $1`, [rows[0]!.id]),
    ).rejects.toMatchObject({ constraint: 'certificates_append_only' });
    await expect(
      asApp([siteA], userA, (c) =>
        c.query('DELETE FROM inspections.certificates WHERE id = $1', [rows[0]!.id]),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(cert(id, '2024-01-01')).rejects.toMatchObject({
      constraint: 'certificates_expiry_after_issue',
    });
  });
});

describe('partitions and reminders', () => {
  it('rolls monthly partitions of records three months ahead, each with the site policies', async () => {
    const { rows } = await admin.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_inherits WHERE inhparent = 'inspections.records'::regclass`,
    );
    expect(rows[0]!.n).toBeGreaterThanOrEqual(10);
    const again = await admin.query<{ created: number }>(
      'SELECT inspections.ensure_partitions(6, 3) AS created',
    );
    expect(again.rows[0]).toEqual({ created: 0 });
  });

  it('a reminder is recorded once per person, due date and days before', async () => {
    const id = await item(siteA, { kind_id: kindWithRules });
    const { rows } = await admin.query<{ id: string }>(
      'SELECT id FROM inspections.schedules WHERE item_id = $1',
      [id],
    );
    const send = () =>
      asApp([siteA], userA, (c) =>
        c.query(
          `INSERT INTO inspections.reminders (site_id, subject, subject_id, due_on, days_before, channel, to_user_id)
           VALUES ($1, 'inspection', $2, current_date + 30, 30, 'email', $3)`,
          [siteA, rows[0]!.id, userA],
        ),
      );
    await send();
    await expect(send()).rejects.toMatchObject({ code: '23505' });
  });
});
