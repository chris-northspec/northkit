import { readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ActorContext } from '../src/context';
import { createItem } from '../src/services/items';
import { listKinds } from '../src/services/kinds';
import { mailStatus, outboxDir, renderEml, resetMailTransport } from '../src/services/mail';
import { addDays, checkOut, today } from '../src/services/movements';
import { sendInspectionReminders, sendOverdueReturnReminders } from '../src/services/reminders';
import { fixtures, type Fixtures } from './fixtures';

// IN-4 and A13: reminders at 30, 14 and 3 days, by the customer's own email or the outbox,
// to the people who manage inspections at the depot, each sent once; A20: the holder is
// told on the day a return falls overdue (K50, K52). No mail server is named in the test
// environment, so every message lands in the outbox folder on the files volume.

let f: Fixtures;
let siteA: string;
let manager: ActorContext;
let managerEmail: string;
let operative: ActorContext;
let operativeEmail: string;
let liftingGear: string;
const TODAY = today(new Date(), 'Europe/London');

async function outbox(): Promise<string[]> {
  return (await readdir(outboxDir()).catch(() => [])).filter((n) => n.endsWith('.eml'));
}
async function mailsTo(email: string): Promise<string[]> {
  const out: string[] = [];
  for (const name of await outbox()) {
    const text = await readFile(path.join(outboxDir(), name), 'utf8');
    if (text.includes(`To: ${email}`)) out.push(text);
  }
  return out;
}

beforeAll(async () => {
  delete process.env.NORTHKIT_SMTP_URL;
  resetMailTransport();
  f = fixtures();
  siteA = await f.site(`RA${f.tag}`, 'Reminders depot');
  await f.admin.query(
    `INSERT INTO core.locations (site_id, kind, code, name) VALUES ($1, 'store', 'STORE', 'Store')`,
    [siteA],
  );
  const mgr = await f.user({ roles: ['kit_manager'], siteIds: [siteA] });
  const op = await f.user({ roles: ['operative'], siteIds: [siteA] });
  managerEmail = mgr.email;
  operativeEmail = op.email;
  manager = await f.actor(mgr.id);
  operative = await f.actor(op.id);
  liftingGear = (await listKinds(f.db, manager)).find((k) => k.name === 'Lifting gear')!.id;
});
afterAll(async () => {
  for (const name of await outbox())
    if (name.includes(f.tag)) await rm(path.join(outboxDir(), name)).catch(() => undefined);
  await f.close();
});

describe('the outbox when no mail server is named (K52)', () => {
  it('reports outbox mode without ever showing credentials', () => {
    const s = mailStatus();
    expect(s.mode).toBe('outbox');
    expect(s.host).toBeNull();
  });
  it('writes a plain RFC 5322 message', () => {
    const eml = renderEml(
      { to: 'a@example.test', subject: 'Line one\nline two', text: 'Hello\nthere' },
      'NorthKit <nk@example.test>',
      'id1',
      new Date('2026-12-09T10:00:00Z'),
    );
    expect(eml).toContain('Subject: Line one line two\r\n');
    expect(eml).toContain('To: a@example.test\r\n');
    expect(eml).toContain('\r\n\r\nHello\r\nthere');
  });
});

describe('inspection reminders (IN-4, A13)', () => {
  it('tells the depot’s Kit Manager 30 days ahead, once, in one email, and not the Operative', async () => {
    // A LOLER schedule from purchase: 6 months on; pick a purchase date so it falls due in 30 days.
    const item = await createItem(f.db, manager, {
      siteId: siteA,
      kindId: liftingGear,
      assetNumber: `RM1${f.tag}`,
      purchaseDate: addDays(TODAY, 30 - 182),
    });
    const sched = (
      await f.admin.query<{ due_on: string }>(
        `SELECT to_char(due_on, 'YYYY-MM-DD') AS due_on FROM inspections.schedules WHERE item_id = $1 AND rule_type = 'loler'`,
        [item.id],
      )
    ).rows[0]!;
    // The schedule's date is what it is (6 calendar months); remind on exactly that day minus 30.
    const dueMs = Date.parse(`${sched.due_on}T12:00:00Z`);
    const now = new Date(dueMs - 30 * 86_400_000);
    const before = (await mailsTo(managerEmail)).length;
    const first = await sendInspectionReminders(f.db, { now, appUrl: 'https://kit.example.test' });
    expect(first.emails).toBeGreaterThanOrEqual(1);
    const mails = await mailsTo(managerEmail);
    expect(mails.length).toBe(before + 1);
    const mail = mails.find((m) => m.includes(`RM1${f.tag}`))!;
    expect(mail).toContain('Thorough examination due');
    expect(mail).toContain('in 30 days');
    expect(mail).toContain('https://kit.example.test/inspections');
    expect(mail).toContain('nothing is recorded or extended on anyone’s behalf');
    expect((await mailsTo(operativeEmail)).some((m) => m.includes(`RM1${f.tag}`))).toBe(false);
    // Running again sends nothing new.
    const again = await sendInspectionReminders(f.db, { now });
    expect((await mailsTo(managerEmail)).length).toBe(before + 1);
    expect(again.reminders).toBe(0);
    const rows = await f.admin.query(
      `SELECT days_before FROM inspections.reminders WHERE subject = 'inspection' AND to_user_id = $2 AND subject_id = (SELECT id FROM inspections.schedules WHERE item_id = $1 AND rule_type = 'loler')`,
      [item.id, manager.userId],
    );
    expect(rows.rows).toEqual([{ days_before: 30 }]);
  });

  it('sends nothing on a day with nothing due', async () => {
    const r = await sendInspectionReminders(f.db, { now: new Date('2031-06-15T09:00:00Z') });
    expect(r).toEqual({ emails: 0, reminders: 0 });
  });
});

describe('overdue return reminders (A20)', () => {
  it('tells the holder once when kit falls overdue', async () => {
    const item = await createItem(f.db, manager, {
      siteId: siteA,
      kindId: liftingGear,
      assetNumber: `RM2${f.tag}`,
    });
    await checkOut(f.db, operative, {
      itemId: item.id,
      destination: { kind: 'me' },
      dueBackOn: addDays(TODAY, 1),
    });
    const inTwoDays = new Date(Date.now() + 2 * 86_400_000 + 3_600_000);
    const r = await sendOverdueReturnReminders(f.db, { now: inTwoDays });
    expect(r.emails).toBeGreaterThanOrEqual(1);
    const mails = (await mailsTo(operativeEmail)).filter((m) => m.includes(`RM2${f.tag}`));
    expect(mails).toHaveLength(1);
    expect(mails[0]).toContain('overdue for return');
    const again = await sendOverdueReturnReminders(f.db, { now: inTwoDays });
    expect(again.reminders).toBe(0);
    expect((await mailsTo(operativeEmail)).filter((m) => m.includes(`RM2${f.tag}`))).toHaveLength(
      1,
    );
  });
});
