import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ActorContext } from '../src/context';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../src/errors';
import { createItem, getItem } from '../src/services/items';
import { listKinds } from '../src/services/kinds';
import { checkIn, checkOut, addDays, today } from '../src/services/movements';
import {
  addCertificate,
  dueCsv,
  getCertificate,
  inspectionFigures,
  itemSafety,
  listDue,
  listQuarantined,
  preUseChecklist,
  recordInspection,
  recordPreUseCheck,
} from '../src/services/inspections';
import { fixtures, type Fixtures } from './fixtures';

// S4 through the services, as a person would use them: who may record what (K53), the
// database's reasons back in words, what the item page and the due list show, pre-use
// checks at check-out, certificates kept as evidence. The rules themselves (quarantine,
// clearing, due dates, append-only) are proved in packages/db/test/inspections.test.ts.

let f: Fixtures;
let siteA: string;
let siteB: string;
let manager: ActorContext;
let operative: ActorContext;
let viewer: ActorContext;
let atB: ActorContext;
let storeA: string;
let powerTool: string;
let liftingGear: string;
let n = 0;
const TODAY = today(new Date(), 'Europe/London');

async function newItem(kindId = powerTool, extra: Record<string, unknown> = {}) {
  return createItem(f.db, manager, {
    siteId: siteA,
    kindId,
    assetNumber: `IN${++n}${f.tag}`,
    locationId: storeA,
    ...extra,
  });
}

const me = { kind: 'me' as const };
const external = { kind: 'external' as const, name: 'K Ahmed', company: 'Lifting Ltd' };

// A one-page PDF, enough to be recognised as one.
const PDF = new TextEncoder().encode(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
);

beforeAll(async () => {
  f = fixtures();
  siteA = await f.site(`IA${f.tag}`, 'Inspections depot A');
  siteB = await f.site(`IB${f.tag}`, 'Inspections depot B');
  storeA = (
    await f.admin.query<{ id: string }>(
      `INSERT INTO core.locations (site_id, kind, code, name) VALUES ($1, 'store', 'STORE', 'Store') RETURNING id`,
      [siteA],
    )
  ).rows[0]!.id;
  const mgr = await f.user({ roles: ['kit_manager'], siteIds: [siteA] });
  const op = await f.user({ roles: ['operative'], siteIds: [siteA] });
  const view = await f.user({ roles: ['viewer'], siteIds: [siteA] });
  const b = await f.user({ roles: ['kit_manager'], siteIds: [siteB] });
  manager = await f.actor(mgr.id);
  operative = await f.actor(op.id);
  viewer = await f.actor(view.id);
  atB = await f.actor(b.id);
  const kinds = await listKinds(f.db, manager);
  powerTool = kinds.find((k) => k.name === 'Power tool')!.id;
  liftingGear = kinds.find((k) => k.name === 'Lifting gear')!.id;
});
afterAll(() => f.close());

describe('recording a result (IN-2, A11, A12)', () => {
  it('a failed result quarantines the item and says so; check-out is then refused', async () => {
    const item = await newItem();
    const r = await recordInspection(f.db, manager, {
      itemId: item.id,
      ruleType: 'puwer',
      result: 'failed',
      inspectedOn: TODAY,
      inspector: me,
      defectNotes: 'Guard missing',
    });
    expect(r).toMatchObject({ result: 'failed', status: 'quarantined', replayed: false });
    expect(r.message).toContain('quarantined');
    await expect(
      checkOut(f.db, operative, { itemId: item.id, destination: { kind: 'me' } }),
    ).rejects.toThrow(/quarantine/i);
    const safety = await itemSafety(f.db, operative, item.id);
    expect(safety.quarantine).toMatchObject({ defectNotes: 'Guard missing' });
    expect(safety.quarantine?.reportedBy).toMatch(/^User /);
  });

  it('a passed result by a named competent person clears it and moves the due date on', async () => {
    const item = await newItem(liftingGear, { purchaseDate: '2025-01-15' });
    await recordInspection(f.db, manager, {
      itemId: item.id,
      ruleType: 'loler',
      result: 'failed',
      inspectedOn: TODAY,
      inspector: external,
      defectNotes: 'Latch bent',
    });
    const before = await itemSafety(f.db, manager, item.id);
    const loler = before.schedules.find((s) => s.ruleType === 'loler')!;
    expect(loler.dueOn).toBe('2025-07-15');
    expect(loler.state).toBe('overdue');
    const r = await recordInspection(f.db, manager, {
      itemId: item.id,
      scheduleId: loler.id,
      ruleType: 'loler',
      result: 'passed',
      inspectedOn: TODAY,
      inspector: external,
    });
    expect(r.status).toBe('available');
    expect(r.message).toContain('back in use');
    const after = await itemSafety(f.db, manager, item.id);
    expect(after.quarantine).toBeNull();
    const moved = after.schedules.find((s) => s.ruleType === 'loler')!;
    expect(moved.dueOn > TODAY).toBe(true);
    expect(moved.state).toBe('in_date');
    expect(moved.lastInspectedOn).toBe(TODAY);
    expect(after.records[0]).toMatchObject({ result: 'passed', inspector: 'K Ahmed, Lifting Ltd' });
  });

  it('needs a Kit Manager: an Operative or Viewer may not record a scheduled result', async () => {
    const item = await newItem();
    const input = {
      itemId: item.id,
      ruleType: 'puwer' as const,
      result: 'passed' as const,
      inspectedOn: TODAY,
      inspector: me,
    };
    await expect(recordInspection(f.db, operative, input)).rejects.toThrow(ForbiddenError);
    await expect(recordInspection(f.db, viewer, input)).rejects.toThrow(ForbiddenError);
  });

  it('turns the database’s refusals into words: future date, no defect, another depot, retired', async () => {
    const item = await newItem();
    const base = { itemId: item.id, ruleType: 'puwer' as const, inspector: me };
    await expect(
      recordInspection(f.db, manager, {
        ...base,
        result: 'passed',
        inspectedOn: addDays(TODAY, 2),
      }),
    ).rejects.toThrow(ValidationError);
    await expect(
      recordInspection(f.db, manager, { ...base, result: 'failed', inspectedOn: TODAY }),
    ).rejects.toThrow(/defect/);
    await expect(
      recordInspection(f.db, atB, { ...base, result: 'passed', inspectedOn: TODAY }),
    ).rejects.toThrow(NotFoundError);
    await f.admin.query(
      `UPDATE register.items SET status = 'retired', retired_at = now(), retired_reason = 'Scrapped' WHERE id = $1`,
      [item.id],
    );
    await expect(
      recordInspection(f.db, manager, { ...base, result: 'passed', inspectedOn: TODAY }),
    ).rejects.toThrow(ConflictError);
  });

  it('applies a replayed record once (same client id)', async () => {
    const item = await newItem();
    const clientId = randomUUID();
    const input = {
      clientId,
      itemId: item.id,
      ruleType: 'puwer' as const,
      result: 'passed' as const,
      inspectedOn: TODAY,
      inspector: me,
    };
    const first = await recordInspection(f.db, manager, input);
    const again = await recordInspection(f.db, manager, input);
    expect(again).toMatchObject({ recordId: first.recordId, replayed: true });
    expect((await itemSafety(f.db, manager, item.id)).records).toHaveLength(1);
  });
});

describe('pre-use checks at check-out (IN-5)', () => {
  it('the kind says what to check; a clean check passes and the item goes out', async () => {
    const item = await newItem();
    const list = await preUseChecklist(f.db, operative, item.id);
    expect(list.lines).toContain('Cable and plug undamaged');
    expect(list.required).toBe(true);
    const r = await recordPreUseCheck(f.db, operative, {
      itemId: item.id,
      answers: list.lines.map((line) => ({ line, ok: true })),
    });
    expect(r).toMatchObject({ result: 'passed', status: 'available' });
    const out = await checkOut(f.db, operative, { itemId: item.id, destination: { kind: 'me' } });
    expect(out.status).toBe('out');
    const safety = await itemSafety(f.db, operative, item.id);
    expect(safety.records[0]).toMatchObject({ ruleType: 'pre_use', result: 'passed' });
    expect(safety.records[0]?.checklist).toHaveLength(list.lines.length);
  });

  it('one "no" is a failed check: the item is quarantined with the defect written down', async () => {
    const item = await newItem();
    const list = await preUseChecklist(f.db, operative, item.id);
    const r = await recordPreUseCheck(f.db, operative, {
      itemId: item.id,
      answers: list.lines.map((line, i) => ({ line, ok: i !== 0 })),
    });
    expect(r).toMatchObject({ result: 'failed', status: 'quarantined' });
    expect(r.message).toContain('cable and plug undamaged');
    await expect(
      checkOut(f.db, operative, { itemId: item.id, destination: { kind: 'me' } }),
    ).rejects.toThrow(ConflictError);
    const q = await listQuarantined(f.db, manager, { siteIds: [siteA] });
    expect(q.find((row) => row.itemId === item.id)).toMatchObject({
      defectNotes: 'Failed: cable and plug undamaged.',
    });
  });

  it('a pre-use pass never clears a quarantine: only a recorded inspection does', async () => {
    const item = await newItem();
    await recordInspection(f.db, manager, {
      itemId: item.id,
      ruleType: 'puwer',
      result: 'failed',
      inspectedOn: TODAY,
      inspector: me,
      defectNotes: 'Cracked casing',
    });
    const list = await preUseChecklist(f.db, operative, item.id);
    const r = await recordPreUseCheck(f.db, operative, {
      itemId: item.id,
      answers: list.lines.map((line) => ({ line, ok: true })),
    });
    expect(r.status).toBe('quarantined');
  });

  it('a Viewer may not record a pre-use check', async () => {
    const item = await newItem();
    await expect(
      recordPreUseCheck(f.db, viewer, {
        itemId: item.id,
        answers: [{ line: 'Cable and plug undamaged', ok: true }],
      }),
    ).rejects.toThrow(ForbiddenError);
  });
});

describe('what is due (IN-4, A13)', () => {
  it('lists overdue, this month and the next 30 days, in the depot’s calendar, with figures to match', async () => {
    const overdue = await newItem(liftingGear, { purchaseDate: '2024-01-10' });
    const soon = await newItem(liftingGear, { purchaseDate: addDays(TODAY, 10 - 182) });
    const later = await newItem(liftingGear, { purchaseDate: addDays(TODAY, 300) });
    const all = await listDue(f.db, manager, { siteIds: [siteA], window: 'all', pageSize: 200 });
    const ids = (rows: { itemId: string }[]) => rows.map((r) => r.itemId);
    expect(ids(all.rows)).toEqual(expect.arrayContaining([overdue.id, soon.id, later.id]));
    const od = await listDue(f.db, manager, { siteIds: [siteA], window: 'overdue', pageSize: 200 });
    expect(ids(od.rows)).toContain(overdue.id);
    expect(ids(od.rows)).not.toContain(soon.id);
    expect(od.rows.every((r) => r.state === 'overdue' && r.daysLeft < 0)).toBe(true);
    const sn = await listDue(f.db, manager, { siteIds: [siteA], window: 'soon', pageSize: 200 });
    expect(ids(sn.rows)).toContain(soon.id);
    expect(ids(sn.rows)).not.toContain(later.id);
    expect(sn.rows.find((r) => r.itemId === soon.id)?.state).toBe('due_soon');
    const figures = await inspectionFigures(f.db, manager, [siteA]);
    expect(figures?.overdue).toBe(od.total);
    expect(figures?.dueSoon).toBe(sn.total);
    expect(figures?.overdueNamed.length).toBeLessThanOrEqual(5);
    expect(await inspectionFigures(f.db, atB, [siteA])).toMatchObject({ overdue: 0 });
  });

  it('filters by asset number and rule type, and the CSV carries every match', async () => {
    const item = await newItem(liftingGear, { purchaseDate: '2024-02-02' });
    const list = await listDue(f.db, manager, {
      window: 'all',
      q: item.asset_number,
      ruleType: 'loler',
    });
    expect(list.rows.map((r) => r.itemId)).toEqual([item.id]);
    const csv = await dueCsv(f.db, manager, { window: 'all', q: item.asset_number });
    expect(csv).toContain('Asset number,Kind,Depot,Inspection,Due on');
    expect(csv).toContain(`${item.asset_number},Lifting gear`);
  });

  it('a Viewer may read the list; another depot sees nothing of ours', async () => {
    const item = await newItem(liftingGear, { purchaseDate: '2024-03-03' });
    const list = await listDue(f.db, viewer, { window: 'all', q: item.asset_number });
    expect(list.total).toBe(1);
    const other = await listDue(f.db, atB, { window: 'all', q: item.asset_number });
    expect(other.total).toBe(0);
  });
});

describe('certificates (IN-6)', () => {
  it('keeps a PDF against the item, hashed, and hands it back to a person with access', async () => {
    const item = await newItem(liftingGear);
    const cert = await addCertificate(
      f.db,
      manager,
      {
        itemId: item.id,
        title: 'Thorough examination report',
        issuer: 'Lifting Ltd',
        reference: 'TE-1001',
        issuedOn: '2026-06-01',
        expiresOn: '2026-12-01',
      },
      PDF,
    );
    const safety = await itemSafety(f.db, operative, item.id);
    expect(safety.certificates[0]).toMatchObject({
      id: cert.id,
      current: true,
      contentType: 'application/pdf',
      byteSize: PDF.length,
    });
    const got = await getCertificate(f.db, viewer, cert.id);
    expect(Buffer.from(got.bytes).equals(Buffer.from(PDF))).toBe(true);
    expect(got.fileName).toMatch(/\.pdf$/);
    await expect(getCertificate(f.db, atB, cert.id)).rejects.toThrow(NotFoundError);
  });

  it('refuses an empty file, a file that is not a PDF or photo, and a Viewer', async () => {
    const item = await newItem(liftingGear);
    const input = { itemId: item.id, title: 'Report', issuedOn: '2026-06-01', expiresOn: null };
    await expect(addCertificate(f.db, manager, input, new Uint8Array())).rejects.toThrow(
      ValidationError,
    );
    await expect(
      addCertificate(f.db, manager, input, new TextEncoder().encode('<html>no</html>')),
    ).rejects.toThrow(/PDF or a JPEG/);
    await expect(addCertificate(f.db, viewer, input, PDF)).rejects.toThrow(ForbiddenError);
    await expect(
      addCertificate(f.db, manager, { ...input, expiresOn: '2026-01-01' }, PDF),
    ).rejects.toThrow(/expiry date/);
  });

  it('with the setting on, an expired current certificate stops a check-out until a newer one replaces it', async () => {
    await f.admin.query(
      `UPDATE core.settings SET value = 'true'::jsonb WHERE key = 'inspections.block_expired_certificate'`,
    );
    try {
      const item = await newItem(liftingGear);
      const old = await addCertificate(
        f.db,
        manager,
        {
          itemId: item.id,
          title: 'Thorough examination report',
          issuedOn: '2025-01-01',
          expiresOn: '2025-07-01',
        },
        PDF,
      );
      expect((await itemSafety(f.db, manager, item.id)).certificateExpired).toBe(true);
      await expect(
        checkOut(f.db, operative, { itemId: item.id, destination: { kind: 'me' } }),
      ).rejects.toThrow(/expired on 01 Jul 2025/);
      await addCertificate(
        f.db,
        manager,
        {
          itemId: item.id,
          title: 'Thorough examination report',
          issuedOn: TODAY,
          expiresOn: addDays(TODAY, 180),
          replacesId: old.id,
        },
        PDF,
      );
      const safety = await itemSafety(f.db, manager, item.id);
      expect(safety.certificateExpired).toBe(false);
      expect(safety.certificates.find((c) => c.id === old.id)?.current).toBe(false);
      const out = await checkOut(f.db, operative, { itemId: item.id, destination: { kind: 'me' } });
      expect(out.status).toBe('out');
      await checkIn(f.db, operative, { itemId: item.id });
    } finally {
      await f.admin.query(
        `UPDATE core.settings SET value = 'false'::jsonb WHERE key = 'inspections.block_expired_certificate'`,
      );
    }
  });
});

describe('the item page (IN-1)', () => {
  it('shows schedules, records newest first, and the kind’s pre-use list', async () => {
    const item = await newItem(powerTool, { purchaseDate: '2026-01-01' });
    const safety = await itemSafety(f.db, operative, item.id);
    expect(safety.status).toBe('available');
    expect(safety.schedules.map((s) => s.ruleType).sort()).toEqual(['pat', 'puwer']);
    expect(safety.schedules.every((s) => s.basis === 'purchase')).toBe(true);
    expect(safety.preUse?.lines.length).toBeGreaterThan(0);
    expect(safety.records).toEqual([]);
    expect((await getItem(f.db, operative, item.id)).item.status).toBe('available');
  });
});
