import { createHash } from 'node:crypto';
import {
  sql,
  withScope,
  type ChecklistAnswer,
  type Db,
  type InspectionResult,
  type ItemStatus,
  type RuleType,
  type ScheduleBasis,
  type Tx,
} from '@northkit/db';
import { z } from 'zod';
import { can, requirePermission, scopeOf, type ActorContext } from '../context';
import { ConflictError, NotFoundError, ValidationError } from '../errors';
import { readStored, removeStored, writeStored } from '../files/storage';
import { uuidv7 } from '../ids';
import { IMAGE_EXTENSION, sniffImage, stripMetadata } from '../media/images';
import { recordedAt, today } from './movements';
import { toReportCsv } from './csv';
import { getSetting } from './settings';
import { parse } from './validation';

// Safe to use (S4, IN-1 to IN-6). NorthKit records what a person found; it never decides
// a result (K5). The rules about WHAT a record does to the item (quarantine, clearing it,
// moving the due date) live in the database (migration 0007); this file adds WHO may record
// what (K53) and says what went wrong in words. Every failure carries the database's own
// sentence, so a screen, an email and an offline phone say the same thing.

export const RULE_LABELS: Record<RuleType, string> = {
  loler: 'Thorough examination',
  puwer: 'Inspection',
  pat: 'PAT test',
  calibration: 'Calibration',
  pre_use: 'Pre-use check',
  other: 'Inspection',
};

/** How far ahead "due soon" looks, in days. */
export const DUE_SOON_DAYS = 30;
/** The most an attached certificate or report may be. */
export const MAX_CERTIFICATE_BYTES = 20 * 1024 * 1024;

const uuid = z.string().uuid();
const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the date as day, month and year.');
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max.toLocaleString('en-GB')} characters or fewer.`)
    .transform((v) => v || null)
    .nullable()
    .default(null);

export const inspectorSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('me') }),
  z.object({
    kind: z.literal('external'),
    name: z.string().trim().min(1, 'Name the person who inspected.').max(100),
    company: text(100),
  }),
]);

export const recordInspectionSchema = z.object({
  clientId: uuid.optional(),
  itemId: uuid,
  /** The schedule being answered; none for an inspection outside the schedule. */
  scheduleId: uuid.nullable().optional(),
  ruleType: z.enum(['loler', 'puwer', 'pat', 'calibration', 'other']),
  title: z.string().trim().min(1).max(100).optional(),
  result: z.enum(['passed', 'failed'], { message: 'Choose passed or failed.' }),
  inspectedOn: isoDate,
  inspector: inspectorSchema,
  notes: text(2000),
  defectNotes: text(2000),
  correctsRecordId: uuid.nullable().optional(),
});
export type RecordInspectionInput = z.input<typeof recordInspectionSchema>;

export const preUseCheckSchema = z.object({
  clientId: uuid.optional(),
  itemId: uuid,
  answers: z
    .array(z.object({ line: z.string().trim().min(1).max(200), ok: z.boolean() }))
    .min(1, 'Answer the checklist.')
    .max(20),
  defectNotes: text(2000),
  occurredAt: z.string().optional(),
});
export type PreUseCheckInput = z.input<typeof preUseCheckSchema>;

export const certificateSchema = z.object({
  itemId: uuid,
  recordId: uuid.nullable().optional(),
  title: z.string().trim().min(1, 'Say what the certificate is.').max(100),
  issuer: text(100),
  reference: text(100),
  issuedOn: isoDate,
  expiresOn: isoDate.nullable().or(z.literal('').transform(() => null)),
  /** The certificate this one supersedes. */
  replacesId: uuid.nullable().optional(),
});
export type CertificateInput = z.input<typeof certificateSchema>;

export interface InspectionRecordResult {
  recordId: string;
  itemId: string;
  assetNumber: string;
  result: InspectionResult;
  /** The item's status after the record. */
  status: ItemStatus;
  /** True when this id was recorded before (a phone replaying it): nothing was added. */
  replayed: boolean;
  /** What it says on screen. */
  message: string;
}

/** The database's refusals, in words and with the right kind of error for the caller. */
export function inspectionError(error: unknown): never {
  const e = error as { code?: string; constraint?: string; message?: string } | null;
  if (e?.code === 'P0002' || e?.code === '42501') throw new NotFoundError('Item not found.');
  if (e?.code === '23505') throw new ConflictError('That record has already been made.');
  if (e?.constraint === 'records_not_future')
    throw new ValidationError(e.message ?? 'The inspection date can’t be in the future.', {
      inspectedOn: 'The date can’t be in the future.',
    });
  if (e?.constraint === 'records_failed_says_why')
    throw new ValidationError('Say what the defect is.', {
      defectNotes: 'Say what the defect is, so the next person knows what to look for.',
    });
  if (e?.constraint === 'certificates_expiry_after_issue')
    throw new ValidationError('The expiry date is before the issue date.', {
      expiresOn: 'Use a date after the issue date.',
    });
  if (
    e?.code === '23514' ||
    e?.constraint?.startsWith('records_') ||
    e?.constraint?.startsWith('quarantines_') ||
    e?.constraint?.startsWith('certificates_') ||
    e?.constraint?.startsWith('items_') ||
    e?.constraint?.startsWith('movements_')
  )
    throw new ConflictError(e.message ?? 'That can’t be done now.');
  throw error;
}

interface ItemRef {
  id: string;
  siteId: string;
  assetNumber: string;
  kindId: string;
  kindName: string;
  status: ItemStatus;
  timeZone: string;
}

async function itemRef(tx: Tx, itemId: string): Promise<ItemRef> {
  const row = await tx
    .selectFrom('register.items as i')
    .innerJoin('register.kinds as k', 'k.id', 'i.kind_id')
    .innerJoin('core.sites as s', 's.id', 'i.site_id')
    .select([
      'i.id',
      'i.site_id as siteId',
      'i.asset_number as assetNumber',
      'i.kind_id as kindId',
      'k.name as kindName',
      'i.status',
      's.time_zone as timeZone',
    ])
    .where('i.id', '=', itemId)
    .executeTakeFirst();
  if (!row) throw new NotFoundError('Item not found.');
  return row;
}

async function statusOf(tx: Tx, itemId: string): Promise<ItemStatus> {
  const row = await tx
    .selectFrom('register.items')
    .select('status')
    .where('id', '=', itemId)
    .executeTakeFirstOrThrow();
  return row.status;
}

async function alreadyRecorded(
  tx: Tx,
  actor: ActorContext,
  id: string | undefined,
  itemId: string,
): Promise<{ recordId: string; result: InspectionResult } | null> {
  if (!id) return null;
  const row = await tx
    .selectFrom('inspections.records')
    .select(['id', 'item_id', 'created_by', 'result'])
    .where('id', '=', id)
    .executeTakeFirst();
  if (!row) return null;
  if (row.item_id !== itemId || row.created_by !== actor.userId)
    throw new ConflictError('That record id has already been used.');
  return { recordId: row.id, result: row.result };
}

// ---------------------------------------------------------------- recording

/**
 * Records an inspection, examination, test or calibration result (IN-2) as a Kit Manager
 * or Administrator (K53). The database quarantines the item on a failed result, clears a
 * quarantine on a passed one and moves the schedule's due date (A12, A13).
 */
export async function recordInspection(
  db: Db,
  actor: ActorContext,
  input: RecordInspectionInput,
): Promise<InspectionRecordResult> {
  requirePermission(actor, 'inspections.edit');
  const v = parse(recordInspectionSchema, input);
  if (v.result === 'failed' && !v.defectNotes)
    throw new ValidationError('Say what the defect is.', {
      defectNotes: 'Say what the defect is, so the next person knows what to look for.',
    });
  return withScope(db, scopeOf(actor), async (tx) => {
    const item = await itemRef(tx, v.itemId);
    const replay = await alreadyRecorded(tx, actor, v.clientId, item.id);
    if (replay)
      return {
        recordId: replay.recordId,
        itemId: item.id,
        assetNumber: item.assetNumber,
        result: replay.result,
        status: item.status,
        replayed: true,
        message: `${item.assetNumber}: already recorded.`,
      };
    let title = v.title ?? RULE_LABELS[v.ruleType];
    if (v.scheduleId) {
      const sch = await tx
        .selectFrom('inspections.schedules')
        .select(['title', 'rule_type', 'item_id'])
        .where('id', '=', v.scheduleId)
        .executeTakeFirst();
      if (!sch || sch.item_id !== item.id)
        throw new ValidationError('That schedule isn’t this item’s.', {
          scheduleId: 'Choose one of the item’s own inspections.',
        });
      title = v.title ?? sch.title;
    }
    try {
      const row = await tx
        .insertInto('inspections.records')
        .values({
          ...(v.clientId ? { id: v.clientId } : {}),
          site_id: item.siteId,
          item_id: item.id,
          schedule_id: v.scheduleId ?? null,
          rule_type: v.ruleType,
          title,
          result: v.result,
          inspected_on: v.inspectedOn,
          inspector_user_id: v.inspector.kind === 'me' ? actor.userId : null,
          inspector_name: v.inspector.kind === 'external' ? v.inspector.name : null,
          inspector_company: v.inspector.kind === 'external' ? v.inspector.company : null,
          notes: v.notes,
          defect_notes: v.result === 'failed' ? v.defectNotes : null,
          corrects_record_id: v.correctsRecordId ?? null,
        })
        .returning(['id'])
        .executeTakeFirstOrThrow();
      const status = await statusOf(tx, item.id);
      return {
        recordId: row.id,
        itemId: item.id,
        assetNumber: item.assetNumber,
        result: v.result,
        status,
        replayed: false,
        message:
          v.result === 'passed'
            ? `${item.assetNumber}: ${title.toLowerCase()} recorded as passed${status === 'available' && item.status === 'quarantined' ? '; it is back in use' : ''}.`
            : `${item.assetNumber}: ${title.toLowerCase()} recorded as failed. ${status === 'quarantined' ? 'It is quarantined and can’t be issued' : 'It will be quarantined when it comes back'} until a passed inspection is recorded.`,
      };
    } catch (error) {
      return inspectionError(error);
    }
  });
}

/** The pre-use checklist an item's kind asks for at check-out; empty if it asks none. */
export interface PreUseChecklist {
  kindName: string;
  lines: string[];
  required: boolean;
}

export async function preUseChecklist(
  db: Db,
  actor: ActorContext,
  itemId: string,
): Promise<PreUseChecklist> {
  requirePermission(actor, 'checkouts.view');
  return withScope(db, { ...scopeOf(actor), readOnly: true }, async (tx) => {
    const item = await itemRef(tx, itemId);
    const rule = await tx
      .selectFrom('register.kind_rules')
      .select(['checklist', 'required'])
      .where('kind_id', '=', item.kindId)
      .where('rule_type', '=', 'pre_use')
      .orderBy('sort_order')
      .executeTakeFirst();
    return {
      kindName: item.kindName,
      lines: rule?.checklist ?? [],
      required: rule?.required ?? false,
    };
  });
}

/** The pre-use checklists by kind, for the phone's offline copy. */
export async function preUseChecklistsByKind(
  tx: Tx,
): Promise<Record<string, { lines: string[]; required: boolean }>> {
  const rows = await tx
    .selectFrom('register.kind_rules as r')
    .innerJoin('register.kinds as k', 'k.id', 'r.kind_id')
    .select(['k.name', 'r.checklist', 'r.required'])
    .where('r.rule_type', '=', 'pre_use')
    .where('k.active', '=', true)
    .execute();
  return Object.fromEntries(
    rows
      .filter((r) => r.checklist.length > 0)
      .map((r) => [r.name, { lines: r.checklist, required: r.required }]),
  );
}

/**
 * Records a pre-use check (IN-5) by whoever is checking the kit out: every line answered;
 * any "no" is a failed result, with the defect, and the database quarantines the item.
 */
export async function recordPreUseCheck(
  db: Db,
  actor: ActorContext,
  input: PreUseCheckInput,
  now = new Date(),
): Promise<InspectionRecordResult> {
  requirePermission(actor, 'inspections.create');
  const v = parse(preUseCheckSchema, input);
  const failed = v.answers.filter((a) => !a.ok);
  const at = recordedAt(v.occurredAt, now);
  return withScope(db, scopeOf(actor), async (tx) => {
    const item = await itemRef(tx, v.itemId);
    const replay = await alreadyRecorded(tx, actor, v.clientId, item.id);
    if (replay)
      return {
        recordId: replay.recordId,
        itemId: item.id,
        assetNumber: item.assetNumber,
        result: replay.result,
        status: item.status,
        replayed: true,
        message: `${item.assetNumber}: already recorded.`,
      };
    const defect =
      failed.length === 0
        ? null
        : (v.defectNotes ?? `Failed: ${failed.map((a) => a.line.toLowerCase()).join('; ')}.`);
    try {
      const row = await tx
        .insertInto('inspections.records')
        .values({
          ...(v.clientId ? { id: v.clientId } : {}),
          site_id: item.siteId,
          item_id: item.id,
          rule_type: 'pre_use',
          title: 'Pre-use check',
          result: failed.length ? 'failed' : 'passed',
          inspected_on: today(at, item.timeZone),
          inspector_user_id: actor.userId,
          notes: null,
          defect_notes: defect,
          checklist: JSON.stringify(v.answers satisfies ChecklistAnswer[]),
        })
        .returning(['id', 'result'])
        .executeTakeFirstOrThrow();
      const status = await statusOf(tx, item.id);
      return {
        recordId: row.id,
        itemId: item.id,
        assetNumber: item.assetNumber,
        result: row.result,
        status,
        replayed: false,
        message:
          row.result === 'passed'
            ? `${item.assetNumber}: pre-use check passed.`
            : `${item.assetNumber}: pre-use check failed (${failed.map((a) => a.line.toLowerCase()).join(', ')}). It is quarantined and can’t be issued until a passed inspection is recorded.`,
      };
    } catch (error) {
      return inspectionError(error);
    }
  });
}

// ---------------------------------------------------------------- what an item looks like

export type ScheduleState = 'overdue' | 'due_soon' | 'in_date';

export interface ScheduleRow {
  id: string;
  ruleType: RuleType;
  title: string;
  required: boolean;
  dueOn: string;
  basis: ScheduleBasis;
  lastInspectedOn: string | null;
  /** Days until due; negative once overdue. */
  daysLeft: number;
  state: ScheduleState;
}

export interface InspectionRow {
  id: string;
  ruleType: RuleType;
  title: string;
  result: InspectionResult;
  inspectedOn: string;
  /** "Sam Hart" or "K Ahmed, Lifting Ltd". */
  inspector: string;
  notes: string | null;
  defectNotes: string | null;
  checklist: ChecklistAnswer[] | null;
  correctsRecordId: string | null;
  recordedAt: Date;
  recordedBy: string | null;
}

export interface CertificateRow {
  id: string;
  title: string;
  issuer: string | null;
  reference: string | null;
  issuedOn: string;
  expiresOn: string | null;
  contentType: string;
  byteSize: number;
  current: boolean;
  expired: boolean;
}

export interface QuarantineInfo {
  openedAt: Date;
  defectNotes: string;
  recordId: string;
  /** Who inspected: a user's name or the external person. */
  reportedBy: string;
}

export interface ItemSafety {
  itemId: string;
  status: ItemStatus;
  schedules: ScheduleRow[];
  quarantine: QuarantineInfo | null;
  records: InspectionRow[];
  certificates: CertificateRow[];
  /** A current certificate has run out. */
  certificateExpired: boolean;
  /** The pre-use checklist the kind asks for, if any. */
  preUse: { lines: string[]; required: boolean } | null;
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function scheduleState(daysLeft: number): ScheduleState {
  if (daysLeft < 0) return 'overdue';
  if (daysLeft <= DUE_SOON_DAYS) return 'due_soon';
  return 'in_date';
}

function inspectorWords(r: {
  inspector_name: string | null;
  inspector_company: string | null;
  user_name: string | null;
}): string {
  if (r.inspector_name)
    return r.inspector_company ? `${r.inspector_name}, ${r.inspector_company}` : r.inspector_name;
  return r.user_name ?? 'Unknown';
}

/** Everything the item page's "Safe to use" card shows. */
export async function itemSafety(
  db: Db,
  actor: ActorContext,
  itemId: string,
  now = new Date(),
): Promise<ItemSafety> {
  requirePermission(actor, 'inspections.view');
  return withScope(db, { ...scopeOf(actor), readOnly: true }, async (tx) => {
    const item = await itemRef(tx, itemId);
    const todayHere = today(now, item.timeZone);
    const schedules = await tx
      .selectFrom('inspections.schedules')
      .select(['id', 'rule_type', 'title', 'required', 'due_on', 'basis', 'last_inspected_on'])
      .where('item_id', '=', item.id)
      .where('active', '=', true)
      .orderBy('due_on')
      .execute();
    const records = await tx
      .selectFrom('inspections.records as r')
      .leftJoin('core.users as u', 'u.id', 'r.inspector_user_id')
      .select([
        'r.id',
        'r.rule_type',
        'r.title',
        'r.result',
        'r.inspected_on',
        'r.inspector_name',
        'r.inspector_company',
        'u.display_name as user_name',
        'r.notes',
        'r.defect_notes',
        'r.checklist',
        'r.corrects_record_id',
        'r.created_at',
        'r.created_by',
      ])
      .where('r.item_id', '=', item.id)
      .orderBy('r.inspected_on', 'desc')
      .orderBy('r.created_at', 'desc')
      .limit(50)
      .execute();
    const quarantine = await tx
      .selectFrom('inspections.quarantines as q')
      .select(['q.opened_at', 'q.defect_notes', 'q.opened_by_record_id'])
      .where('q.item_id', '=', item.id)
      .where('q.cleared_at', 'is', null)
      .executeTakeFirst();
    const certificates = await tx
      .selectFrom('inspections.certificates')
      .select([
        'id',
        'title',
        'issuer',
        'reference',
        'issued_on',
        'expires_on',
        'content_type',
        'byte_size',
        'replaced_by_id',
      ])
      .where('item_id', '=', item.id)
      .orderBy('issued_on', 'desc')
      .execute();
    const opened = quarantine
      ? records.find((r) => r.id === quarantine.opened_by_record_id)
      : undefined;
    const certRows: CertificateRow[] = certificates.map((c) => ({
      id: c.id,
      title: c.title,
      issuer: c.issuer,
      reference: c.reference,
      issuedOn: c.issued_on,
      expiresOn: c.expires_on,
      contentType: c.content_type,
      byteSize: c.byte_size,
      current: c.replaced_by_id === null,
      expired: c.replaced_by_id === null && c.expires_on !== null && c.expires_on < todayHere,
    }));
    const preUse = await tx
      .selectFrom('register.kind_rules')
      .select(['checklist', 'required'])
      .where('kind_id', '=', item.kindId)
      .where('rule_type', '=', 'pre_use')
      .executeTakeFirst();
    return {
      itemId: item.id,
      status: item.status,
      schedules: schedules.map((s) => {
        const daysLeft = daysBetween(todayHere, s.due_on);
        return {
          id: s.id,
          ruleType: s.rule_type,
          title: s.title,
          required: s.required,
          dueOn: s.due_on,
          basis: s.basis,
          lastInspectedOn: s.last_inspected_on,
          daysLeft,
          state: scheduleState(daysLeft),
        };
      }),
      quarantine: quarantine
        ? {
            openedAt: quarantine.opened_at,
            defectNotes: quarantine.defect_notes,
            recordId: quarantine.opened_by_record_id,
            reportedBy: opened ? inspectorWords(opened) : 'Unknown',
          }
        : null,
      records: records.map((r) => ({
        id: r.id,
        ruleType: r.rule_type,
        title: r.title,
        result: r.result,
        inspectedOn: r.inspected_on,
        inspector: inspectorWords(r),
        notes: r.notes,
        defectNotes: r.defect_notes,
        checklist: r.checklist,
        correctsRecordId: r.corrects_record_id,
        recordedAt: r.created_at,
        recordedBy: r.created_by,
      })),
      certificates: certRows,
      certificateExpired: certRows.some((c) => c.expired),
      preUse:
        preUse && preUse.checklist.length
          ? { lines: preUse.checklist, required: preUse.required }
          : null,
    };
  });
}

// ---------------------------------------------------------------- lists and figures

export type DueWindow = 'overdue' | 'month' | 'soon' | 'all';

export interface DueRow {
  scheduleId: string;
  itemId: string;
  assetNumber: string;
  kindName: string;
  siteId: string;
  siteCode: string;
  ruleType: RuleType;
  title: string;
  required: boolean;
  dueOn: string;
  basis: ScheduleBasis;
  lastInspectedOn: string | null;
  daysLeft: number;
  state: ScheduleState;
  itemStatus: ItemStatus;
}

export interface DueQuery {
  siteIds?: readonly string[] | null;
  window?: DueWindow;
  ruleType?: RuleType | null;
  kindId?: string | null;
  q?: string | null;
  page?: number;
  pageSize?: number;
}

export interface DueList {
  rows: DueRow[];
  total: number;
  page: number;
  pageSize: number;
}

/** Inspections falling due (IN-4): overdue, this month, the next 30 days, or all. */
export async function listDue(
  db: Db,
  actor: ActorContext,
  query: DueQuery = {},
  now = new Date(),
): Promise<DueList> {
  requirePermission(actor, 'inspections.view');
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(200, Math.max(1, query.pageSize ?? 50));
  const window = query.window ?? 'month';
  return withScope(db, { ...scopeOf(actor), readOnly: true }, async (tx) => {
    // Dates are compared in each depot's own calendar.
    const todayExpr = sql<string>`to_char((${sql.lit(now.toISOString())}::timestamptz AT TIME ZONE s.time_zone)::date, 'YYYY-MM-DD')`;
    let q = tx
      .selectFrom('inspections.schedules as sc')
      .innerJoin('register.items as i', 'i.id', 'sc.item_id')
      .innerJoin('register.kinds as k', 'k.id', 'i.kind_id')
      .innerJoin('core.sites as s', 's.id', 'sc.site_id')
      .where('sc.active', '=', true)
      .where('i.status', '<>', 'retired');
    if (query.siteIds?.length) q = q.where('sc.site_id', 'in', [...query.siteIds]);
    if (query.ruleType && query.ruleType !== 'pre_use')
      q = q.where('sc.rule_type', '=', query.ruleType);
    if (query.kindId) q = q.where('i.kind_id', '=', query.kindId);
    if (query.q) q = q.where('i.asset_number', 'ilike', `%${query.q.replace(/[%_]/g, '')}%`);
    // Dates compared as dates (not as text), so the (site_id, due_on) index answers each
    // depot's window: a depot at a time, its own "today" (S6-3).
    const today = sql<string>`(${sql.lit(now.toISOString())}::timestamptz AT TIME ZONE s.time_zone)::date`;
    if (window === 'overdue') q = q.where(sql<boolean>`sc.due_on < ${today}`);
    else if (window === 'month')
      q = q.where(
        sql<boolean>`sc.due_on <= (date_trunc('month', ${today}) + interval '1 month' - interval '1 day')::date`,
      );
    else if (window === 'soon')
      q = q.where(sql<boolean>`sc.due_on <= ${today} + ${sql.lit(DUE_SOON_DAYS)}`);
    const total = await q.select(sql<number>`count(*)::int`.as('n')).executeTakeFirstOrThrow();
    const rows = await q
      .select([
        'sc.id as scheduleId',
        'sc.item_id as itemId',
        'i.asset_number as assetNumber',
        'k.name as kindName',
        'sc.site_id as siteId',
        's.code as siteCode',
        'sc.rule_type as ruleType',
        'sc.title',
        'sc.required',
        'sc.due_on as dueOn',
        'sc.basis',
        'sc.last_inspected_on as lastInspectedOn',
        'i.status as itemStatus',
        sql<number>`(sc.due_on - ${todayExpr}::date)::int`.as('daysLeft'),
      ])
      .orderBy('sc.due_on')
      .orderBy('i.asset_number')
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .execute();
    return {
      rows: rows.map((r) => ({ ...r, state: scheduleState(r.daysLeft) })),
      total: total.n,
      page,
      pageSize,
    };
  });
}

export interface QuarantinedRow {
  itemId: string;
  assetNumber: string;
  kindName: string;
  siteId: string;
  siteCode: string;
  itemStatus: ItemStatus;
  openedAt: Date;
  defectNotes: string;
  reportedBy: string;
  /** Where it is, if it is still out with someone. */
  holder: string | null;
}

/** Kit with a defect standing against it (IN-3), newest first. */
export async function listQuarantined(
  db: Db,
  actor: ActorContext,
  options: { siteIds?: readonly string[] | null; limit?: number } = {},
): Promise<QuarantinedRow[]> {
  requirePermission(actor, 'inspections.view');
  return withScope(db, { ...scopeOf(actor), readOnly: true }, async (tx) => {
    let q = tx
      .selectFrom('inspections.quarantines as q')
      .innerJoin('register.items as i', 'i.id', 'q.item_id')
      .innerJoin('register.kinds as k', 'k.id', 'i.kind_id')
      .innerJoin('core.sites as s', 's.id', 'q.site_id')
      .leftJoin('core.users as h', 'h.id', 'i.holder_user_id')
      .leftJoin('core.locations as l', 'l.id', 'i.location_id')
      .where('q.cleared_at', 'is', null)
      .where('i.status', '<>', 'retired');
    if (options.siteIds?.length) q = q.where('q.site_id', 'in', [...options.siteIds]);
    const rows = await q
      .select([
        'q.item_id as itemId',
        'i.asset_number as assetNumber',
        'k.name as kindName',
        'q.site_id as siteId',
        's.code as siteCode',
        'i.status as itemStatus',
        'q.opened_at as openedAt',
        'q.defect_notes as defectNotes',
        'q.opened_by_record_id as recordId',
        'h.display_name as holderName',
        'l.name as locationName',
      ])
      .orderBy('q.opened_at', 'desc')
      .limit(options.limit ?? 500)
      .execute();
    const ids = rows.map((r) => r.recordId);
    const who = ids.length
      ? await tx
          .selectFrom('inspections.records as r')
          .leftJoin('core.users as u', 'u.id', 'r.inspector_user_id')
          .select([
            'r.id',
            'r.inspector_name',
            'r.inspector_company',
            'u.display_name as user_name',
          ])
          .where('r.id', 'in', ids)
          .execute()
      : [];
    const byId = new Map(who.map((w) => [w.id, inspectorWords(w)]));
    return rows.map((r) => ({
      itemId: r.itemId,
      assetNumber: r.assetNumber,
      kindName: r.kindName,
      siteId: r.siteId,
      siteCode: r.siteCode,
      itemStatus: r.itemStatus,
      openedAt: r.openedAt,
      defectNotes: r.defectNotes,
      reportedBy: byId.get(r.recordId) ?? 'Unknown',
      holder: r.itemStatus === 'out' ? (r.holderName ?? r.locationName) : null,
    }));
  });
}

export interface InspectionFigures {
  overdue: number;
  dueThisMonth: number;
  dueSoon: number;
  quarantined: number;
  certificatesExpired: number;
  /** The oldest overdue, most overdue first (up to 5). */
  overdueNamed: DueRow[];
  /** The newest quarantines (up to 5). */
  quarantinedNamed: QuarantinedRow[];
}

/** The figures the overview and the inspections screen lead with. Null for a role that can't see inspections. */
/** The five figures of the Inspections area, as counts only. */
export interface InspectionCounts {
  overdue: number;
  dueThisMonth: number;
  dueSoon: number;
  quarantined: number;
  certificatesExpired: number;
}

/**
 * The counts behind the Overview's inspection figures and the notices bell, in one
 * statement: schedules by each depot's own calendar through the (site_id, due_on) index,
 * open quarantines, and certificates past their date. Nothing here decides anything about
 * an item; it counts what people have recorded (S6-3: the bell runs on every page).
 */
export async function inspectionCounts(
  db: Db,
  actor: ActorContext,
  siteIds: readonly string[] | null,
  now = new Date(),
): Promise<InspectionCounts> {
  requirePermission(actor, 'inspections.view');
  return withScope(db, { ...scopeOf(actor), readOnly: true }, async (tx) => {
    const sites = siteIds?.length
      ? sql`WHERE s.id IN (${sql.join(siteIds.map((id) => sql`${id}::uuid`))})`
      : sql``;
    const live = sql`JOIN register.items i ON i.id = sc.item_id AND i.status <> 'retired'`;
    const { rows } = await sql<InspectionCounts & Record<string, number>>`
      WITH today AS (
        SELECT s.id AS site_id, (${now.toISOString()}::timestamptz AT TIME ZONE s.time_zone)::date AS d
          FROM core.sites s ${sites})
      SELECT
        (SELECT count(*)::int FROM inspections.schedules sc JOIN today t ON t.site_id = sc.site_id ${live}
          WHERE sc.active AND sc.due_on < t.d) AS overdue,
        (SELECT count(*)::int FROM inspections.schedules sc JOIN today t ON t.site_id = sc.site_id ${live}
          WHERE sc.active AND sc.due_on <= (date_trunc('month', t.d) + interval '1 month' - interval '1 day')::date) AS "dueThisMonth",
        (SELECT count(*)::int FROM inspections.schedules sc JOIN today t ON t.site_id = sc.site_id ${live}
          WHERE sc.active AND sc.due_on <= t.d + ${sql.lit(DUE_SOON_DAYS)}) AS "dueSoon",
        (SELECT count(*)::int FROM inspections.quarantines q JOIN today t ON t.site_id = q.site_id
          JOIN register.items i ON i.id = q.item_id AND i.status <> 'retired'
          WHERE q.cleared_at IS NULL) AS quarantined,
        (SELECT count(*)::int FROM inspections.certificates c JOIN today t ON t.site_id = c.site_id
          JOIN register.items i ON i.id = c.item_id AND i.status <> 'retired'
          WHERE c.replaced_by_id IS NULL AND c.expires_on < t.d) AS "certificatesExpired"`.execute(
      tx,
    );
    const r = rows[0]!;
    return {
      overdue: r.overdue,
      dueThisMonth: r.dueThisMonth,
      dueSoon: r.dueSoon,
      quarantined: r.quarantined,
      certificatesExpired: r.certificatesExpired,
    };
  });
}

export async function inspectionFigures(
  db: Db,
  actor: ActorContext,
  siteIds: readonly string[] | null,
  now = new Date(),
): Promise<InspectionFigures | null> {
  if (!can(actor, 'inspections.view')) return null;
  const [counts, overdue, quarantined] = await Promise.all([
    inspectionCounts(db, actor, siteIds, now),
    listDue(db, actor, { siteIds, window: 'overdue', pageSize: 5 }, now),
    listQuarantined(db, actor, { siteIds, limit: 5 }),
  ]);
  return {
    overdue: counts.overdue,
    dueThisMonth: counts.dueThisMonth,
    dueSoon: counts.dueSoon,
    quarantined: counts.quarantined,
    certificatesExpired: counts.certificatesExpired,
    overdueNamed: overdue.rows,
    quarantinedNamed: quarantined,
  };
}

/** The due list as CSV (formula-safe), every match. */
export async function dueCsv(
  db: Db,
  actor: ActorContext,
  query: DueQuery,
  now = new Date(),
): Promise<string> {
  const list = await listDue(db, actor, { ...query, page: 1, pageSize: 200 }, now);
  const rows: DueRow[] = [...list.rows];
  for (let page = 2; rows.length < list.total && page <= 500; page += 1) {
    const more = await listDue(db, actor, { ...query, page, pageSize: 200 }, now);
    if (!more.rows.length) break;
    rows.push(...more.rows);
  }
  return toReportCsv([
    [
      'Asset number',
      'Kind',
      'Depot',
      'Inspection',
      'Due on',
      'Days left',
      'Last inspected',
      'Basis',
      'Item status',
    ],
    ...rows.map((r) => [
      r.assetNumber,
      r.kindName,
      r.siteCode,
      r.title,
      r.dueOn,
      String(r.daysLeft),
      r.lastInspectedOn ?? '',
      r.basis,
      r.itemStatus,
    ]),
  ]);
}

// ---------------------------------------------------------------- certificates

export type CertificateType = 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';

function sniffCertificate(bytes: Uint8Array): CertificateType | null {
  if (
    bytes.length > 4 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46
  )
    return 'application/pdf';
  return sniffImage(bytes);
}

export interface StoredCertificate {
  id: string;
  itemId: string;
  title: string;
}

/**
 * Keeps a certificate or report against an item (IN-6): a PDF, or a photo with its
 * metadata removed. A newer one may mark an older one as replaced.
 */
export async function addCertificate(
  db: Db,
  actor: ActorContext,
  input: CertificateInput,
  upload: Uint8Array,
): Promise<StoredCertificate> {
  requirePermission(actor, 'inspections.edit');
  const v = parse(certificateSchema, input);
  if (upload.length === 0)
    throw new ValidationError('That file is empty.', { file: 'Choose the certificate file.' });
  if (upload.length > MAX_CERTIFICATE_BYTES)
    throw new ValidationError('That file is larger than 20 MB.', {
      file: 'Use a file of 20 MB or less.',
    });
  const type = sniffCertificate(upload);
  if (!type)
    throw new ValidationError('Only a PDF or a JPEG, PNG or WebP photo can be attached.', {
      file: 'Use a PDF or a photo.',
    });
  let bytes = upload;
  if (type !== 'application/pdf') {
    try {
      bytes = stripMetadata(upload);
    } catch {
      throw new ValidationError('That photo can’t be read.', {
        file: 'The file is damaged or isn’t a photo.',
      });
    }
  }
  const id = uuidv7();
  const ext = type === 'application/pdf' ? 'pdf' : IMAGE_EXTENSION[type];
  const key = `certificates/${v.itemId}/${id}.${ext}`;
  const item = await withScope(db, { ...scopeOf(actor), readOnly: true }, (tx) =>
    itemRef(tx, v.itemId),
  );
  if (item.status === 'retired') throw new ValidationError('A retired item can’t be changed.');
  await writeStored(key, bytes);
  try {
    return await withScope(db, scopeOf(actor), async (tx) => {
      try {
        const row = await tx
          .insertInto('inspections.certificates')
          .values({
            id,
            site_id: item.siteId,
            item_id: item.id,
            record_id: v.recordId ?? null,
            title: v.title,
            issuer: v.issuer,
            reference: v.reference,
            issued_on: v.issuedOn,
            expires_on: v.expiresOn,
            content_type: type,
            byte_size: bytes.length,
            sha256: createHash('sha256').update(bytes).digest('hex'),
            storage_key: key,
          })
          .returning(['id'])
          .executeTakeFirstOrThrow();
        if (v.replacesId) {
          const done = await tx
            .updateTable('inspections.certificates')
            .set({ replaced_by_id: row.id })
            .where('id', '=', v.replacesId)
            .where('item_id', '=', item.id)
            .where('replaced_by_id', 'is', null)
            .executeTakeFirst();
          if (!Number(done.numUpdatedRows))
            throw new ValidationError(
              'The certificate being replaced isn’t this item’s current one.',
            );
        }
        return { id: row.id, itemId: item.id, title: v.title };
      } catch (error) {
        return inspectionError(error);
      }
    });
  } catch (error) {
    await removeStored(key);
    throw error;
  }
}

/** A certificate's bytes for a signed-in person with access to its depot; NotFound otherwise. */
export async function getCertificate(
  db: Db,
  actor: ActorContext,
  certificateId: string,
): Promise<{ bytes: Buffer; contentType: string; fileName: string }> {
  requirePermission(actor, 'inspections.view');
  const row = await withScope(db, { ...scopeOf(actor), readOnly: true }, (tx) =>
    tx
      .selectFrom('inspections.certificates as c')
      .innerJoin('register.items as i', 'i.id', 'c.item_id')
      .select(['c.storage_key', 'c.content_type', 'c.title', 'i.asset_number', 'c.site_id'])
      .where('c.id', '=', certificateId)
      .executeTakeFirst(),
  );
  if (!row) throw new NotFoundError('Certificate not found.');
  await withScope(db, scopeOf(actor), (tx) =>
    tx
      .insertInto('audit.audit_events')
      .values({
        created_by: actor.userId,
        action: 'inspections.certificates.download',
        entity_type: 'inspections.certificates',
        entity_id: certificateId,
        site_id: row.site_id,
        after: JSON.stringify({ assetNumber: row.asset_number, title: row.title }),
      })
      .execute(),
  );
  const ext = row.storage_key.split('.').pop() ?? 'pdf';
  return {
    bytes: await readStored(row.storage_key),
    contentType: row.content_type,
    fileName: `${row.asset_number} ${row.title}.${ext}`.replace(/[^\w .-]+/g, '_'),
  };
}

export interface ExpiredCertificateRow {
  id: string;
  itemId: string;
  assetNumber: string;
  kindName: string;
  siteCode: string;
  itemStatus: ItemStatus;
  title: string;
  issuer: string | null;
  issuedOn: string;
  expiresOn: string;
  /** Days since it ran out. */
  daysExpired: number;
  contentType: string;
}

/**
 * Current certificates that have run out, on live items, longest expired first (S5-0: the
 * Certificates expired tab, with download from the list). Needs inspections.view.
 */
export async function listExpiredCertificates(
  db: Db,
  actor: ActorContext,
  query: { siteIds: readonly string[] | null; page?: number; pageSize?: number },
  now = new Date(),
): Promise<{ rows: ExpiredCertificateRow[]; total: number; page: number; pageSize: number }> {
  requirePermission(actor, 'inspections.view');
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(200, Math.max(1, query.pageSize ?? 50));
  return withScope(db, { ...scopeOf(actor), readOnly: true }, async (tx) => {
    let q = tx
      .selectFrom('inspections.certificates as c')
      .innerJoin('core.sites as s', 's.id', 'c.site_id')
      .innerJoin('register.items as i', 'i.id', 'c.item_id')
      .innerJoin('register.kinds as k', 'k.id', 'i.kind_id')
      .where('c.replaced_by_id', 'is', null)
      .where('i.status', '<>', 'retired')
      .where(
        sql<boolean>`c.expires_on < (${sql.lit(now.toISOString())}::timestamptz AT TIME ZONE s.time_zone)::date`,
      );
    if (query.siteIds)
      q = q.where(
        'c.site_id',
        'in',
        query.siteIds.length ? [...query.siteIds] : ['00000000-0000-0000-0000-000000000000'],
      );
    const total = await q.select(sql<number>`count(*)::int`.as('n')).executeTakeFirstOrThrow();
    const rows = await q
      .select([
        'c.id',
        'c.item_id as itemId',
        'i.asset_number as assetNumber',
        'k.name as kindName',
        's.code as siteCode',
        'i.status as itemStatus',
        'c.title',
        'c.issuer',
        sql<string>`to_char(c.issued_on, 'YYYY-MM-DD')`.as('issuedOn'),
        sql<string>`to_char(c.expires_on, 'YYYY-MM-DD')`.as('expiresOn'),
        sql<number>`((${sql.lit(now.toISOString())}::timestamptz AT TIME ZONE s.time_zone)::date - c.expires_on)::int`.as(
          'daysExpired',
        ),
        'c.content_type as contentType',
      ])
      .orderBy('c.expires_on')
      .orderBy('i.asset_number')
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .execute();
    return { rows, total: total.n, page, pageSize };
  });
}

// ---------------------------------------------------------------- settings
/** Whether an expired certificate stops a check-out (IN-6). */
export async function blocksExpiredCertificates(db: Db): Promise<boolean> {
  return getSetting(db, 'inspections.block_expired_certificate');
}
