import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Download } from 'lucide-react';
import {
  can,
  listSavedViews,
  REPORT_EXPORT_LIMIT,
  reportDefinition,
  reportKinds,
  runReport,
  siteCodesFor,
  type ReportColumn,
  type ReportFilters,
  ValidationError,
} from '@northkit/core';
import { StatusPill } from '@/components/badges';
import { FilterTokens } from '@/components/filter-tokens';
import { PrintButton } from '@/components/print-button';
import { ReportViews } from '@/components/report-views';
import { EmptyState } from '@/components/states';
import { DensityToggle } from '@/components/ui/density-toggle';
import { n, ukDay, ukMoment } from '@/lib/format';
import { firstValues, hrefWith, type Chip, type Params } from '@/lib/list-filters';
import { db } from '@/lib/server/db';
import { requirePermission, siteSelection } from '@/lib/server/session';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const def = reportDefinition((await params).slug);
  return { title: def ? def.title : 'Report' };
}

const KEYS = ['kind', 'from', 'to', 'group', 'status', 'q'] as const;

function filtersFrom(params: Params): Omit<ReportFilters, 'siteCodes'> {
  return {
    kind: params.kind?.trim() || null,
    from: params.from?.trim() || null,
    to: params.to?.trim() || null,
    group: params.group?.trim() || null,
    status: params.status?.trim() || null,
  };
}

/** A report value as text: views give strings, numbers, booleans and dates; anything else is shown as JSON. */
function asText(v: unknown): string {
  if (v instanceof Date) return v.toISOString();
  if (
    typeof v === 'string' ||
    typeof v === 'number' ||
    typeof v === 'boolean' ||
    typeof v === 'bigint'
  )
    return String(v);
  return JSON.stringify(v);
}

function cell(v: unknown, col: ReportColumn) {
  if (v === null || v === undefined || v === '') return <span className="muted">—</span>;
  switch (col.kind) {
    case 'code':
      return <span className="code">{asText(v)}</span>;
    case 'num':
      return <span className="num">{typeof v === 'number' ? n(v) : asText(v)}</span>;
    case 'date':
      return (
        <span className="num">
          {ukDay(v instanceof Date ? v.toISOString().slice(0, 10) : asText(v))}
        </span>
      );
    case 'moment':
      return <span className="num">{ukMoment(v instanceof Date ? v : new Date(asText(v)))}</span>;
    case 'status': {
      const word = asText(v).replace(/_/g, ' ');
      const tone = /overdue|expired|failed|missing|quarantin|not found|critical/.test(word)
        ? 'danger'
        : /soon|expiring|unexpected|in transit|out/.test(word)
          ? 'warning'
          : /passed|found|received|in date|available|in store/.test(word)
            ? 'success'
            : 'neutral';
      return <StatusPill label={word.charAt(0).toUpperCase() + word.slice(1)} tone={tone} />;
    }
    default:
      return asText(v);
  }
}

/**
 * One report (S5-2): its filters as a form and as tokens, the saved views for it, the page of
 * rows sorted as the report defines, the CSV of the same filters, and a print layout. The
 * server time for the page is shown in the foot so a slow report is seen, not guessed.
 */
export default async function ReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const def = reportDefinition(slug);
  if (!def) notFound();
  const session = await requirePermission('reports.view');
  const p = firstValues(await searchParams);
  const selection = await siteSelection();
  const siteIds = selection.current ? [selection.current.id] : null;
  const page = Math.max(1, Number(p.page) || 1);
  const path = `/reports/${slug}`;
  const base: Params = Object.fromEntries(KEYS.map((k) => [k, p[k]]));
  const here = (changes: Params) => hrefWith(path, base, changes);

  const [siteCodes, kinds, views] = await Promise.all([
    siteCodesFor(db(), session.actor, siteIds),
    def.filters.includes('kind') ? reportKinds(db(), session.actor) : Promise.resolve([]),
    listSavedViews(db(), session.actor, path),
  ]);
  const filters: ReportFilters = { ...filtersFrom(p), siteCodes };
  let result: Awaited<ReturnType<typeof runReport>> | null = null;
  let problem: ValidationError | null = null;
  try {
    result = await runReport(db(), session.actor, slug, filters, page);
  } catch (error) {
    if (error instanceof ValidationError) problem = error;
    else throw error;
  }

  const chips: Chip[] = [];
  if (filters.kind)
    chips.push({
      label: `Kind: ${filters.kind}`,
      removeHref: here({ kind: undefined, page: undefined }),
    });
  if (filters.from)
    chips.push({
      label: `From: ${ukDay(filters.from)}`,
      removeHref: here({ from: undefined, page: undefined }),
    });
  if (filters.to)
    chips.push({
      label: `To: ${ukDay(filters.to)}`,
      removeHref: here({ to: undefined, page: undefined }),
    });
  if (filters.group && def.groups)
    chips.push({
      label: `Grouped: ${def.groups.find((g) => g.value === filters.group)?.label ?? filters.group}`,
      removeHref: here({ group: undefined, page: undefined }),
    });
  if (filters.status && def.statuses)
    chips.push({
      label: `Status: ${def.statuses.find((g) => g.value === filters.status)?.label ?? filters.status}`,
      removeHref: here({ status: undefined, page: undefined }),
    });
  const query = new URLSearchParams(
    Object.entries(base).filter((e): e is [string, string] => Boolean(e[1])),
  ).toString();
  const pages = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;

  return (
    <>
      <p className="breadcrumbs">
        <Link href="/reports">Reports</Link>
      </p>
      <div className="page-head">
        <div className="page-head-text">
          <p className="page-head-meta">
            Reports ·{' '}
            {def.section === 'safe'
              ? 'Safe to use'
              : def.section.charAt(0).toUpperCase() + def.section.slice(1)}
            {selection.current ? ` · ${selection.current.code}` : ''}
          </p>
          <h1>{def.title}</h1>
          <p>{def.about}</p>
        </div>
        <div className="page-head-actions print-hide">
          <a className="button" href={`${path}/export${query ? `?${query}` : ''}`}>
            <Download size={16} className="icon" aria-hidden="true" />
            Download as CSV
          </a>
          <PrintButton />
        </div>
      </div>

      <form className="filter-bar print-hide" action={path} method="get" role="search">
        {def.filters.includes('kind') ? (
          <div className="field">
            <label htmlFor="kind">Kind</label>
            <select id="kind" name="kind" defaultValue={filters.kind ?? ''}>
              <option value="">Every kind</option>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {def.filters.includes('from') ? (
          <div className="field">
            <label htmlFor="from">From</label>
            <input id="from" name="from" type="date" defaultValue={filters.from ?? ''} />
            {problem?.fields.from ? <p className="field-error">{problem.fields.from}</p> : null}
          </div>
        ) : null}
        {def.filters.includes('to') ? (
          <div className="field">
            <label htmlFor="to">To</label>
            <input id="to" name="to" type="date" defaultValue={filters.to ?? ''} />
            {problem?.fields.to ? <p className="field-error">{problem.fields.to}</p> : null}
          </div>
        ) : null}
        {def.groups ? (
          <div className="field">
            <label htmlFor="group">Group</label>
            <select id="group" name="group" defaultValue={filters.group ?? def.groups[0]!.value}>
              {def.groups.map((g) => (
                <option key={g.value} value={g.value}>
                  {g.label}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {def.statuses ? (
          <div className="field">
            <label htmlFor="status">Status</label>
            <select id="status" name="status" defaultValue={filters.status ?? ''}>
              <option value="">Any</option>
              {def.statuses.map((g) => (
                <option key={g.value} value={g.value}>
                  {g.label.charAt(0).toUpperCase() + g.label.slice(1)}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="field field-submit">
          <button type="submit" className="button">
            Apply
          </button>
        </div>
      </form>

      <div className="print-hide">
        <FilterTokens chips={chips} />
        <ReportViews
          listPath={path}
          query={query}
          views={views}
          canShare={can(session.actor, 'reports.create')}
        />
      </div>

      <section className="table-card" id="report-card" aria-labelledby="report-heading">
        <div className="table-toolbar print-hide">
          <h2 id="report-heading" className="table-title">
            {result
              ? result.capped
                ? `${n(result.total)}+ rows: narrow the filters, or export up to ${n(REPORT_EXPORT_LIMIT)}`
                : `${n(result.total)} ${result.total === 1 ? 'row' : 'rows'}`
              : 'Check the filters'}
          </h2>
          <span className="grow" />
          <DensityToggle targetId="report-card" />
        </div>
        {problem ? (
          <EmptyState title="Check the dates">
            <p>{problem.message}</p>
          </EmptyState>
        ) : result && result.rows.length === 0 ? (
          <EmptyState title="Nothing matches these filters" picture="no-results">
            <p>
              Widen the dates or clear a filter. A report with no rows is a true answer: nothing was
              recorded.
            </p>
          </EmptyState>
        ) : result ? (
          <div className="table-wrap" role="region" aria-label={def.title} tabIndex={0}>
            <table className="table table-cards report-table">
              <thead>
                <tr>
                  {def.columns.map((c) => (
                    <th key={c.key} scope="col" className={c.kind === 'num' ? 'num' : undefined}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row, i) => (
                  <tr key={i}>
                    {def.columns.map((c, j) => (
                      <td
                        key={c.key}
                        data-label={c.label}
                        className={
                          `${j === 0 ? 'cell-first ' : ''}${c.kind === 'num' ? 'num' : ''}`.trim() ||
                          undefined
                        }
                      >
                        {cell(row[c.key], c)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {result ? (
          <div className="table-foot">
            <p className="muted small">
              Page {n(result.page)} of {n(pages)} · {n(result.ms)} ms server time
              {selection.current ? ` · ${selection.current.code}` : ' · every depot you can see'} ·
              figures as recorded, in the depot’s time zone.
            </p>
            {pages > 1 ? (
              <nav className="pager print-hide" aria-label="Pages">
                {result.page > 1 ? (
                  <Link className="button" href={here({ page: String(result.page - 1) })}>
                    Previous
                  </Link>
                ) : null}
                {result.page < pages ? (
                  <Link className="button" href={here({ page: String(result.page + 1) })}>
                    Next
                  </Link>
                ) : null}
              </nav>
            ) : null}
          </div>
        ) : null}
      </section>
    </>
  );
}
