import type { Metadata } from 'next';
import Link from 'next/link';
import { ClipboardCheck, Download, FileCheck2, Search, ShieldAlert } from 'lucide-react';
import {
  can,
  inspectionFigures,
  listDue,
  listExpiredCertificates,
  listQuarantined,
  type ExpiredCertificateRow,
  RULE_LABELS,
  RULE_TYPES,
  type DueRow,
  type QuarantinedRow,
  type RuleType,
} from '@northkit/core';
import { ItemStatusPill, StatusPill } from '@/components/badges';
import { FilterTokens } from '@/components/filter-tokens';
import { EmptyState } from '@/components/states';
import { SummaryStrip } from '@/components/summary-strip';
import { Tabs } from '@/components/tabs';
import { TimeChip } from '@/components/time-chip';
import { CardHead, Person } from '@/components/ui/primitives';
import { DensityToggle } from '@/components/ui/density-toggle';
import { KindChip } from '@/components/ui/kind-icon';
import { n, plural, ukDay, ukMoment } from '@/lib/format';
import { firstValues, hrefWith } from '@/lib/list-filters';
import { db } from '@/lib/server/db';
import {
  dueQueryFrom,
  inspectionChips,
  TAB_LABELS,
  TABS,
  tabFrom,
} from '@/lib/server/inspection-params';
import { requirePermission, siteSelection } from '@/lib/server/session';

export const metadata: Metadata = { title: 'Inspections' };

const TYPE_LABELS: Record<RuleType, string> = { ...RULE_LABELS, other: 'Other inspection' };
const SCHEDULED_TYPES = RULE_TYPES.filter((t) => t !== 'pre_use');

/** The schedule state as a pill: colour plus word, never colour alone. */
function StatePill({ state }: { state: DueRow['state'] }) {
  if (state === 'overdue') return <StatusPill label="Overdue" tone="danger" />;
  if (state === 'due_soon') return <StatusPill label="Due soon" tone="warning" />;
  return <StatusPill label="In date" tone="success" />;
}

/**
 * Inspections (S4, IN-3, IN-4, A13): what is due this month, overdue, due in the next
 * 30 days, what is quarantined, and every schedule, for the depots in the site filter.
 * One table; the row action records the result (Kit Manager and Administrator). The
 * CSV is the list as shown. NorthKit lists what is due and what people recorded; it never
 * says an item is compliant.
 */
export default async function InspectionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission('inspections.view');
  const params = firstValues(await searchParams);
  const tab = tabFrom(params.tab);
  const selection = await siteSelection();
  const siteIds = selection.current ? [selection.current.id] : null;
  const now = new Date();
  const canRecord = can(session.actor, 'inspections.edit');
  const query = { ...dueQueryFrom(params), siteIds };
  const [figures, due, quarantined, expired] = await Promise.all([
    inspectionFigures(db(), session.actor, siteIds, now),
    tab === 'quarantined' || tab === 'certificates'
      ? null
      : listDue(db(), session.actor, query, now),
    tab === 'quarantined' ? listQuarantined(db(), session.actor, { siteIds }) : null,
    tab === 'certificates'
      ? listExpiredCertificates(
          db(),
          session.actor,
          { siteIds, page: Math.max(1, Number(params.page) || 1) },
          now,
        )
      : null,
  ]);
  const chips = inspectionChips(params, TYPE_LABELS);
  const here = (changes: Record<string, string | undefined>) =>
    hrefWith('/inspections', { tab: params.tab, type: params.type, q: params.q }, changes);
  const counts: Record<string, number | undefined> = {
    month: figures?.dueThisMonth,
    overdue: figures?.overdue,
    soon: figures?.dueSoon,
    quarantined: figures?.quarantined,
    certificates: figures?.certificatesExpired,
  };
  const total = due ? due.total : expired ? expired.total : (quarantined?.length ?? 0);

  return (
    <>
      <div className="page-head">
        <div className="page-head-text">
          <p className="page-head-meta">Safe to use</p>
          <h1>Inspections</h1>
        </div>
        <div className="page-head-actions">
          {tab !== 'quarantined' && tab !== 'certificates' ? (
            <a
              className="button"
              href={here({ page: undefined }).replace('/inspections', '/inspections/export')}
            >
              <Download size={16} className="icon" aria-hidden="true" />
              Download as CSV
            </a>
          ) : null}
        </div>
      </div>

      <SummaryStrip
        label="Summary"
        figures={[
          {
            label: 'Overdue',
            figure: n(figures?.overdue ?? 0),
            attention: figures?.overdue ? 'Past the due date' : undefined,
            href: here({ tab: 'overdue', page: undefined }),
          },
          {
            label: 'Due this month',
            figure: n(figures?.dueThisMonth ?? 0),
            href: here({ tab: 'month', page: undefined }),
          },
          {
            label: 'Quarantined',
            figure: n(figures?.quarantined ?? 0),
            attention: figures?.quarantined ? 'Defect recorded' : undefined,
            href: here({ tab: 'quarantined', page: undefined }),
          },
          {
            label: 'Certificates expired',
            figure: n(figures?.certificatesExpired ?? 0),
            attention: figures?.certificatesExpired ? 'Out of date' : undefined,
            href: here({ tab: 'certificates', page: undefined }),
          },
        ]}
      />

      <Tabs
        label="Filter by what is due"
        tabs={TABS.map((t) => ({
          href: here({ tab: t, page: undefined }),
          label: TAB_LABELS[t],
          current: t === tab,
          count: counts[t],
          attention:
            (t === 'overdue' || t === 'quarantined' || t === 'certificates') && Boolean(counts[t]),
        }))}
      />

      {tab !== 'quarantined' && tab !== 'certificates' ? (
        <form className="filter-bar" action="/inspections" method="get" role="search">
          <input type="hidden" name="tab" value={tab} />
          <div className="field">
            <label htmlFor="q">Asset number</label>
            <input id="q" name="q" type="search" defaultValue={params.q ?? ''} />
          </div>
          <div className="field">
            <label htmlFor="type">Type of inspection</label>
            <select id="type" name="type" defaultValue={params.type ?? ''}>
              <option value="">Any</option>
              {SCHEDULED_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="button">
            <Search size={16} className="icon" aria-hidden="true" />
            Filter
          </button>
        </form>
      ) : null}
      <FilterTokens chips={chips} count={`${n(total)} ${total === 1 ? 'row' : 'rows'}`} />

      {tab === 'certificates' ? (
        <CertificatesTable
          rows={expired?.rows ?? []}
          total={expired?.total ?? 0}
          page={expired?.page ?? 1}
          pageSize={expired?.pageSize ?? 50}
          here={here}
        />
      ) : tab === 'quarantined' ? (
        <QuarantinedTable rows={quarantined ?? []} now={now} canRecord={canRecord} />
      ) : (
        <DueTable
          rows={due?.rows ?? []}
          total={due?.total ?? 0}
          page={due?.page ?? 1}
          pageSize={due?.pageSize ?? 50}
          tab={tab}
          here={here}
          canRecord={canRecord}
        />
      )}
    </>
  );
}

function DueTable({
  rows,
  total,
  page,
  pageSize,
  tab,
  here,
  canRecord,
}: {
  rows: DueRow[];
  total: number;
  page: number;
  pageSize: number;
  tab: string;
  here: (changes: Record<string, string | undefined>) => string;
  canRecord: boolean;
}) {
  if (rows.length === 0)
    return (
      <EmptyState
        title={
          tab === 'overdue'
            ? 'Nothing is overdue'
            : tab === 'month'
              ? 'Nothing falls due this month'
              : tab === 'soon'
                ? 'Nothing falls due in the next 30 days'
                : 'No inspection schedules yet'
        }
        picture={tab === 'all' ? 'empty-items' : 'all-clear'}
      >
        <p>
          {tab === 'all'
            ? 'Schedules come from the rules on each kind. Give a kind a rule and every item of that kind gets a due date.'
            : 'Every scheduled inspection in this view is in date.'}
        </p>
      </EmptyState>
    );
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <section className="table-card" id="due-card" aria-labelledby="due-heading">
      <div className="table-toolbar">
        <CardHead
          icon={ClipboardCheck}
          headingId="due-heading"
          title={TAB_LABELS[tab as keyof typeof TAB_LABELS] ?? 'Scheduled'}
          meta={`${plural(total, 'inspection')}, soonest first`}
        />
        <span className="grow" />
        <DensityToggle targetId="due-card" />
      </div>
      <div className="table-wrap" role="region" aria-label="Inspections due" tabIndex={0}>
        <table className="table table-cards">
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col">Inspection</th>
              <th scope="col">Due</th>
              <th scope="col">Last recorded</th>
              <th scope="col">Item status</th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.scheduleId}>
                <td className="cell-first">
                  <div className="cell-identity">
                    <KindChip kindName={r.kindName} />
                    <span className="cell-text">
                      <Link className="cell-main code" href={`/items/${r.itemId}`}>
                        {r.assetNumber}
                      </Link>
                      <span className="cell-sub">
                        {r.kindName} · {r.siteCode}
                      </span>
                    </span>
                  </div>
                </td>
                <td data-label="Inspection">
                  {r.title}
                  {r.required ? <span className="muted small"> · required</span> : null}
                </td>
                <td data-label="Due">
                  <span className="num">{ukDay(r.dueOn)}</span> <StatePill state={r.state} />{' '}
                  {r.state !== 'in_date' ? <TimeChip dueOn={r.dueOn} /> : null}
                </td>
                <td data-label="Last recorded" className="num">
                  {r.lastInspectedOn
                    ? ukDay(r.lastInspectedOn)
                    : r.basis === 'purchase'
                      ? 'Not yet (from purchase date)'
                      : 'Not yet (from when it was added)'}
                </td>
                <td data-label="Item status">
                  <ItemStatusPill status={r.itemStatus} />
                </td>
                <td data-label="Actions" className="row-menu-cell">
                  <div className="row-actions">
                    {canRecord ? (
                      <Link
                        className="button"
                        href={`/inspections/record?item=${r.itemId}&schedule=${r.scheduleId}`}
                      >
                        Record result
                      </Link>
                    ) : (
                      <Link className="button" href={`/items/${r.itemId}`}>
                        Open item
                      </Link>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 ? (
        <nav className="pager" aria-label="Pages">
          {page > 1 ? (
            <Link className="button" href={here({ page: String(page - 1) })}>
              Previous
            </Link>
          ) : null}
          <span className="muted">
            Page {n(page)} of {n(pages)}
          </span>
          {page < pages ? (
            <Link className="button" href={here({ page: String(page + 1) })}>
              Next
            </Link>
          ) : null}
        </nav>
      ) : null}
    </section>
  );
}

/** Current certificates that have run out (S5-0): the certificate, its item, and the download. */
function CertificatesTable({
  rows,
  total,
  page,
  pageSize,
  here,
}: {
  rows: ExpiredCertificateRow[];
  total: number;
  page: number;
  pageSize: number;
  here: (changes: Record<string, string | undefined>) => string;
}) {
  if (rows.length === 0)
    return (
      <EmptyState title="No current certificate has run out" picture="all-clear">
        <p>
          When a certificate on a live item passes its expiry date, it is listed here with its
          download. Record the new one on the item to replace it.
        </p>
      </EmptyState>
    );
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <section className="table-card" id="certs-card" aria-labelledby="certs-heading">
      <div className="table-toolbar">
        <CardHead
          icon={FileCheck2}
          headingId="certs-heading"
          title="Certificates expired"
          meta={`${plural(total, 'certificate')}, longest expired first`}
        />
        <span className="grow" />
        <DensityToggle targetId="certs-card" />
      </div>
      <div className="table-wrap" role="region" aria-label="Certificates expired" tabIndex={0}>
        <table className="table table-cards">
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col">Certificate</th>
              <th scope="col">Expired</th>
              <th scope="col">Item status</th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="cell-first">
                  <div className="cell-identity">
                    <KindChip kindName={r.kindName} />
                    <span className="cell-text">
                      <Link className="cell-main code" href={`/items/${r.itemId}`}>
                        {r.assetNumber}
                      </Link>
                      <span className="cell-sub">
                        {r.kindName} · {r.siteCode}
                      </span>
                    </span>
                  </div>
                </td>
                <td data-label="Certificate">
                  {r.title}
                  {r.issuer ? <span className="cell-sub">{r.issuer}</span> : null}
                  <span className="cell-sub">issued {ukDay(r.issuedOn)}</span>
                </td>
                <td data-label="Expired">
                  <span className="num">{ukDay(r.expiresOn)}</span>{' '}
                  <StatusPill label="Expired" tone="danger" />
                  <span className="cell-sub">{plural(r.daysExpired, 'day')} ago</span>
                </td>
                <td data-label="Item status">
                  <ItemStatusPill status={r.itemStatus} />
                </td>
                <td data-label="Actions" className="row-menu-cell">
                  <div className="row-actions">
                    <a className="button" href={`/certificates/${r.id}`}>
                      <Download size={16} className="icon" aria-hidden="true" />
                      Download
                    </a>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 ? (
        <nav className="pager" aria-label="Pages">
          {page > 1 ? (
            <Link className="button" href={here({ page: String(page - 1) })}>
              Previous
            </Link>
          ) : null}
          <span className="muted">
            Page {n(page)} of {n(pages)}
          </span>
          {page < pages ? (
            <Link className="button" href={here({ page: String(page + 1) })}>
              Next
            </Link>
          ) : null}
        </nav>
      ) : null}
    </section>
  );
}

function QuarantinedTable({
  rows,
  now,
  canRecord,
}: {
  rows: QuarantinedRow[];
  now: Date;
  canRecord: boolean;
}) {
  if (rows.length === 0)
    return (
      <EmptyState title="Nothing is quarantined" picture="all-clear">
        <p>No item has a defect recorded against it.</p>
      </EmptyState>
    );
  return (
    <section className="table-card" id="quarantine-card" aria-labelledby="quarantine-heading">
      <div className="table-toolbar">
        <CardHead
          icon={ShieldAlert}
          headingId="quarantine-heading"
          title="Quarantined"
          meta="Each can be issued again once a passed inspection is recorded against it. Newest first."
        />
        <span className="grow" />
        <DensityToggle targetId="quarantine-card" />
      </div>
      <div className="table-wrap" role="region" aria-label="Quarantined items" tabIndex={0}>
        <table className="table table-cards">
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col">Defect</th>
              <th scope="col">Reported by</th>
              <th scope="col">Since</th>
              <th scope="col">Where</th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.itemId}>
                <td className="cell-first">
                  <div className="cell-identity">
                    <KindChip kindName={r.kindName} />
                    <span className="cell-text">
                      <Link className="cell-main code" href={`/items/${r.itemId}`}>
                        {r.assetNumber}
                      </Link>
                      <span className="cell-sub">
                        {r.kindName} · {r.siteCode}
                      </span>
                    </span>
                  </div>
                </td>
                <td data-label="Defect">{r.defectNotes}</td>
                <td data-label="Reported by">
                  <Person name={r.reportedBy} />
                </td>
                <td data-label="Since" className="num">
                  {ukMoment(r.openedAt, now)}
                </td>
                <td data-label="Where">
                  <ItemStatusPill status={r.itemStatus} />
                  {r.holder ? <> with {r.holder}</> : null}
                </td>
                <td data-label="Actions" className="row-menu-cell">
                  <div className="row-actions">
                    {canRecord ? (
                      <Link className="button" href={`/inspections/record?item=${r.itemId}`}>
                        Record inspection
                      </Link>
                    ) : (
                      <Link className="button" href={`/items/${r.itemId}`}>
                        Open item
                      </Link>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
