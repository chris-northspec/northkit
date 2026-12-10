import type { Metadata } from 'next';
import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { listFaults, PROBLEM_LABELS, type FaultStatus } from '@northkit/core';
import { FaultStatusPill } from '@/components/fault-status-pill';
import { EmptyState } from '@/components/states';
import { Tabs } from '@/components/tabs';
import { CardHead } from '@/components/ui/primitives';
import { DensityToggle } from '@/components/ui/density-toggle';
import { KindChip } from '@/components/ui/kind-icon';
import { n, ukMoment } from '@/lib/format';
import { firstValues, hrefWith } from '@/lib/list-filters';
import { db } from '@/lib/server/db';
import { requirePermission, siteSelection } from '@/lib/server/session';

export const metadata: Metadata = { title: 'Fault reports' };

const TABS: { key: FaultStatus | 'all'; label: string }[] = [
  { key: 'open', label: 'Waiting for a decision' },
  { key: 'quarantined', label: 'Quarantined' },
  { key: 'no_fault_found', label: 'No fault found' },
  { key: 'linked', label: 'Linked to an inspection' },
  { key: 'all', label: 'All' },
];

/**
 * Fault reports (S5-4): what people reported from labels or from the item page, open ones
 * first, for the depots in the site filter. A report never changes an item's status; a Kit
 * Manager opens it and decides.
 */
export default async function FaultsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission('inspections.view');
  const p = firstValues(await searchParams);
  const selection = await siteSelection();
  const siteIds = selection.current ? [selection.current.id] : session.actor.siteIds;
  const status = (TABS.some((t) => t.key === p.status) ? p.status : 'open') as FaultStatus | 'all';
  const page = Math.max(1, Number(p.page) || 1);
  const result = await listFaults(db(), session.actor, { siteIds, status, page, pageSize: 50 });
  const here = (changes: Record<string, string | undefined>) =>
    hrefWith('/faults', { status: p.status }, changes);
  const pages = Math.max(1, Math.ceil(result.total / result.pageSize));

  return (
    <>
      <div className="page-head">
        <div className="page-head-text">
          <p className="page-head-meta">Safe to use</p>
          <h1>Fault reports</h1>
        </div>
      </div>
      <Tabs
        label="Filter by status"
        tabs={TABS.map((t) => ({
          href: here({ status: t.key === 'open' ? undefined : t.key, page: undefined }),
          label: t.label,
          current: t.key === status,
          count: t.key === status ? result.total : undefined,
          attention: t.key === 'open' && status === 'open' && result.total > 0,
        }))}
      />
      <section className="table-card" id="faults-card" aria-labelledby="faults-heading">
        <div className="table-toolbar">
          <CardHead
            icon={AlertTriangle}
            title={TABS.find((t) => t.key === status)!.label}
            headingId="faults-heading"
            meta={`${n(result.total)} ${result.total === 1 ? 'report' : 'reports'}`}
          />
          <span className="grow" />
          <DensityToggle targetId="faults-card" />
        </div>
        {result.rows.length === 0 ? (
          <EmptyState
            title={status === 'open' ? 'No fault reports are waiting' : 'No fault reports here'}
            picture={status === 'open' ? 'all-clear' : 'no-results'}
          >
            <p>
              {status === 'open'
                ? 'When someone scans a label and reports a fault, or staff report one from an item, it appears here for a Kit Manager to decide.'
                : 'Try another tab, or widen the site filter.'}
            </p>
          </EmptyState>
        ) : (
          <div className="table-wrap" role="region" aria-label="Fault reports" tabIndex={0}>
            <table className="table table-cards">
              <thead>
                <tr>
                  <th scope="col">Report</th>
                  <th scope="col">Item</th>
                  <th scope="col">Problem</th>
                  <th scope="col">Reported</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((r) => (
                  <tr key={r.id}>
                    <td className="cell-first">
                      <Link href={`/faults/${r.id}`} className="cell-main">
                        <span className="code">{r.reference}</span>
                      </Link>
                      <span className="cell-sub">
                        {r.source === 'public' ? 'From a scanned label' : 'From staff'}
                      </span>
                    </td>
                    <td data-label="Item">
                      <Link href={`/items/${r.itemId}`} className="code">
                        {r.assetNumber}
                      </Link>{' '}
                      <KindChip kindName={r.kindName} />
                      <span className="cell-sub">{r.siteCode}</span>
                    </td>
                    <td data-label="Problem">
                      <strong>{PROBLEM_LABELS[r.problem]}</strong>
                      {r.details ? <span className="cell-sub">{r.details}</span> : null}
                    </td>
                    <td data-label="Reported">
                      <span className="num">{ukMoment(r.reportedAt)}</span>
                      {r.reporterName ? (
                        <span className="cell-sub">by {r.reporterName}</span>
                      ) : null}
                      {r.hasPhoto ? <span className="cell-sub">With a photo</span> : null}
                    </td>
                    <td data-label="Status">
                      <FaultStatusPill status={r.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 ? (
          <nav className="pager" aria-label="Pages">
            {page > 1 ? (
              <Link className="button" href={here({ page: String(page - 1) })}>
                Previous
              </Link>
            ) : null}
            <span className="muted small">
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
    </>
  );
}
