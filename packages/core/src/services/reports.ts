import { sql, withScope, type Db, type Tx } from '@northkit/db';
import { requirePermission, scopeOf, type ActorContext } from '../context';
import { NotFoundError, ValidationError } from '../errors';
import { toReportCsv } from './csv';

// The reports area (S5-2, DR-2). Every report is a definition here: which reporting view
// it reads (K13: the screens read the same views Power BI does, and nothing else), which
// filters it takes, its columns and its sort. One engine runs them all: a sorted, paged
// page for the screen, the same rows as a streamed CSV (audited), and a print layout from
// the same page. Reports are read-only; the views keep each caller to their own depots.

export type ReportSection = 'kit' | 'movements' | 'safe' | 'stocktakes' | 'audit';
export const SECTION_LABELS: Record<ReportSection, string> = {
  kit: 'Kit',
  movements: 'Movements',
  safe: 'Safe to use',
  stocktakes: 'Stocktakes',
  audit: 'Audit',
};

export type ReportFilterKey = 'site' | 'kind' | 'from' | 'to' | 'group' | 'status';

export interface ReportColumn {
  key: string;
  label: string;
  /** How the cell is drawn: text, a code (asset numbers), a figure, a date, a moment or a status word. */
  kind?: 'text' | 'code' | 'num' | 'date' | 'moment' | 'status';
}

export interface ReportDefinition {
  slug: string;
  title: string;
  section: ReportSection;
  /** One sentence under the title. */
  about: string;
  filters: readonly ReportFilterKey[];
  /** Choices for the `group` filter, when it has one. */
  groups?: readonly { value: string; label: string }[];
  /** Choices for the `status` filter, when it has one. */
  statuses?: readonly { value: string; label: string }[];
  columns: readonly ReportColumn[];
  /** The field a date range applies to, in the view. */
  dateField?: string;
}

export interface ReportFilters {
  /** Depot codes the caller may see and has chosen; null for all of theirs. */
  siteCodes: readonly string[] | null;
  kind: string | null;
  from: string | null;
  to: string | null;
  group: string | null;
  status: string | null;
}

export const REPORT_PAGE_SIZE = 50;
export const REPORT_EXPORT_LIMIT = 100_000;
/**
 * The most rows a report counts for its total. Past this the screen says "10,000+ rows" and
 * the pager stops there; the export still takes up to REPORT_EXPORT_LIMIT. Counting a whole
 * audit log of millions of rows for a heading is what the cap avoids (S6-3).
 */
export const REPORT_COUNT_CAP = 10_000;

type Row = Record<string, unknown>;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const realDate = (s: string) => {
  if (!DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

const site = (f: ReportFilters, col = 'site_code') =>
  f.siteCodes
    ? sql`${sql.ref(col)} = ANY (${f.siteCodes.length ? [...f.siteCodes] : ['']})`
    : sql`true`;
const kind = (f: ReportFilters, col = 'kind_name') =>
  f.kind ? sql`${sql.ref(col)} = ${f.kind}` : sql`true`;
/**
 * The report's date window on a column of the view. `col` is one of this file's own
 * expressions, never input. A moment column (timestamptz) gets timestamptz bounds: compared
 * with a date, Postgres cannot estimate the rows and plans the audit report as if one row
 * matched (S6-3: 13 s on 1.3 million events; under a millisecond with typed bounds).
 */
const between = (f: ReportFilters, col: string, kind: 'date' | 'moment' = 'date') => {
  const parts = [sql`true`];
  const cast = kind === 'moment' ? sql`::timestamptz` : sql``;
  if (f.from) parts.push(sql`${sql.raw(col)} >= ${f.from}::date${cast}`);
  if (f.to) parts.push(sql`${sql.raw(col)} < (${f.to}::date + 1)${cast}`);
  return sql.join(parts, sql` AND `);
};

interface Query {
  /** FROM ... WHERE ... (no SELECT, ORDER BY or LIMIT). */
  body: ReturnType<typeof sql>;
  select: ReturnType<typeof sql>;
  orderBy: ReturnType<typeof sql>;
  /**
   * The body ends in GROUP BY, so every row costs the whole pass anyway: the total is read
   * off the same pass (count(*) OVER ()) instead of a second one (S6-3, utilisation).
   */
  grouped?: boolean;
}

const PERIOD_DAYS = (f: ReportFilters) => {
  const from = f.from ?? new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
  const to = f.to ?? new Date().toISOString().slice(0, 10);
  return { from, to };
};

interface Report extends ReportDefinition {
  query: (f: ReportFilters) => Query;
}

const ALL_REPORTS: Report[] = [
  {
    slug: 'kit-register',
    title: 'Item register',
    section: 'kit',
    about: 'Every item on the register with its depot, kind, location and status.',
    filters: ['site', 'kind', 'status'],
    statuses: ['available', 'out', 'in_transit', 'quarantined', 'missing', 'retired'].map((s) => ({
      value: s,
      label: s.replace('_', ' '),
    })),
    columns: [
      { key: 'asset_number', label: 'Asset number', kind: 'code' },
      { key: 'kind_name', label: 'Kind' },
      { key: 'site_code', label: 'Depot', kind: 'code' },
      { key: 'location_code', label: 'Location', kind: 'code' },
      { key: 'status', label: 'Status', kind: 'status' },
      { key: 'make', label: 'Make' },
      { key: 'model', label: 'Model' },
      { key: 'serial_number', label: 'Serial', kind: 'code' },
      { key: 'purchase_date', label: 'Bought', kind: 'date' },
    ],
    query: (f) => ({
      select: sql`asset_number, kind_name, site_code, location_code, status, make, model, serial_number, purchase_date`,
      body: sql`FROM reporting.items WHERE ${site(f)} AND ${kind(f)} AND ${f.status ? sql`status = ${f.status}` : sql`true`}`,
      orderBy: sql`site_code, asset_number`,
    }),
  },
  {
    slug: 'hired-in',
    title: 'Hired-in kit',
    section: 'kit',
    about: 'Kit hired from another company, who from, and when it is due off hire.',
    filters: ['site', 'kind'],
    columns: [
      { key: 'asset_number', label: 'Asset number', kind: 'code' },
      { key: 'kind_name', label: 'Kind' },
      { key: 'site_code', label: 'Depot', kind: 'code' },
      { key: 'hire_company', label: 'Hired from' },
      { key: 'off_hire_date', label: 'Off hire', kind: 'date' },
      { key: 'status', label: 'Status', kind: 'status' },
      { key: 'location_code', label: 'Location', kind: 'code' },
    ],
    query: (f) => ({
      select: sql`asset_number, kind_name, site_code, hire_company, off_hire_date, status, location_code`,
      body: sql`FROM reporting.items WHERE ownership = 'hired_in' AND status <> 'retired' AND ${site(f)} AND ${kind(f)}`,
      orderBy: sql`off_hire_date NULLS LAST, asset_number`,
    }),
  },
  {
    slug: 'utilisation',
    title: 'Utilisation',
    section: 'kit',
    about:
      'Days each item, or each kind, was out over the period (the last 90 days unless you choose dates).',
    filters: ['site', 'kind', 'from', 'to', 'group'],
    groups: [
      { value: 'item', label: 'By item' },
      { value: 'kind', label: 'By kind' },
    ],
    columns: [
      { key: 'asset_number', label: 'Asset number', kind: 'code' },
      { key: 'kind_name', label: 'Kind' },
      { key: 'site_code', label: 'Depot', kind: 'code' },
      { key: 'spells', label: 'Times out', kind: 'num' },
      { key: 'days_out', label: 'Days out', kind: 'num' },
      { key: 'share', label: '% of period', kind: 'num' },
    ],
    query: (f) => {
      const { from, to } = PERIOD_DAYS(f);
      const start = sql`${from}::date::timestamptz`;
      const end = sql`(${to}::date + 1)::timestamptz`;
      const overlap = sql`greatest(0, extract(epoch FROM (least(coalesce(out_until, now()), ${end}) - greatest(out_from, ${start}))) / 86400.0)`;
      const byKind = f.group === 'kind';
      return {
        select: byKind
          ? sql`'' AS asset_number, kind_name, site_code, count(*)::int AS spells, round(sum(${overlap})::numeric, 1) AS days_out,
                round((100 * sum(${overlap}) / (count(DISTINCT asset_number) * (${to}::date - ${from}::date + 1)))::numeric, 0) AS share`
          : sql`asset_number, kind_name, site_code, count(*)::int AS spells, round(sum(${overlap})::numeric, 1) AS days_out,
                round((100 * sum(${overlap}) / (${to}::date - ${from}::date + 1))::numeric, 0) AS share`,
        body: sql`FROM reporting.item_days_out
                  WHERE out_from < ${end} AND coalesce(out_until, now()) > ${start} AND ${site(f)} AND ${kind(f)}
                  GROUP BY ${byKind ? sql`kind_name, site_code` : sql`asset_number, kind_name, site_code`}`,
        orderBy: sql`days_out DESC, ${byKind ? sql`kind_name` : sql`asset_number`}`,
        grouped: true,
      };
    },
  },
  {
    slug: 'movements-out',
    title: 'Out and overdue',
    section: 'movements',
    about: 'What is out now, by person, van or job site, with what is overdue.',
    filters: ['site', 'kind', 'group'],
    groups: [
      { value: 'person', label: 'By person' },
      { value: 'van', label: 'By van' },
      { value: 'site', label: 'By job site' },
    ],
    columns: [
      { key: 'holder', label: 'With' },
      { key: 'asset_number', label: 'Asset number', kind: 'code' },
      { key: 'kind_name', label: 'Kind' },
      { key: 'site_code', label: 'Depot', kind: 'code' },
      { key: 'checked_out', label: 'Out since', kind: 'moment' },
      { key: 'due_back_on', label: 'Due back', kind: 'date' },
      { key: 'overdue', label: 'Overdue', kind: 'status' },
    ],
    query: (f) => {
      const g = f.group ?? 'person';
      // Each item that is out, with its latest movement (the check-out that put it out) found
      // through the item index: never a sort of every movement (S6-3, 17 s at 500,000 rows).
      const holder = g === 'person' ? sql`u.display_name` : sql`m.to_location_code`;
      const where =
        g === 'person'
          ? sql`m.to_user_id IS NOT NULL`
          : g === 'van'
            ? sql`m.to_location_code IS NOT NULL AND l.kind = 'van'`
            : sql`m.to_location_code IS NOT NULL AND l.kind = 'site'`;
      return {
        select: sql`${holder} AS holder, m.asset_number, i.kind_name, m.site_code, m.occurred_at AS checked_out, m.due_back_on,
                    CASE WHEN m.due_back_on < current_date THEN 'overdue' ELSE '' END AS overdue`,
        body: sql`FROM reporting.items i
                  JOIN LATERAL (SELECT mm.* FROM reporting.movements mm WHERE mm.item_id = i.item_id
                                 ORDER BY mm.occurred_at DESC LIMIT 1) m ON true
                  LEFT JOIN core.users u ON u.id = m.to_user_id
                  LEFT JOIN reporting.locations l ON l.location_code = m.to_location_code AND l.site_code = m.site_code
                  WHERE i.status = 'out' AND m.movement_type = 'check_out' AND ${where} AND ${site(f, 'i.site_code')} AND ${kind(f, 'i.kind_name')}`,
        orderBy: sql`(m.due_back_on < current_date) DESC, holder, m.asset_number`,
      };
    },
  },
  {
    slug: 'missing-found',
    title: 'Missing and found',
    section: 'movements',
    about: 'Every missing report and every find, with who recorded it.',
    filters: ['site', 'kind', 'from', 'to'],
    dateField: 'occurred_at',
    columns: [
      { key: 'occurred_at', label: 'When', kind: 'moment' },
      { key: 'movement_type', label: 'What', kind: 'status' },
      { key: 'asset_number', label: 'Asset number', kind: 'code' },
      { key: 'kind_name', label: 'Kind' },
      { key: 'site_code', label: 'Depot', kind: 'code' },
      { key: 'recorded_by', label: 'Recorded by' },
      { key: 'note', label: 'Note' },
    ],
    query: (f) => ({
      select: sql`m.occurred_at, m.movement_type, m.asset_number, i.kind_name, m.site_code, u.display_name AS recorded_by, m.note`,
      body: sql`FROM reporting.movements m
                JOIN reporting.items i ON i.asset_number = m.asset_number AND i.site_code = m.site_code
                LEFT JOIN core.users u ON u.id = m.recorded_by
                WHERE m.movement_type IN ('missing', 'found') AND ${site(f, 'm.site_code')} AND ${kind(f, 'i.kind_name')} AND ${between(f, 'm.occurred_at', 'moment')}`,
      orderBy: sql`m.occurred_at DESC`,
    }),
  },
  {
    slug: 'transfers',
    title: 'Transfers',
    section: 'movements',
    about: 'Kit sent between depots and whether it arrived.',
    filters: ['site', 'from', 'to', 'status'],
    statuses: [
      { value: 'in_transit', label: 'In transit' },
      { value: 'received', label: 'Received' },
      { value: 'cancelled', label: 'Cancelled' },
    ],
    dateField: 'sent_at',
    columns: [
      { key: 'sent_at', label: 'Sent', kind: 'moment' },
      { key: 'asset_number', label: 'Asset number', kind: 'code' },
      { key: 'kind_name', label: 'Kind' },
      { key: 'from_site_code', label: 'From', kind: 'code' },
      { key: 'to_site_code', label: 'To', kind: 'code' },
      { key: 'carrier', label: 'Carrier' },
      { key: 'expected_on', label: 'Expected', kind: 'date' },
      { key: 'status', label: 'Status', kind: 'status' },
      { key: 'closed_at', label: 'Closed', kind: 'moment' },
    ],
    query: (f) => ({
      select: sql`sent_at, asset_number, kind_name, from_site_code, to_site_code, carrier, expected_on, status, closed_at`,
      body: sql`FROM reporting.transfers
                WHERE ${f.siteCodes ? sql`(from_site_code = ANY (${[...f.siteCodes]}) OR to_site_code = ANY (${[...f.siteCodes]}))` : sql`true`}
                  AND ${f.status ? sql`status = ${f.status}` : sql`true`} AND ${between(f, 'sent_at', 'moment')}`,
      orderBy: sql`sent_at DESC`,
    }),
  },
  {
    slug: 'inspections-due',
    title: 'Inspections due and overdue',
    section: 'safe',
    about: 'Every scheduled inspection with its due date, by kind and depot; overdue first.',
    filters: ['site', 'kind', 'from', 'to'],
    dateField: 'due_on',
    columns: [
      { key: 'due_on', label: 'Due', kind: 'date' },
      { key: 'state', label: 'State', kind: 'status' },
      { key: 'asset_number', label: 'Asset number', kind: 'code' },
      { key: 'kind_name', label: 'Kind' },
      { key: 'site_code', label: 'Depot', kind: 'code' },
      { key: 'title', label: 'Inspection' },
      { key: 'rule_type', label: 'Type', kind: 'status' },
      { key: 'last_inspected_on', label: 'Last recorded', kind: 'date' },
    ],
    query: (f) => ({
      select: sql`due_on, CASE WHEN due_on < current_date THEN 'overdue' WHEN due_on <= current_date + 30 THEN 'due soon' ELSE 'in date' END AS state,
                  asset_number, kind_name, site_code, title, rule_type, last_inspected_on`,
      body: sql`FROM reporting.inspection_schedules WHERE active AND ${site(f)} AND ${kind(f)} AND ${between(f, 'due_on')}`,
      orderBy: sql`due_on, asset_number`,
    }),
  },
  {
    slug: 'quarantined',
    title: 'Quarantined kit',
    section: 'safe',
    about: 'Kit quarantined now, with the defect and how long it has waited.',
    filters: ['site', 'kind'],
    columns: [
      { key: 'opened_at', label: 'Since', kind: 'moment' },
      { key: 'days', label: 'Days', kind: 'num' },
      { key: 'asset_number', label: 'Asset number', kind: 'code' },
      { key: 'kind_name', label: 'Kind' },
      { key: 'site_code', label: 'Depot', kind: 'code' },
      { key: 'defect_notes', label: 'Defect' },
    ],
    query: (f) => ({
      select: sql`q.opened_at, (current_date - q.opened_at::date)::int AS days, q.asset_number, i.kind_name, q.site_code, q.defect_notes`,
      body: sql`FROM reporting.quarantines q JOIN reporting.items i ON i.asset_number = q.asset_number AND i.site_code = q.site_code
                WHERE q.cleared_at IS NULL AND ${site(f, 'q.site_code')} AND ${kind(f, 'i.kind_name')}`,
      orderBy: sql`q.opened_at`,
    }),
  },
  {
    slug: 'certificates',
    title: 'Certificates expiring and expired',
    section: 'safe',
    about: 'Current certificates with an expiry date, soonest first; expired ones at the top.',
    filters: ['site', 'kind', 'from', 'to'],
    dateField: 'expires_on',
    columns: [
      { key: 'expires_on', label: 'Expires', kind: 'date' },
      { key: 'state', label: 'State', kind: 'status' },
      { key: 'asset_number', label: 'Asset number', kind: 'code' },
      { key: 'kind_name', label: 'Kind' },
      { key: 'site_code', label: 'Depot', kind: 'code' },
      { key: 'title', label: 'Certificate' },
      { key: 'issuer', label: 'Issuer' },
      { key: 'issued_on', label: 'Issued', kind: 'date' },
    ],
    query: (f) => ({
      select: sql`c.expires_on, CASE WHEN c.expires_on < current_date THEN 'expired' WHEN c.expires_on <= current_date + 30 THEN 'expiring' ELSE 'in date' END AS state,
                  c.asset_number, i.kind_name, c.site_code, c.title, c.issuer, c.issued_on`,
      body: sql`FROM reporting.certificates c JOIN reporting.items i ON i.asset_number = c.asset_number AND i.site_code = c.site_code
                WHERE c.current AND c.expires_on IS NOT NULL AND i.status <> 'retired' AND ${site(f, 'c.site_code')} AND ${kind(f, 'i.kind_name')} AND ${between(f, 'c.expires_on')}`,
      orderBy: sql`c.expires_on, c.asset_number`,
    }),
  },
  {
    slug: 'pre-use-failures',
    title: 'Pre-use check failures',
    section: 'safe',
    about: 'Pre-use checks at check-out that found a problem, with the defect.',
    filters: ['site', 'kind', 'from', 'to'],
    dateField: 'inspected_on',
    columns: [
      { key: 'inspected_on', label: 'Date', kind: 'date' },
      { key: 'asset_number', label: 'Asset number', kind: 'code' },
      { key: 'kind_name', label: 'Kind' },
      { key: 'site_code', label: 'Depot', kind: 'code' },
      { key: 'inspector', label: 'Checked by' },
      { key: 'defect_notes', label: 'Defect' },
    ],
    query: (f) => ({
      select: sql`r.inspected_on, r.asset_number, i.kind_name, r.site_code, coalesce(u.display_name, r.inspector_name) AS inspector, r.defect_notes`,
      body: sql`FROM reporting.inspections r JOIN reporting.items i ON i.asset_number = r.asset_number AND i.site_code = r.site_code
                LEFT JOIN core.users u ON u.id = r.inspector_user_id
                WHERE r.rule_type = 'pre_use' AND r.result = 'failed' AND ${site(f, 'r.site_code')} AND ${kind(f, 'i.kind_name')} AND ${between(f, 'r.inspected_on')}`,
      orderBy: sql`r.inspected_on DESC, r.recorded_at DESC`,
    }),
  },
  {
    slug: 'stocktake-differences',
    title: 'Stocktake differences',
    section: 'stocktakes',
    about: 'Every item not found, or found where it was not expected, and what was decided.',
    filters: ['site', 'kind', 'from', 'to'],
    dateField: 'closed_at',
    columns: [
      { key: 'closed_at', label: 'Stocktake closed', kind: 'moment' },
      { key: 'location_code', label: 'Location', kind: 'code' },
      { key: 'site_code', label: 'Depot', kind: 'code' },
      { key: 'asset_number', label: 'Asset number', kind: 'code' },
      { key: 'kind_name', label: 'Kind' },
      { key: 'outcome', label: 'Outcome', kind: 'status' },
      { key: 'decision', label: 'Decision', kind: 'status' },
      { key: 'reason', label: 'Note' },
    ],
    query: (f) => ({
      select: sql`closed_at, location_code, site_code, asset_number, kind_name, outcome, decision, reason`,
      body: sql`FROM reporting.stocktake_lines
                WHERE outcome IN ('not_found', 'unexpected') AND ${site(f)} AND ${kind(f)} AND ${between(f, 'coalesce(closed_at, started_at)', 'moment')}`,
      orderBy: sql`closed_at DESC NULLS FIRST, location_code, asset_number`,
    }),
  },
  {
    slug: 'last-counted',
    title: 'Last counted',
    section: 'stocktakes',
    about: 'Each store, van, yard and job site with when it was last counted; never counted first.',
    filters: ['site'],
    columns: [
      { key: 'location_code', label: 'Location', kind: 'code' },
      { key: 'location_name', label: 'Name' },
      { key: 'kind', label: 'Kind', kind: 'status' },
      { key: 'site_code', label: 'Depot', kind: 'code' },
      { key: 'items_here', label: 'Items', kind: 'num' },
      { key: 'last_counted_at', label: 'Last counted', kind: 'moment' },
    ],
    query: (f) => ({
      select: sql`location_code, location_name, kind, site_code, items_here, last_counted_at`,
      body: sql`FROM reporting.location_counts WHERE ${site(f)}`,
      orderBy: sql`last_counted_at NULLS FIRST, site_code, location_code`,
    }),
  },
  {
    slug: 'audit',
    title: 'Audit log',
    section: 'audit',
    about:
      'Who did what to which record, and when. The before and after of each change is on the Audit log screen.',
    filters: ['site', 'from', 'to'],
    dateField: 'created_at',
    columns: [
      { key: 'created_at', label: 'When', kind: 'moment' },
      { key: 'actor_name', label: 'Who' },
      { key: 'action', label: 'What', kind: 'code' },
      { key: 'entity_type', label: 'Record type', kind: 'code' },
      { key: 'entity_id', label: 'Record', kind: 'code' },
      { key: 'site_code', label: 'Depot', kind: 'code' },
    ],
    query: (f) => ({
      select: sql`created_at, actor_name, action, entity_type, entity_id, site_code`,
      body: sql`FROM reporting.audit_events WHERE ${f.siteCodes ? sql`(site_code IS NULL OR site_code = ANY (${[...f.siteCodes]}))` : sql`true`} AND ${between(f, 'created_at', 'moment')}`,
      orderBy: sql`created_at DESC`,
    }),
  },
];

export const REPORTS: readonly ReportDefinition[] = ALL_REPORTS.map(({ query: _q, ...def }) => def);

export function reportDefinition(slug: string): ReportDefinition | null {
  return REPORTS.find((r) => r.slug === slug) ?? null;
}

function report(slug: string): Report {
  const r = REPORTS_BY_SLUG.get(slug);
  if (!r) throw new NotFoundError('Report not found.');
  return r;
}
const REPORTS_BY_SLUG = new Map(ALL_REPORTS.map((r) => [r.slug, r]));

export function checkFilters(f: ReportFilters): void {
  const fields: Record<string, string> = {};
  if (f.from && !realDate(f.from)) fields.from = 'Enter the date as day, month and year.';
  if (f.to && !realDate(f.to)) fields.to = 'Enter the date as day, month and year.';
  if (f.from && f.to && f.from > f.to) fields.to = 'The end date is before the start.';
  if (Object.keys(fields).length) throw new ValidationError('Check the dates.', fields);
}

export interface ReportPage {
  definition: ReportDefinition;
  rows: Row[];
  total: number;
  /** More than REPORT_COUNT_CAP rows: total is the cap, not the count. */
  capped: boolean;
  page: number;
  pageSize: number;
  /** Server time for the two queries, in milliseconds, for the timings note. */
  ms: number;
}

/** One page of a report, sorted, with its total. Needs reports.view. */
export async function runReport(
  db: Db,
  actor: ActorContext,
  slug: string,
  filters: ReportFilters,
  page = 1,
  pageSize = REPORT_PAGE_SIZE,
): Promise<ReportPage> {
  requirePermission(actor, 'reports.view');
  const r = report(slug);
  checkFilters(filters);
  const q = r.query(filters);
  const started = performance.now();
  const { rows, total, capped } = await withScope(
    db,
    { ...scopeOf(actor), readOnly: true },
    async (tx) => {
      // The page first. A grouped report carries its total on the same pass; a report whose
      // first page is short needs no count at all; the rest count up to the cap.
      const withTotal = q.grouped ? sql`, count(*) OVER ()::int AS __total` : sql``;
      const data =
        await sql<Row>`SELECT ${q.select}${withTotal} ${q.body} ORDER BY ${q.orderBy} LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`.execute(
          tx,
        );
      let n: number | null = null;
      if (q.grouped && data.rows.length) {
        n = Number(data.rows[0]!.__total);
        for (const row of data.rows) delete row.__total;
      } else if (page === 1 && data.rows.length < pageSize) {
        n = data.rows.length;
      }
      if (n === null) {
        const count = await sql<{
          n: number;
        }>`SELECT count(*)::int AS n FROM (SELECT 1 ${q.body} LIMIT ${REPORT_COUNT_CAP + 1}) c`.execute(
          tx,
        );
        n = count.rows[0]?.n ?? 0;
      }
      return {
        rows: data.rows,
        total: Math.min(n, REPORT_COUNT_CAP),
        capped: n > REPORT_COUNT_CAP,
      };
    },
  );
  const definition: ReportDefinition = {
    slug: r.slug,
    title: r.title,
    section: r.section,
    about: r.about,
    filters: r.filters,
    groups: r.groups,
    statuses: r.statuses,
    columns: r.columns,
    dateField: r.dateField,
  };
  return {
    definition,
    rows,
    total,
    capped,
    page,
    pageSize,
    ms: Math.round(performance.now() - started),
  };
}

function cell(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return String(v);
  return JSON.stringify(v);
}

/**
 * The whole report as CSV, a page at a time (formula-safe), after an audit event saying who
 * exported what with which filters. Needs reports.view.
 */
export async function* reportCsv(
  db: Db,
  actor: ActorContext,
  slug: string,
  filters: ReportFilters,
): AsyncGenerator<string> {
  requirePermission(actor, 'reports.view');
  const r = report(slug);
  checkFilters(filters);
  const q = r.query(filters);
  await withScope(db, scopeOf(actor), (tx) =>
    tx
      .insertInto('audit.audit_events')
      .values({
        created_by: actor.userId,
        action: 'reports.export',
        entity_type: `reporting.${slug.replace(/-/g, '_')}`,
        entity_id: null,
        site_id: null,
        after: JSON.stringify({ report: slug, filters }),
      })
      .execute(),
  );
  yield toReportCsv([r.columns.map((c) => c.label)]);
  const PAGE = 1000;
  for (let offset = 0; offset < REPORT_EXPORT_LIMIT; offset += PAGE) {
    const { rows } = await withScope(db, { ...scopeOf(actor), readOnly: true }, (tx) =>
      sql<Row>`SELECT ${q.select} ${q.body} ORDER BY ${q.orderBy} LIMIT ${PAGE} OFFSET ${offset}`.execute(
        tx,
      ),
    );
    if (!rows.length) break;
    const text = toReportCsv(rows.map((row) => r.columns.map((c) => cell(row[c.key]))));
    // toReportCsv repeats nothing: the header went first, so drop the one it adds for empty input.
    yield text;
    if (rows.length < PAGE) break;
  }
}

/** Depot codes for the ids the caller chose, within what they may see. */
export async function siteCodesFor(
  db: Db,
  actor: ActorContext,
  siteIds: readonly string[] | null,
): Promise<string[] | null> {
  if (!siteIds) return null;
  const wanted = actor.siteIds.filter((id) => siteIds.includes(id));
  if (!wanted.length) return [];
  return withScope(db, { ...scopeOf(actor), readOnly: true }, async (tx) =>
    (await tx.selectFrom('core.sites').select('code').where('id', 'in', wanted).execute()).map(
      (s) => s.code,
    ),
  );
}

/** Kind names for the kind filter: the organisation's kinds, live first. */
export async function reportKinds(db: Db, actor: ActorContext): Promise<string[]> {
  requirePermission(actor, 'reports.view');
  return withScope(db, { ...scopeOf(actor), readOnly: true }, async (tx) =>
    (
      await tx
        .selectFrom('register.kinds')
        .select('name')
        .orderBy('active', 'desc')
        .orderBy('name')
        .execute()
    ).map((k) => k.name),
  );
}

/** Helper for tests and the timings script: every report's slug. */
export const REPORT_SLUGS: readonly string[] = ALL_REPORTS.map((r) => r.slug);

export function emptyFilters(): ReportFilters {
  return { siteCodes: null, kind: null, from: null, to: null, group: null, status: null };
}

export type { Tx as ReportTx };
