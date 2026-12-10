import { createHash } from 'node:crypto';
import {
  sql,
  withScope,
  FAULT_PROBLEMS,
  type Db,
  type FaultProblem,
  type FaultStatus,
  type Tx,
} from '@northkit/db';
import { z } from 'zod';
import { recordPublicEvent } from '../audit';
import { verifyItemCode } from '../barcodes/item-codes';
import { can, requirePermission, scopeOf, type ActorContext } from '../context';
import { ConflictError, DomainError, NotFoundError, ValidationError } from '../errors';
import { readStored, removeStored, writeStored } from '../files/storage';
import { uuidv7 } from '../ids';
import { sniffImage, stripMetadata } from '../media/images';
import { recordInspection } from './inspections';
import { sendMail } from './mail';
import { parse } from './validation';

// Fault reports (S5-4, DR-3). Anyone who scans a label can say what is wrong with an item,
// with no login: the label's signed code is the only key. The service checks the code, the
// depot's switch and the rate limits, writes every attempt to the audit trail, and files
// the report for the depot's Kit Managers. A fault report never changes the item's status
// (migration 0008): the Kit Manager opens it and chooses Quarantine (a failed inspection,
// through the existing rule, so clearing it still needs a passed inspection by a person),
// No fault found (with a note) or Linked to an inspection. NorthKit records what people
// report and decide; it decides nothing itself.

export { FAULT_PROBLEMS };
export type { FaultProblem, FaultStatus };

export const PROBLEM_LABELS: Record<FaultProblem, string> = {
  damaged: 'Damaged',
  not_working: 'Not working',
  missing_parts: 'Parts missing',
  unsafe: 'Looks unsafe',
  label_or_cert: 'Label or certificate out of date',
  other: 'Something else',
};

export const FAULT_STATUS_LABELS: Record<FaultStatus, string> = {
  open: 'Open',
  quarantined: 'Quarantined',
  no_fault_found: 'No fault found',
  linked: 'Linked to an inspection',
};

/** The short list a reporter picks from, by kind: the likeliest problems first, then the rest. */
export function problemsForKind(kindName: string): FaultProblem[] {
  const k = kindName.toLowerCase();
  const first: FaultProblem[] = /lift|sling|chain|hoist|harness|access|tower|ladder|plant/.test(k)
    ? ['unsafe', 'damaged', 'label_or_cert']
    : /pat|test|instrument|meter|power|tool|drill/.test(k)
      ? ['not_working', 'damaged', 'label_or_cert']
      : ['damaged', 'not_working'];
  return [...first, ...FAULT_PROBLEMS.filter((p) => !first.includes(p))];
}

export const PUBLIC_FAULT_LIMITS = { perLabelPerHour: 10, perIpPerHour: 20 } as const;
export const MAX_FAULT_PHOTO_BYTES = 5 * 1024 * 1024;

export type FaultRefusal = 'invalid' | 'unavailable' | 'disabled' | 'rate_limited';

export class FaultReportRefused extends DomainError {
  constructor(readonly reason: FaultRefusal) {
    super(
      {
        invalid:
          'This label isn’t recognised. It may have been replaced, or damaged. Ask the owner of the kit.',
        unavailable:
          'This item has been retired, so faults can’t be reported against it. Ask the owner of the kit.',
        disabled:
          'Reporting a fault from the label is switched off for this depot. Please tell the depot instead.',
        rate_limited:
          'Too many reports have been sent for this label recently. Please wait a while, or tell the depot.',
      }[reason],
    );
  }
}

export interface FaultTarget {
  itemId: string;
  siteId: string;
  kindId: string;
  assetNumber: string;
  kindName: string;
  publicReportingEnabled: boolean;
  retired: boolean;
}

/** What a label points at, for the public page; null for a changed, forged or replaced code. */
export async function faultTarget(db: Db, code: string): Promise<FaultTarget | null> {
  const claim = verifyItemCode(code);
  if (!claim) return null;
  const { rows } = await sql<{
    item_id: string;
    site_id: string;
    kind_id: string;
    asset_number: string;
    kind_name: string;
    public_reporting_enabled: boolean;
    retired: boolean;
  }>`SELECT * FROM faults.report_target(${claim.itemId}::uuid, ${claim.version}::smallint)`.execute(
    db,
  );
  const r = rows[0];
  return r
    ? {
        itemId: r.item_id,
        siteId: r.site_id,
        kindId: r.kind_id,
        assetNumber: r.asset_number,
        kindName: r.kind_name,
        publicReportingEnabled: r.public_reporting_enabled,
        retired: r.retired,
      }
    : null;
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .transform((v) => v || null)
    .nullable()
    .default(null);

export const publicFaultSchema = z.object({
  problem: z.enum(FAULT_PROBLEMS, { message: 'Choose what is wrong.' }),
  details: optionalText(2000),
  name: optionalText(100),
  phone: optionalText(40),
});
export type PublicFaultInput = z.input<typeof publicFaultSchema>;

export interface FaultPhotoUpload {
  bytes: Uint8Array;
}

interface PreparedPhoto {
  key: string;
  contentType: 'image/jpeg' | 'image/png';
  bytes: Uint8Array;
  sha256: string;
}

/** Checks a photo by its bytes (JPEG or PNG, at most 5 MB), strips its metadata, names its file. */
function preparePhoto(upload: FaultPhotoUpload | null, siteId: string): PreparedPhoto | null {
  if (!upload || upload.bytes.length === 0) return null;
  if (upload.bytes.length > MAX_FAULT_PHOTO_BYTES)
    throw new ValidationError('That photo is larger than 5 MB.', {
      photo: 'Use a photo of 5 MB or less.',
    });
  const type = sniffImage(upload.bytes);
  if (type !== 'image/jpeg' && type !== 'image/png')
    throw new ValidationError('Only JPEG and PNG photos can be sent.', {
      photo: 'Use a JPEG or PNG photo.',
    });
  let clean: Uint8Array;
  try {
    clean = stripMetadata(upload.bytes);
  } catch {
    throw new ValidationError('That photo can’t be read.', {
      photo: 'The file is damaged or isn’t a photo.',
    });
  }
  return {
    key: `faults/${siteId}/${uuidv7()}.${type === 'image/jpeg' ? 'jpg' : 'png'}`,
    contentType: type,
    bytes: clean,
    sha256: createHash('sha256').update(clean).digest('hex'),
  };
}

export const reference = (number: number) => `FR-${String(number).padStart(6, '0')}`;

export interface FaultSubmitted {
  reportId: string;
  reference: string;
  assetNumber: string;
}

async function insertReport(
  tx: Tx,
  v: {
    siteId: string;
    itemId: string;
    source: 'public' | 'staff';
    problem: FaultProblem;
    details: string | null;
    reporterName: string | null;
    reporterPhone: string | null;
    reporterUserId: string | null;
    photo: PreparedPhoto | null;
  },
): Promise<{ id: string; number: number }> {
  const row = await tx
    .insertInto('faults.reports')
    .values({
      site_id: v.siteId,
      item_id: v.itemId,
      source: v.source,
      problem: v.problem,
      details: v.details,
      reporter_name: v.reporterName,
      reporter_phone: v.reporterPhone,
      reporter_user_id: v.reporterUserId,
      photo_key: v.photo?.key ?? null,
      photo_content_type: v.photo?.contentType ?? null,
      photo_byte_size: v.photo?.bytes.length ?? null,
      photo_sha256: v.photo?.sha256 ?? null,
    })
    .returning(['id', 'number'])
    .executeTakeFirstOrThrow();
  return row;
}

/** Kit Managers and Administrators at a depot: live accounts with inspections.edit there. */
async function managersAt(tx: Tx, siteId: string): Promise<{ email: string; name: string }[]> {
  const { rows } = await sql<{ email: string; name: string }>`
    SELECT DISTINCT u.email, u.display_name AS name
      FROM core.users u
      JOIN core.user_roles ur ON ur.user_id = u.id
      JOIN core.roles r ON r.id = ur.role_id AND r.archived_at IS NULL
     WHERE u.archived_at IS NULL
       AND (r.full_access OR 'inspections.edit' = ANY (r.permissions))
       AND (u.all_sites OR EXISTS (SELECT 1 FROM core.user_sites us WHERE us.user_id = u.id AND us.site_id = ${siteId}))
     ORDER BY u.email`.execute(tx);
  return rows;
}

/** Tells the depot's Kit Managers. Mail trouble never fails the report: it is filed either way. */
async function tellManagers(
  db: Db,
  siteId: string,
  report: {
    reportId: string;
    reference: string;
    assetNumber: string;
    kindName: string;
    problem: FaultProblem;
    details: string | null;
  },
  appUrl: string | null,
): Promise<void> {
  try {
    const managers = await withScope(db, { siteIds: [siteId], readOnly: true }, (tx) =>
      managersAt(tx, siteId),
    );
    for (const m of managers) {
      await sendMail({
        to: m.email,
        subject: `NorthKit: fault reported on ${report.assetNumber} (${report.reference})`,
        text: [
          `Hello ${m.name},`,
          '',
          `A fault was reported on ${report.assetNumber} (${report.kindName}): ${PROBLEM_LABELS[report.problem]}.`,
          report.details ? `"${report.details}"` : '',
          '',
          'The item’s status has not changed. Open the report in NorthKit to decide: quarantine it, record no fault found, or link it to an inspection.',
          appUrl ? `${appUrl}/faults/${report.reportId}` : '',
        ]
          .filter((l, i, a) => l !== '' || (i > 0 && a[i - 1] !== ''))
          .join('\n'),
      });
    }
  } catch {
    // The report is filed and shows on the Overview; the email is a courtesy.
  }
}

/**
 * A no-login fault report from a label (S5-4). The code's signature and version are checked,
 * then the depot's switch and the rate limits; every attempt, accepted or refused, is
 * written to the audit trail with the caller's address, and those rows are what the limits
 * count. The report is written in a transaction scoped to the item's depot only, as no one.
 */
export async function submitPublicFault(
  db: Db,
  code: string,
  input: PublicFaultInput,
  photo: FaultPhotoUpload | null,
  request: { ipAddress?: string | null; appUrl?: string | null },
  now = new Date(),
): Promise<FaultSubmitted> {
  const ip = request.ipAddress ?? null;
  const refuse = async (
    reason: FaultRefusal | 'rejected_input',
    target?: FaultTarget,
    detail?: string,
  ) => {
    await recordPublicEvent(db, {
      action: 'public.fault.refused',
      siteId: target?.siteId ?? null,
      locationId: target?.itemId ?? null,
      entityType: 'register.items',
      ipAddress: ip,
      details: { reason, ...(detail ? { detail } : {}) },
    });
  };
  const target = await faultTarget(db, code);
  if (!target) {
    await refuse('invalid');
    throw new FaultReportRefused('invalid');
  }
  if (target.retired) {
    await refuse('unavailable', target);
    throw new FaultReportRefused('unavailable');
  }
  if (!target.publicReportingEnabled) {
    await refuse('disabled', target);
    throw new FaultReportRefused('disabled');
  }
  const since = new Date(now.getTime() - 3_600_000);
  const { rows } = await sql<{ by_item: number; by_ip: number }>`
    SELECT by_item, by_ip FROM audit.public_report_counts(${target.itemId}::uuid, ${ip}::inet, ${since})`.execute(
    db,
  );
  const counts = { byItem: rows[0]?.by_item ?? 0, byIp: rows[0]?.by_ip ?? 0 };
  if (
    counts.byItem >= PUBLIC_FAULT_LIMITS.perLabelPerHour ||
    (ip && counts.byIp >= PUBLIC_FAULT_LIMITS.perIpPerHour)
  ) {
    await refuse('rate_limited', target);
    throw new FaultReportRefused('rate_limited');
  }

  let v: z.output<typeof publicFaultSchema>;
  let prepared: PreparedPhoto | null;
  try {
    v = parse(publicFaultSchema, input);
    if (v.problem === 'other' && !v.details)
      throw new ValidationError('Say what is wrong.', {
        details: 'Say what is wrong, in a few words.',
      });
    prepared = preparePhoto(photo, target.siteId);
  } catch (error) {
    if (error instanceof ValidationError)
      await refuse('rejected_input', target, Object.values(error.fields)[0] ?? error.message);
    throw error;
  }
  if (prepared) await writeStored(prepared.key, prepared.bytes);
  let row: { id: string; number: number };
  try {
    row = await withScope(db, { siteIds: [target.siteId], userId: null }, (tx) =>
      insertReport(tx, {
        siteId: target.siteId,
        itemId: target.itemId,
        source: 'public',
        problem: v.problem,
        details: v.details,
        reporterName: v.name,
        reporterPhone: v.phone,
        reporterUserId: null,
        photo: prepared,
      }),
    );
  } catch (error) {
    if (prepared) await removeStored(prepared.key).catch(() => {});
    throw error;
  }
  const ref = reference(row.number);
  await recordPublicEvent(db, {
    action: 'public.fault.accepted',
    siteId: target.siteId,
    locationId: target.itemId,
    entityType: 'register.items',
    ipAddress: ip,
    details: { report: ref, photo: Boolean(prepared) },
  });
  await tellManagers(
    db,
    target.siteId,
    {
      reportId: row.id,
      reference: ref,
      assetNumber: target.assetNumber,
      kindName: target.kindName,
      problem: v.problem,
      details: v.details,
    },
    request.appUrl ?? null,
  );
  return { reportId: row.id, reference: ref, assetNumber: target.assetNumber };
}

export const staffFaultSchema = z.object({
  itemId: z.string().uuid(),
  problem: z.enum(FAULT_PROBLEMS, { message: 'Choose what is wrong.' }),
  details: optionalText(2000),
});
export type StaffFaultInput = z.input<typeof staffFaultSchema>;

/** A signed-in person reports a fault from the item page (needs inspections.create: Operative upwards). */
export async function reportFault(
  db: Db,
  actor: ActorContext,
  input: StaffFaultInput,
  appUrl: string | null = null,
): Promise<FaultSubmitted> {
  requirePermission(actor, 'inspections.create');
  const v = parse(staffFaultSchema, input);
  if (v.problem === 'other' && !v.details)
    throw new ValidationError('Say what is wrong.', {
      details: 'Say what is wrong, in a few words.',
    });
  const made = await withScope(db, scopeOf(actor), async (tx) => {
    const item = await tx
      .selectFrom('register.items as i')
      .innerJoin('register.kinds as k', 'k.id', 'i.kind_id')
      .select(['i.id', 'i.site_id', 'i.asset_number', 'k.name as kindName', 'i.status'])
      .where('i.id', '=', v.itemId)
      .executeTakeFirst();
    if (!item) throw new NotFoundError('Item not found.');
    if (item.status === 'retired')
      throw new ConflictError('This item is retired; faults can’t be reported against it.');
    const row = await insertReport(tx, {
      siteId: item.site_id,
      itemId: item.id,
      source: 'staff',
      problem: v.problem,
      details: v.details,
      reporterName: null,
      reporterPhone: null,
      reporterUserId: actor.userId,
      photo: null,
    });
    return {
      ...row,
      siteId: item.site_id,
      assetNumber: item.asset_number,
      kindName: item.kindName,
    };
  });
  const ref = reference(made.number);
  await tellManagers(
    db,
    made.siteId,
    {
      reportId: made.id,
      reference: ref,
      assetNumber: made.assetNumber,
      kindName: made.kindName,
      problem: v.problem,
      details: v.details,
    },
    appUrl,
  );
  return { reportId: made.id, reference: ref, assetNumber: made.assetNumber };
}

// ---------------------------------------------------------------- the list and the record

export interface FaultRow {
  id: string;
  reference: string;
  siteId: string;
  siteCode: string;
  itemId: string;
  assetNumber: string;
  kindName: string;
  itemStatus: string;
  source: 'public' | 'staff';
  problem: FaultProblem;
  details: string | null;
  reporterName: string | null;
  hasPhoto: boolean;
  status: FaultStatus;
  reportedAt: Date;
  decidedAt: Date | null;
  decidedBy: string | null;
  decisionNote: string | null;
  decisionRecordId: string | null;
}

export interface FaultDetail extends FaultRow {
  reporterPhone: string | null;
  photoContentType: string | null;
  photoRemovedAt: Date | null;
  /** The item's inspection records, newest first, to link to (up to 20). */
  records: { id: string; title: string; result: string; inspectedOn: string }[];
}

export const FAULTS_PAGE_SIZE = 50;

export interface FaultListQuery {
  siteIds: readonly string[] | null;
  status: FaultStatus | 'all';
  page?: number;
  pageSize?: number;
}

function faultQuery(tx: Tx) {
  return tx
    .selectFrom('faults.reports as r')
    .innerJoin('core.sites as s', 's.id', 'r.site_id')
    .innerJoin('register.items as i', 'i.id', 'r.item_id')
    .innerJoin('register.kinds as k', 'k.id', 'i.kind_id')
    .leftJoin('core.users as d', 'd.id', 'r.decided_by')
    .select([
      'r.id',
      'r.number',
      'r.site_id as siteId',
      's.code as siteCode',
      'r.item_id as itemId',
      'i.asset_number as assetNumber',
      'k.name as kindName',
      'i.status as itemStatus',
      'r.source',
      'r.problem',
      'r.details',
      'r.reporter_name as reporterName',
      sql<boolean>`r.photo_key IS NOT NULL`.as('hasPhoto'),
      'r.status',
      'r.reported_at as reportedAt',
      'r.decided_at as decidedAt',
      'd.display_name as decidedBy',
      'r.decision_note as decisionNote',
      'r.decision_record_id as decisionRecordId',
    ]);
}

const toRow = (r: Omit<FaultRow, 'reference'> & { number: number }): FaultRow => {
  const { number, ...rest } = r;
  return { ...rest, reference: reference(number) };
};

const NONE = '00000000-0000-0000-0000-000000000000';

export async function listFaults(
  db: Db,
  actor: ActorContext,
  query: FaultListQuery,
): Promise<{ rows: FaultRow[]; total: number; page: number; pageSize: number }> {
  requirePermission(actor, 'inspections.view');
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(200, Math.max(1, query.pageSize ?? FAULTS_PAGE_SIZE));
  return withScope(db, { ...scopeOf(actor), readOnly: true }, async (tx) => {
    let q = faultQuery(tx);
    if (query.siteIds)
      q = q.where('r.site_id', 'in', query.siteIds.length ? [...query.siteIds] : [NONE]);
    if (query.status !== 'all') q = q.where('r.status', '=', query.status);
    const total = await q
      .clearSelect()
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .executeTakeFirstOrThrow();
    const rows = await q
      .orderBy(sql`CASE r.status WHEN 'open' THEN 0 ELSE 1 END`)
      .orderBy('r.reported_at', 'desc')
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .execute();
    return { rows: rows.map(toRow), total: Number(total.n), page, pageSize };
  });
}

/** Open fault reports, oldest first (the Overview's Needs action now, up to `limit`). */
export async function openFaults(
  db: Db,
  actor: ActorContext,
  siteIds: readonly string[] | null,
  limit = 5,
): Promise<{ total: number; rows: FaultRow[] }> {
  if (!can(actor, 'inspections.view')) return { total: 0, rows: [] };
  return withScope(db, { ...scopeOf(actor), readOnly: true }, async (tx) => {
    let q = faultQuery(tx).where('r.status', '=', 'open');
    if (siteIds) q = q.where('r.site_id', 'in', siteIds.length ? [...siteIds] : [NONE]);
    const total = await q
      .clearSelect()
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .executeTakeFirstOrThrow();
    const rows = await q.orderBy('r.reported_at').limit(limit).execute();
    return { total: Number(total.n), rows: rows.map(toRow) };
  });
}

/** The fault reports on one item, open first then newest first (up to `limit`). */
export async function itemFaults(
  db: Db,
  actor: ActorContext,
  itemId: string,
  limit = 10,
): Promise<FaultRow[]> {
  if (!can(actor, 'inspections.view')) return [];
  return withScope(db, { ...scopeOf(actor), readOnly: true }, async (tx) =>
    (
      await faultQuery(tx)
        .where('r.item_id', '=', itemId)
        .orderBy(sql`(r.status = 'open') desc`)
        .orderBy('r.reported_at', 'desc')
        .limit(limit)
        .execute()
    ).map(toRow),
  );
}

export async function getFault(db: Db, actor: ActorContext, id: string): Promise<FaultDetail> {
  requirePermission(actor, 'inspections.view');
  return withScope(db, { ...scopeOf(actor), readOnly: true }, async (tx) => {
    const row = await faultQuery(tx)
      .select([
        'r.reporter_phone as reporterPhone',
        'r.photo_content_type as photoContentType',
        'r.photo_removed_at as photoRemovedAt',
      ])
      .where('r.id', '=', id)
      .executeTakeFirst();
    if (!row) throw new NotFoundError('Fault report not found.');
    const records = await tx
      .selectFrom('inspections.records')
      .select([
        'id',
        'title',
        'result',
        sql<string>`to_char(inspected_on, 'YYYY-MM-DD')`.as('inspectedOn'),
      ])
      .where('item_id', '=', row.itemId)
      .orderBy('inspected_on', 'desc')
      .orderBy('created_at', 'desc')
      .limit(20)
      .execute();
    const { reporterPhone, photoContentType, photoRemovedAt, ...rest } = row;
    return { ...toRow(rest), reporterPhone, photoContentType, photoRemovedAt, records };
  });
}

/** The report's photo, for a signed-in person with access to the depot. */
export async function faultPhoto(
  db: Db,
  actor: ActorContext,
  id: string,
): Promise<{ bytes: Buffer; contentType: string }> {
  requirePermission(actor, 'inspections.view');
  const row = await withScope(db, { ...scopeOf(actor), readOnly: true }, (tx) =>
    tx
      .selectFrom('faults.reports')
      .select(['photo_key', 'photo_content_type'])
      .where('id', '=', id)
      .executeTakeFirst(),
  );
  if (!row?.photo_key || !row.photo_content_type) throw new NotFoundError('Photo not found.');
  return { bytes: await readStored(row.photo_key), contentType: row.photo_content_type };
}

// ---------------------------------------------------------------- the decision

export const decisionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('quarantine'), note: optionalText(2000) }),
  z.object({
    kind: z.literal('no_fault'),
    note: z
      .string()
      .trim()
      .min(1, 'Say what you found.')
      .max(2000, 'Use 2,000 characters or fewer.'),
  }),
  z.object({
    kind: z.literal('link'),
    recordId: z.string().uuid({ message: 'Choose an inspection record.' }),
  }),
]);
export type FaultDecisionInput = z.input<typeof decisionSchema>;

export interface FaultDecided {
  reference: string;
  status: FaultStatus;
  itemStatus: string;
  message: string;
}

/**
 * The Kit Manager's decision (needs inspections.edit, K53). Quarantine records a failed
 * inspection by the Kit Manager with the report's words as the defect, so the database's
 * quarantine rule does the rest and only a passed inspection clears it. No fault found needs
 * a note. Linked points at one of the item's own records. A decision is made once.
 */
export async function decideFault(
  db: Db,
  actor: ActorContext,
  id: string,
  input: FaultDecisionInput,
  now = new Date(),
): Promise<FaultDecided> {
  requirePermission(actor, 'inspections.edit');
  const v = parse(decisionSchema, input);
  const report = await getFault(db, actor, id);
  if (report.status !== 'open')
    throw new ConflictError(`${report.reference} has already been decided.`);
  let recordId: string | null = null;
  let status: FaultStatus;
  if (v.kind === 'quarantine') {
    const defect = [PROBLEM_LABELS[report.problem], report.details, v.note]
      .filter(Boolean)
      .join('. ');
    const made = await recordInspection(db, actor, {
      itemId: report.itemId,
      ruleType: 'other',
      title: `Fault report ${report.reference}`,
      result: 'failed',
      inspectedOn: now.toISOString().slice(0, 10),
      inspector: { kind: 'me' },
      notes: `Recorded from fault report ${report.reference}.`,
      defectNotes: defect.slice(0, 2000),
    });
    recordId = made.recordId;
    status = 'quarantined';
  } else if (v.kind === 'link') {
    if (!report.records.some((r) => r.id === v.recordId))
      throw new ValidationError('Choose one of this item’s own inspection records.', {
        recordId: 'Choose one of the item’s records.',
      });
    recordId = v.recordId;
    status = 'linked';
  } else {
    status = 'no_fault_found';
  }
  try {
    await withScope(db, scopeOf(actor), (tx) =>
      tx
        .updateTable('faults.reports')
        .set({
          status,
          decision_note: v.kind === 'link' ? null : (v.note ?? null),
          decision_record_id: recordId,
          decided_at: now,
          decided_by: actor.userId,
        })
        .where('id', '=', id)
        .where('status', '=', 'open')
        .executeTakeFirstOrThrow(),
    );
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === '42501') throw new ConflictError(`${report.reference} has already been decided.`);
    throw error;
  }
  const itemStatus = await withScope(
    db,
    { ...scopeOf(actor), readOnly: true },
    async (tx) =>
      (
        await tx
          .selectFrom('register.items')
          .select('status')
          .where('id', '=', report.itemId)
          .executeTakeFirstOrThrow()
      ).status,
  );
  const message =
    status === 'quarantined'
      ? `${report.reference}: a failed inspection is recorded against ${report.assetNumber}. ${itemStatus === 'quarantined' ? 'It is quarantined and can’t be issued' : 'It will be quarantined when it comes back'} until a passed inspection is recorded.`
      : status === 'no_fault_found'
        ? `${report.reference}: no fault found. ${report.assetNumber} is unchanged.`
        : `${report.reference}: linked to the inspection record. ${report.assetNumber} is unchanged.`;
  return { reference: report.reference, status, itemStatus, message };
}

export function canDecideFaults(actor: ActorContext): boolean {
  return can(actor, 'inspections.edit');
}
