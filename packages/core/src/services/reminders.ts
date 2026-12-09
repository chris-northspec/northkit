import { sql, withScope, type Db, type Tx } from '@northkit/db';
import { sendMail } from './mail';
import { today } from './movements';
import { getSetting } from './settings';

// Reminders (IN-4, A13, A20; K50): run by the worker once a day. For each depot, each
// inspection due in N days (N from the setting reminders.days_before_due, 30, 14 and 3 by
// default) and each current certificate expiring in N days is put in ONE email per person
// who manages inspections at that depot; an overdue return goes to the person holding the
// kit on the day it falls overdue. Each (subject, due date, days before, person) is sent
// once: the inspections.reminders table's unique key is the record of that, so a worker
// that runs twice, or two workers, never send a second copy. NorthKit reminds; it never
// records a result or extends a date on anyone's behalf.

const DAY = 86_400_000;

export interface ReminderRun {
  /** Emails sent (or filed in the outbox). */
  emails: number;
  /** Reminder rows written. */
  reminders: number;
}

interface Recipient {
  id: string;
  email: string;
  name: string;
}

interface DueLine {
  subject: 'inspection' | 'certificate';
  subjectId: string;
  siteId: string;
  siteCode: string;
  assetNumber: string;
  kindName: string;
  title: string;
  dueOn: string;
  daysBefore: number;
}

/** People who manage inspections at a depot: a live account with inspections.edit there. */
async function managersAt(tx: Tx, siteId: string): Promise<Recipient[]> {
  const rows = await sql<Recipient>`
    SELECT DISTINCT u.id, u.email, u.display_name AS name
      FROM core.users u
      JOIN core.user_roles ur ON ur.user_id = u.id
      JOIN core.roles r ON r.id = ur.role_id AND r.archived_at IS NULL
     WHERE u.archived_at IS NULL
       AND (r.full_access OR 'inspections.edit' = ANY (r.permissions))
       AND (u.all_sites OR EXISTS (SELECT 1 FROM core.user_sites us WHERE us.user_id = u.id AND us.site_id = ${siteId}))
     ORDER BY u.email`.execute(tx);
  return rows.rows;
}

const ukDate = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });
const day = (v: string) => ukDate.format(new Date(`${v}T00:00:00Z`));

function inWords(n: number): string {
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  return `in ${n} days`;
}

/** The text of one person's reminder email: what is due, by when, and where to record it. */
export function reminderText(
  name: string,
  lines: DueLine[],
  appUrl: string | null,
): { subject: string; text: string } {
  const soonest = Math.min(...lines.map((l) => l.daysBefore));
  const n = lines.length;
  const subject = `NorthKit: ${n} ${n === 1 ? 'inspection or certificate' : 'inspections and certificates'} due ${inWords(soonest)}`;
  const grouped = new Map<string, DueLine[]>();
  for (const l of lines) grouped.set(l.siteCode, [...(grouped.get(l.siteCode) ?? []), l]);
  const body: string[] = [`Hello ${name},`, ''];
  for (const [site, rows] of grouped) {
    body.push(`${site}:`);
    for (const r of rows.sort((a, b) => a.dueOn.localeCompare(b.dueOn)))
      body.push(
        `  ${r.assetNumber} (${r.kindName}): ${r.title} ${r.subject === 'certificate' ? 'expires' : 'due'} ${day(r.dueOn)} (${inWords(r.daysBefore)})`,
      );
    body.push('');
  }
  body.push(
    'NorthKit reminds you of what is due. The result is recorded by the person who inspects, or by you from their report; nothing is recorded or extended on anyone’s behalf.',
  );
  if (appUrl) body.push('', `Due list: ${appUrl}/inspections`);
  return { subject, text: body.join('\n') };
}

/** Inspections and certificates due in exactly N days, for every N in the setting. */
async function dueLines(tx: Tx, nowIso: string, daysBefore: readonly number[]): Promise<DueLine[]> {
  const out: DueLine[] = [];
  for (const n of daysBefore) {
    const target = sql<string>`((${nowIso}::timestamptz AT TIME ZONE s.time_zone)::date + ${n}::int)`;
    const sched = await tx
      .selectFrom('inspections.schedules as sc')
      .innerJoin('register.items as i', 'i.id', 'sc.item_id')
      .innerJoin('register.kinds as k', 'k.id', 'i.kind_id')
      .innerJoin('core.sites as s', 's.id', 'sc.site_id')
      .select([
        'sc.id',
        'sc.site_id',
        's.code',
        'i.asset_number',
        'k.name',
        'sc.title',
        sql<string>`to_char(sc.due_on, 'YYYY-MM-DD')`.as('due'),
      ])
      .where('sc.active', '=', true)
      .where('i.status', '<>', 'retired')
      .where(sql<boolean>`sc.due_on = ${target}`)
      .execute();
    for (const r of sched)
      out.push({
        subject: 'inspection',
        subjectId: r.id,
        siteId: r.site_id,
        siteCode: r.code,
        assetNumber: r.asset_number,
        kindName: r.name,
        title: r.title,
        dueOn: r.due,
        daysBefore: n,
      });
    const certs = await tx
      .selectFrom('inspections.certificates as c')
      .innerJoin('register.items as i', 'i.id', 'c.item_id')
      .innerJoin('register.kinds as k', 'k.id', 'i.kind_id')
      .innerJoin('core.sites as s', 's.id', 'c.site_id')
      .select([
        'c.id',
        'c.site_id',
        's.code',
        'i.asset_number',
        'k.name',
        'c.title',
        sql<string>`to_char(c.expires_on, 'YYYY-MM-DD')`.as('due'),
      ])
      .where('c.replaced_by_id', 'is', null)
      .where('i.status', '<>', 'retired')
      .where(sql<boolean>`c.expires_on = ${target}`)
      .execute();
    for (const r of certs)
      out.push({
        subject: 'certificate',
        subjectId: r.id,
        siteId: r.site_id,
        siteCode: r.code,
        assetNumber: r.asset_number,
        kindName: r.name,
        title: r.title,
        dueOn: r.due,
        daysBefore: n,
      });
  }
  return out;
}

/** Every live depot: the worker acts for no one person, so the database hands it the list (migration 0007). */
async function allSiteIds(db: Db): Promise<string[]> {
  const { rows } = await sql<{ ids: string[] }>`SELECT core.all_site_ids() AS ids`.execute(db);
  return rows[0]?.ids ?? [];
}

/**
 * Sends the day's inspection and certificate reminders (IN-4). Idempotent: run it as often
 * as you like; each reminder goes once.
 */
export async function sendInspectionReminders(
  db: Db,
  options: { now?: Date; appUrl?: string | null } = {},
): Promise<ReminderRun> {
  const now = options.now ?? new Date();
  const appUrl = options.appUrl ?? null;
  const daysBefore = await getSetting(db, 'reminders.days_before_due');
  const sites = await allSiteIds(db);
  if (!sites.length) return { emails: 0, reminders: 0 };
  const run: ReminderRun = { emails: 0, reminders: 0 };
  // Work out who gets what in one read, then send and record person by person, so a mail
  // server failing half-way leaves the sent ones recorded and the rest for the next run.
  const plan = await withScope(db, { siteIds: sites, readOnly: true }, async (tx) => {
    const lines = await dueLines(tx, now.toISOString(), daysBefore);
    const byPerson = new Map<string, { to: Recipient; lines: DueLine[] }>();
    const managers = new Map<string, Recipient[]>();
    for (const line of lines) {
      let people = managers.get(line.siteId);
      if (!people) {
        people = await managersAt(tx, line.siteId);
        managers.set(line.siteId, people);
      }
      for (const p of people) {
        const entry = byPerson.get(p.id) ?? { to: p, lines: [] };
        entry.lines.push(line);
        byPerson.set(p.id, entry);
      }
    }
    // Drop what this person has already been told.
    for (const entry of byPerson.values()) {
      if (!entry.lines.length) continue;
      const sent = await tx
        .selectFrom('inspections.reminders')
        .select(['subject_id', 'days_before'])
        .where('to_user_id', '=', entry.to.id)
        .where(
          'subject_id',
          'in',
          entry.lines.map((l) => l.subjectId),
        )
        .execute();
      const seen = new Set(sent.map((s) => `${s.subject_id}:${s.days_before}`));
      entry.lines = entry.lines.filter((l) => !seen.has(`${l.subjectId}:${l.daysBefore}`));
    }
    return [...byPerson.values()].filter((e) => e.lines.length);
  });
  for (const entry of plan) {
    const { subject, text } = reminderText(entry.to.name, entry.lines, appUrl);
    // Record first, inside one transaction with a unique key: a second worker loses the
    // race here and sends nothing.
    const recorded = await withScope(db, { siteIds: sites }, async (tx) => {
      let n = 0;
      for (const l of entry.lines) {
        const r = await tx
          .insertInto('inspections.reminders')
          .values({
            site_id: l.siteId,
            subject: l.subject,
            subject_id: l.subjectId,
            due_on: l.dueOn,
            days_before: l.daysBefore,
            channel: 'email',
            to_user_id: entry.to.id,
          })
          .onConflict((oc) => oc.doNothing())
          .executeTakeFirst();
        n += Number(r.numInsertedOrUpdatedRows ?? 0);
      }
      return n;
    });
    if (!recorded) continue;
    run.reminders += recorded;
    await sendMail({ to: entry.to.email, subject, text }, now);
    run.emails += 1;
  }
  return run;
}

/**
 * Tells the holder of kit on the day it falls overdue (A20). One email per person per day,
 * listing what they have that is now overdue, recorded against each item once.
 */
export async function sendOverdueReturnReminders(
  db: Db,
  options: { now?: Date; appUrl?: string | null } = {},
): Promise<ReminderRun> {
  const now = options.now ?? new Date();
  const appUrl = options.appUrl ?? null;
  const sites = await allSiteIds(db);
  if (!sites.length) return { emails: 0, reminders: 0 };
  const run: ReminderRun = { emails: 0, reminders: 0 };
  const plan = await withScope(db, { siteIds: sites, readOnly: true }, async (tx) => {
    const rows = await tx
      .selectFrom('register.items as i')
      .innerJoin('core.users as u', 'u.id', 'i.holder_user_id')
      .innerJoin('core.sites as s', 's.id', 'i.site_id')
      .innerJoin('register.kinds as k', 'k.id', 'i.kind_id')
      .select([
        'i.id',
        'i.site_id',
        's.code',
        's.time_zone',
        'i.asset_number',
        'k.name as kind',
        sql<string>`to_char(i.due_back_on, 'YYYY-MM-DD')`.as('due'),
        'u.id as user_id',
        'u.email',
        'u.display_name',
      ])
      .where('i.status', '=', 'out')
      .where('u.archived_at', 'is', null)
      .where('i.due_back_on', 'is not', null)
      .where('i.overdue_at', '<=', now)
      .where('i.overdue_at', '>', new Date(now.getTime() - 7 * DAY))
      .execute();
    const byPerson = new Map<string, { to: Recipient; items: typeof rows }>();
    for (const r of rows) {
      const e = byPerson.get(r.user_id) ?? {
        to: { id: r.user_id, email: r.email, name: r.display_name },
        items: [],
      };
      e.items.push(r);
      byPerson.set(r.user_id, e);
    }
    for (const e of byPerson.values()) {
      const sent = await tx
        .selectFrom('inspections.reminders')
        .select('subject_id')
        .where('subject', '=', 'overdue_return')
        .where('to_user_id', '=', e.to.id)
        .where(
          'subject_id',
          'in',
          e.items.map((i) => i.id),
        )
        .execute();
      const seen = new Set(sent.map((s) => s.subject_id));
      e.items = e.items.filter((i) => !seen.has(i.id));
    }
    return [...byPerson.values()].filter((e) => e.items.length);
  });
  for (const e of plan) {
    const recorded = await withScope(db, { siteIds: sites }, async (tx) => {
      let n = 0;
      for (const i of e.items) {
        const r = await tx
          .insertInto('inspections.reminders')
          .values({
            site_id: i.site_id,
            subject: 'overdue_return',
            subject_id: i.id,
            due_on: i.due,
            days_before: 0,
            channel: 'email',
            to_user_id: e.to.id,
          })
          .onConflict((oc) => oc.doNothing())
          .executeTakeFirst();
        n += Number(r.numInsertedOrUpdatedRows ?? 0);
      }
      return n;
    });
    if (!recorded) continue;
    run.reminders += recorded;
    const n = e.items.length;
    const text = [
      `Hello ${e.to.name},`,
      '',
      `${n === 1 ? 'This item is' : 'These items are'} checked out to you and past ${n === 1 ? 'its' : 'their'} due-back date:`,
      ...e.items.map((i) => `  ${i.asset_number} (${i.kind}, ${i.code}): due back ${day(i.due)}`),
      '',
      'Check it in when it is back, or ask your supervisor to extend the date.',
      ...(appUrl ? ['', `My kit: ${appUrl}/my-kit`] : []),
    ].join('\n');
    await sendMail(
      {
        to: e.to.email,
        subject: `NorthKit: ${n} ${n === 1 ? 'item is' : 'items are'} overdue for return`,
        text,
      },
      now,
    );
    run.emails += 1;
  }
  return run;
}

/** Both daily reminder runs, for the worker. Returns the number of emails. */
export async function sendDailyReminders(db: Db, appUrl: string | null = null): Promise<number> {
  const a = await sendInspectionReminders(db, { appUrl });
  const b = await sendOverdueReturnReminders(db, { appUrl });
  return a.emails + b.emails;
}

export { today as reminderDay };
