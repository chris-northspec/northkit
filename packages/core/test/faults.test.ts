import { readdir, readFile, rm } from 'node:fs/promises';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signItemCode } from '../src/barcodes/item-codes';
import type { ActorContext } from '../src/context';
import { ConflictError, ForbiddenError, ValidationError } from '../src/errors';
import {
  FaultReportRefused,
  PUBLIC_FAULT_LIMITS,
  decideFault,
  faultPhoto,
  faultTarget,
  getFault,
  listFaults,
  openFaults,
  problemsForKind,
  reportFault,
  submitPublicFault,
} from '../src/services/faults';
import { getItem, createItem } from '../src/services/items';
import { recordInspection } from '../src/services/inspections';
import { listKinds } from '../src/services/kinds';
import { itemLabelCode } from '../src/services/labels';
import { outboxDir, resetMailTransport } from '../src/services/mail';
import { checkOut, today } from '../src/services/movements';
import { fixtures, type Fixtures } from './fixtures';
import { jpegWithExif, pngWithText } from './samples';

// S5-4 (A41 to A44): the no-login fault report. A scanned label shows only the kind and
// asset number; a forged or replaced code is "Label not recognised"; the report lands on
// the item without changing its status; the limits hold per label and per address, and
// every attempt is on the audit log; the Kit Manager decides, and the decision is audited.

let f: Fixtures;
let siteA: string;
let siteB: string;
let storeA: string;
let manager: ActorContext;
let managerEmail: string;
let operative: ActorContext;
let viewer: ActorContext;
let atB: ActorContext;
let kindId: string;
let n = 0;
let dir: string;
const TODAY = today(new Date(), 'Europe/London');
const JPEG = jpegWithExif();
const PNG = pngWithText();

async function newItem() {
  return createItem(f.db, manager, {
    siteId: siteA,
    kindId,
    assetNumber: `FR${++n}${f.tag}`,
    locationId: storeA,
  });
}
async function code(itemId: string) {
  return itemLabelCode(f.db, manager, itemId);
}
async function auditActions(itemId: string): Promise<string[]> {
  const { rows } = await f.admin.query<{ action: string }>(
    `SELECT action FROM audit.audit_events WHERE entity_id = $1 AND action LIKE 'public.fault.%' ORDER BY created_at`,
    [itemId],
  );
  return rows.map((r) => r.action);
}
async function mailsTo(email: string): Promise<string[]> {
  const names = (await readdir(outboxDir()).catch(() => [])).filter((x) => x.endsWith('.eml'));
  const out: string[] = [];
  for (const name of names) {
    const text = await readFile(path.join(outboxDir(), name), 'utf8');
    if (text.includes(`To: ${email}`)) out.push(text);
  }
  return out;
}

beforeAll(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'nk-faults-'));
  process.env.NORTHKIT_FILES_DIR = dir;
  delete process.env.NORTHKIT_SMTP_URL;
  resetMailTransport();
  f = fixtures();
  siteA = await f.site(`FA${f.tag}`, 'Faults depot A');
  siteB = await f.site(`FB${f.tag}`, 'Faults depot B');
  const loc = async (site: string, c: string) =>
    (
      await f.admin.query<{ id: string }>(
        `INSERT INTO core.locations (site_id, kind, code, name) VALUES ($1, 'store', $2, $2) RETURNING id`,
        [site, c],
      )
    ).rows[0]!.id;
  storeA = await loc(siteA, 'STORE');
  await loc(siteB, 'STORE');
  const mgr = await f.user({ roles: ['kit_manager'], siteIds: [siteA] });
  const op = await f.user({ roles: ['operative'], siteIds: [siteA] });
  const view = await f.user({ roles: ['viewer'], siteIds: [siteA] });
  const b = await f.user({ roles: ['kit_manager'], siteIds: [siteB] });
  managerEmail = mgr.email;
  manager = await f.actor(mgr.id);
  operative = await f.actor(op.id);
  viewer = await f.actor(view.id);
  atB = await f.actor(b.id);
  kindId = (await listKinds(f.db, manager)).find((k) => k.name === 'Power tool')!.id;
});
afterAll(async () => {
  await f.close();
  delete process.env.NORTHKIT_FILES_DIR;
  await rm(dir, { recursive: true, force: true });
});

describe('the public page behind a label (A41)', () => {
  it('shows only the kind and asset number for a live label', async () => {
    const item = await newItem();
    const target = await faultTarget(f.db, await code(item.id));
    expect(target).toMatchObject({
      itemId: item.id,
      assetNumber: item.asset_number,
      kindName: 'Power tool',
      publicReportingEnabled: true,
      retired: false,
    });
    expect(Object.keys(target!).sort()).toEqual(
      [
        'assetNumber',
        'itemId',
        'kindId',
        'kindName',
        'publicReportingEnabled',
        'retired',
        'siteId',
      ].sort(),
    );
  });

  it('does not recognise a forged code, a replaced label or an unknown item', async () => {
    const item = await newItem();
    const good = await code(item.id);
    expect(await faultTarget(f.db, good.slice(0, -2) + 'zz')).toBeNull();
    expect(await faultTarget(f.db, signItemCode(item.id, 9))).toBeNull();
    expect(
      await faultTarget(f.db, signItemCode('00000000-0000-7000-8000-000000000000', 1)),
    ).toBeNull();
  });

  it('offers a short list of problems by kind, with Other always last', () => {
    expect(problemsForKind('Power tool').at(-1)).toBe('other');
    expect(problemsForKind('Lifting gear')).toContain('unsafe');
    expect(problemsForKind('Power tool').length).toBeGreaterThanOrEqual(3);
  });
});

describe('submitting a report without signing in (A42)', () => {
  it('creates an open report on the item and never changes its status', async () => {
    const item = await newItem();
    const r = await submitPublicFault(
      f.db,
      await code(item.id),
      {
        problem: 'damaged',
        details: 'Casing cracked near the trigger',
        name: 'J Patel',
        phone: '07700 900123',
      },
      null,
      { ipAddress: '203.0.113.10' },
    );
    expect(r.reference).toMatch(/^FR-\d{6}$/);
    expect(r.assetNumber).toBe(item.asset_number);
    const after = await getItem(f.db, manager, item.id);
    expect(after.item.status).toBe('available');
    const detail = await getFault(f.db, manager, r.reportId);
    expect(detail).toMatchObject({
      status: 'open',
      source: 'public',
      problem: 'damaged',
      reporterName: 'J Patel',
      reporterPhone: '07700 900123',
      hasPhoto: false,
    });
    expect(await auditActions(item.id)).toEqual(['public.fault.accepted']);
  });

  it('tells the depot’s Kit Managers by email', async () => {
    const item = await newItem();
    const r = await submitPublicFault(
      f.db,
      await code(item.id),
      { problem: 'not_working', details: '' },
      null,
      { ipAddress: '203.0.113.11', appUrl: 'https://kit.example.test' },
    );
    const mails = await mailsTo(managerEmail);
    const mine = mails.filter((m) => m.includes(r.reference));
    expect(mine.length).toBe(1);
    expect(mine[0]).toContain(item.asset_number);
    expect(mine[0]).toContain(`/faults/${r.reportId}`);
    expect(mine[0]).not.toMatch(/certif/i);
  });

  it('keeps a photo (JPEG or PNG, content checked, metadata removed) and refuses anything else', async () => {
    const item = await newItem();
    const r = await submitPublicFault(
      f.db,
      await code(item.id),
      { problem: 'damaged', details: 'See photo' },
      { bytes: JPEG },
      { ipAddress: '203.0.113.12' },
    );
    const detail = await getFault(f.db, manager, r.reportId);
    expect(detail.hasPhoto).toBe(true);
    const photo = await faultPhoto(f.db, manager, r.reportId);
    expect(photo.contentType).toBe('image/jpeg');
    expect(photo.bytes.length).toBeLessThan(JPEG.length);
    expect(photo.bytes.includes(Buffer.from('Exif'))).toBe(false);

    const png = await submitPublicFault(
      f.db,
      await code(item.id),
      { problem: 'other', details: 'Odd smell when running' },
      { bytes: PNG },
      { ipAddress: '203.0.113.12' },
    );
    expect((await faultPhoto(f.db, manager, png.reportId)).contentType).toBe('image/png');

    await expect(
      submitPublicFault(
        f.db,
        await code(item.id),
        { problem: 'damaged', details: 'x' },
        { bytes: Buffer.from('%PDF-1.4 not a picture') },
        { ipAddress: '203.0.113.12' },
      ),
    ).rejects.toThrow(ValidationError);
    await expect(
      submitPublicFault(
        f.db,
        await code(item.id),
        { problem: 'damaged', details: 'x' },
        { bytes: Buffer.concat([JPEG, Buffer.alloc(5 * 1024 * 1024)]) },
        { ipAddress: '203.0.113.12' },
      ),
    ).rejects.toThrow(/5 MB/);
  });

  it('needs words with Other, and refuses a forged code with the same message as an unknown one', async () => {
    const item = await newItem();
    await expect(
      submitPublicFault(f.db, await code(item.id), { problem: 'other', details: '' }, null, {
        ipAddress: '203.0.113.13',
      }),
    ).rejects.toThrow(ValidationError);
    const forged = signItemCode(item.id, 7);
    const err = await submitPublicFault(f.db, forged, { problem: 'damaged', details: 'x' }, null, {
      ipAddress: '203.0.113.13',
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FaultReportRefused);
    expect((err as FaultReportRefused).reason).toBe('invalid');
    expect((err as FaultReportRefused).message).toContain('isn’t recognised');
  });

  it('is refused when the depot has turned public reporting off, and the attempt is logged', async () => {
    const item = await newItem();
    await f.admin.query('UPDATE core.sites SET public_reporting_enabled = false WHERE id = $1', [
      siteA,
    ]);
    try {
      expect((await faultTarget(f.db, await code(item.id)))!.publicReportingEnabled).toBe(false);
      const err = await submitPublicFault(
        f.db,
        await code(item.id),
        { problem: 'damaged', details: 'x' },
        null,
        {
          ipAddress: '203.0.113.14',
        },
      ).catch((e: unknown) => e);
      expect((err as FaultReportRefused).reason).toBe('disabled');
    } finally {
      await f.admin.query('UPDATE core.sites SET public_reporting_enabled = true WHERE id = $1', [
        siteA,
      ]);
    }
    expect(await auditActions(item.id)).toEqual(['public.fault.refused']);
  });
});

describe('the limits (A43)', () => {
  it(`allows ${PUBLIC_FAULT_LIMITS.perLabelPerHour} reports per label an hour and then refuses, logging each attempt`, async () => {
    const item = await newItem();
    const c = await code(item.id);
    for (let i = 0; i < PUBLIC_FAULT_LIMITS.perLabelPerHour; i += 1)
      await submitPublicFault(f.db, c, { problem: 'damaged', details: `Try ${i}` }, null, {
        ipAddress: `198.51.100.${i + 1}`,
      });
    const err = await submitPublicFault(
      f.db,
      c,
      { problem: 'damaged', details: 'One more' },
      null,
      {
        ipAddress: '198.51.100.99',
      },
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FaultReportRefused);
    expect((err as FaultReportRefused).reason).toBe('rate_limited');
    const actions = await auditActions(item.id);
    expect(actions.filter((a) => a === 'public.fault.accepted').length).toBe(
      PUBLIC_FAULT_LIMITS.perLabelPerHour,
    );
    expect(actions.filter((a) => a === 'public.fault.refused').length).toBe(1);
    // An hour later the same label takes reports again.
    const later = new Date(Date.now() + 61 * 60_000);
    const ok = await submitPublicFault(
      f.db,
      c,
      { problem: 'damaged', details: 'Next hour' },
      null,
      {
        ipAddress: '198.51.100.99',
      },
      later,
    );
    expect(ok.reference).toMatch(/^FR-/);
  });

  it(`allows ${PUBLIC_FAULT_LIMITS.perIpPerHour} reports per address an hour across labels and then refuses`, async () => {
    const ip = `192.0.2.${(n % 200) + 1}`;
    const items = await Promise.all(Array.from({ length: 3 }, () => newItem()));
    const codes = await Promise.all(items.map((i) => code(i.id)));
    for (let i = 0; i < PUBLIC_FAULT_LIMITS.perIpPerHour; i += 1)
      await submitPublicFault(
        f.db,
        codes[i % 3]!,
        { problem: 'not_working', details: `Try ${i}` },
        null,
        {
          ipAddress: ip,
        },
      );
    const err = await submitPublicFault(
      f.db,
      codes[0]!,
      { problem: 'not_working', details: 'More' },
      null,
      {
        ipAddress: ip,
      },
    ).catch((e: unknown) => e);
    expect((err as FaultReportRefused).reason).toBe('rate_limited');
    // Another address is not affected.
    const ok = await submitPublicFault(
      f.db,
      codes[0]!,
      { problem: 'not_working', details: 'Else' },
      null,
      {
        ipAddress: '198.18.0.1',
      },
    );
    expect(ok.reference).toMatch(/^FR-/);
  });
});

describe('what staff see and decide (A44)', () => {
  it('shows open reports first in the list and in Needs action now, within the depot only', async () => {
    const item = await newItem();
    const r = await submitPublicFault(
      f.db,
      await code(item.id),
      { problem: 'unsafe', details: 'Sparks' },
      null,
      {
        ipAddress: '203.0.113.20',
      },
    );
    const list = await listFaults(f.db, manager, {
      siteIds: [siteA],
      status: 'open',
      page: 1,
      pageSize: 50,
    });
    expect(list.rows.some((x) => x.id === r.reportId)).toBe(true);
    const open = await openFaults(f.db, manager, [siteA]);
    expect(open.total).toBeGreaterThan(0);
    expect(open.rows.length).toBeLessThanOrEqual(5);
    const b = await listFaults(f.db, atB, {
      siteIds: [siteB],
      status: 'all',
      page: 1,
      pageSize: 50,
    });
    expect(b.rows.some((x) => x.id === r.reportId)).toBe(false);
    await expect(getFault(f.db, atB, r.reportId)).rejects.toThrow();
    // A viewer reads; without inspections.view the Overview shows nothing rather than failing.
    expect((await openFaults(f.db, viewer, [siteA])).total).toBeGreaterThanOrEqual(0);
  });

  it('staff can report a fault on kit in their depot; it is open and the item is unchanged', async () => {
    const item = await newItem();
    const r = await reportFault(
      f.db,
      operative,
      { itemId: item.id, problem: 'missing_parts', details: 'No blade guard' },
      null,
    );
    const detail = await getFault(f.db, manager, r.reportId);
    expect(detail).toMatchObject({ source: 'staff', status: 'open' });
    expect((await getItem(f.db, manager, item.id)).item.status).toBe('available');
    await expect(
      reportFault(f.db, viewer, { itemId: item.id, problem: 'damaged', details: 'x' }, null),
    ).rejects.toThrow(ForbiddenError);
  });

  it('Quarantine records a failed inspection by the Kit Manager and the rule does the rest', async () => {
    const item = await newItem();
    const r = await submitPublicFault(
      f.db,
      await code(item.id),
      { problem: 'damaged', details: 'Lead cut' },
      null,
      {
        ipAddress: '203.0.113.21',
      },
    );
    await expect(decideFault(f.db, operative, r.reportId, { kind: 'quarantine' })).rejects.toThrow(
      ForbiddenError,
    );
    const d = await decideFault(f.db, manager, r.reportId, {
      kind: 'quarantine',
      note: 'Agree, unsafe',
    });
    expect(d).toMatchObject({ status: 'quarantined', itemStatus: 'quarantined' });
    expect((await getItem(f.db, manager, item.id)).item.status).toBe('quarantined');
    await expect(
      checkOut(f.db, operative, { itemId: item.id, destination: { kind: 'me' } }),
    ).rejects.toThrow(/quarantine/i);
    const detail = await getFault(f.db, manager, r.reportId);
    expect(detail.decisionRecordId).toBeTruthy();
    expect(
      detail.records.some((x) => x.id === detail.decisionRecordId && x.result === 'failed'),
    ).toBe(true);
    // Decided once.
    await expect(
      decideFault(f.db, manager, r.reportId, { kind: 'no_fault', note: 'Changed mind' }),
    ).rejects.toThrow(ConflictError);
    // Only a passed inspection clears it; the fault report itself never does.
    const pass = await recordInspection(f.db, manager, {
      itemId: item.id,
      ruleType: 'puwer',
      result: 'passed',
      inspectedOn: TODAY,
      inspector: { kind: 'me' },
      notes: 'Lead replaced and tested',
    });
    expect(pass.status).toBe('available');
  });

  it('No fault found needs a note and leaves the item alone; Linked points at the item’s own record', async () => {
    const item = await newItem();
    const r1 = await submitPublicFault(
      f.db,
      await code(item.id),
      { problem: 'not_working', details: 'Dead' },
      null,
      {
        ipAddress: '203.0.113.22',
      },
    );
    await expect(
      decideFault(f.db, manager, r1.reportId, { kind: 'no_fault', note: '' }),
    ).rejects.toThrow(ValidationError);
    const d1 = await decideFault(f.db, manager, r1.reportId, {
      kind: 'no_fault',
      note: 'Battery was flat; charged and tested',
    });
    expect(d1.status).toBe('no_fault_found');
    expect((await getItem(f.db, manager, item.id)).item.status).toBe('available');

    const r2 = await submitPublicFault(
      f.db,
      await code(item.id),
      { problem: 'label_or_cert', details: 'Label torn' },
      null,
      {
        ipAddress: '203.0.113.22',
      },
    );
    const other = await newItem();
    const foreign = await recordInspection(f.db, manager, {
      itemId: other.id,
      ruleType: 'puwer',
      result: 'passed',
      inspectedOn: TODAY,
      inspector: { kind: 'me' },
    });
    await expect(
      decideFault(f.db, manager, r2.reportId, { kind: 'link', recordId: foreign.recordId }),
    ).rejects.toThrow();
    const own = await recordInspection(f.db, manager, {
      itemId: item.id,
      ruleType: 'puwer',
      result: 'passed',
      inspectedOn: TODAY,
      inspector: { kind: 'me' },
    });
    const d2 = await decideFault(f.db, manager, r2.reportId, {
      kind: 'link',
      recordId: own.recordId,
    });
    expect(d2.status).toBe('linked');
    const { rows } = await f.admin.query<{ action: string }>(
      `SELECT action FROM audit.audit_events WHERE entity_type = 'faults.reports' AND entity_id = $1 ORDER BY created_at`,
      [r2.reportId],
    );
    expect(rows.map((r) => r.action)).toEqual(
      expect.arrayContaining(['faults.reports.create', 'faults.reports.update']),
    );
  });
});
