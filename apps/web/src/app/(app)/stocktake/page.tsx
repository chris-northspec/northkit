import type { Metadata } from 'next';
import Link from 'next/link';
import { can, countableLocations, listStocktakes } from '@northkit/core';
import { StatusPill } from '@/components/badges';
import { EmptyState } from '@/components/states';
import { StartCount } from '@/components/move/start-count';
import { SummaryStrip } from '@/components/summary-strip';
import { CardHead } from '@/components/ui/primitives';
import { OfflineReadyNote } from '@/components/offline/offline-ready-note';
import { n, ukMoment } from '@/lib/format';
import { db } from '@/lib/server/db';
import { requirePermission } from '@/lib/server/session';

export const metadata: Metadata = { title: 'Stocktake' };

/**
 * Stocktake by location (S3-5, CO-5, A17): start a count of a store, cage, yard or van,
 * scan everything that is physically there, then review what was found, what wasn't and
 * what turned up where it shouldn't be. Each location keeps its last-counted date; the
 * ones past the recount setting show in Needs action now. Counting works offline. Three
 * tables on the one table component (standard 16): what is being counted, every location
 * with one outlined row action, and the recent closed counts.
 */
export default async function StocktakePage() {
  const session = await requirePermission('checkouts.view');
  const canCount = can(session.actor, 'checkouts.create');
  const [locations, recent] = await Promise.all([
    countableLocations(db(), session.actor),
    listStocktakes(db(), session.actor, 20),
  ]);
  const due = locations.filter((l) => l.due).length;
  const counting = recent.filter((s) => s.status === 'counting');
  const closed = recent.filter((s) => s.status === 'closed');

  return (
    <>
      <div className="page-head">
        <div className="page-head-text">
          <p className="page-head-meta">Movements</p>
          <h1>Stocktake</h1>
        </div>
      </div>
      <SummaryStrip
        label="Summary"
        figures={[
          { label: 'Locations', figure: n(locations.length) },
          {
            label: 'Due a count',
            figure: n(due),
            attention: due ? 'Past the recount period' : undefined,
          },
          { label: 'Counting now', figure: n(counting.length) },
        ]}
      />
      {canCount ? <OfflineReadyNote path="/stocktake" /> : null}

      {counting.length ? (
        <section className="table-card" aria-labelledby="counting-h">
          <div className="table-toolbar">
            <CardHead
              headingId="counting-h"
              title="Being counted"
              meta="Carry on scanning, or review the result."
            />
          </div>
          <div className="table-wrap" role="region" aria-label="Being counted" tabIndex={0}>
            <table className="table table-cards">
              <thead>
                <tr>
                  <th scope="col">Location</th>
                  <th scope="col">Depot</th>
                  <th scope="col">Started</th>
                  <th scope="col" className="num">
                    Scanned
                  </th>
                  <th scope="col">
                    <span className="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {counting.map((s) => (
                  <tr key={s.id}>
                    <td className="cell-first">
                      <Link className="cell-main" href={`/stocktake/${s.id}`}>
                        {s.locationName}
                      </Link>
                    </td>
                    <td data-label="Depot">
                      <span className="code">{s.siteCode}</span>
                    </td>
                    <td data-label="Started">{ukMoment(s.startedAt)}</td>
                    <td data-label="Scanned" className="num">
                      {n(s.scanned)}
                    </td>
                    <td data-label="Actions" className="row-menu-cell">
                      <div className="row-actions">
                        {canCount ? (
                          <Link
                            className="button"
                            href={`/stocktake/count?id=${s.id}&loc=${s.locationId}`}
                          >
                            Keep scanning
                          </Link>
                        ) : null}
                        <Link className="button" href={`/stocktake/${s.id}`}>
                          Review result
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {locations.length === 0 ? (
        <EmptyState title="No locations to count yet" picture="empty-items">
          <p>Add a store, yard or van to a depot first.</p>
        </EmptyState>
      ) : (
        <section className="table-card" aria-labelledby="locs-h">
          <div className="table-toolbar">
            <CardHead
              headingId="locs-h"
              title="Locations"
              meta="Count each one now and then, so the register matches the shelves."
            />
          </div>
          <div className="table-wrap" role="region" aria-label="Locations" tabIndex={0}>
            <table className="table table-cards">
              <thead>
                <tr>
                  <th scope="col">Location</th>
                  <th scope="col">Depot</th>
                  <th scope="col">Last counted</th>
                  <th scope="col">
                    <span className="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {locations.map((l) => (
                  <tr key={l.id}>
                    <td className="cell-first">
                      <span className="cell-text">
                        <span className="cell-main">{l.name}</span>
                        <span className="cell-sub">{l.kind}</span>
                      </span>
                    </td>
                    <td data-label="Depot">
                      <span className="code">{l.siteCode}</span>
                    </td>
                    <td data-label="Last counted">
                      {l.lastCountedAt ? ukMoment(l.lastCountedAt) : 'Never'}{' '}
                      {l.due ? <StatusPill label="Due a count" tone="warning" /> : null}
                    </td>
                    <td data-label="Actions" className="row-menu-cell">
                      <div className="row-actions">
                        {canCount ? (
                          l.counting ? (
                            <Link
                              className="button"
                              href={`/stocktake/count?id=${l.counting}&loc=${l.id}`}
                            >
                              Keep scanning
                            </Link>
                          ) : (
                            <StartCount locationId={l.id} name={l.name} />
                          )
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {closed.length ? (
        <section className="table-card space-above" aria-labelledby="closed-h">
          <div className="table-toolbar">
            <CardHead headingId="closed-h" title="Closed counts" meta="The most recent first." />
          </div>
          <div className="table-wrap" role="region" aria-label="Closed counts" tabIndex={0}>
            <table className="table table-cards">
              <thead>
                <tr>
                  <th scope="col">Location</th>
                  <th scope="col">Depot</th>
                  <th scope="col">Closed</th>
                  <th scope="col" className="num">
                    Found
                  </th>
                  <th scope="col" className="num">
                    Not found
                  </th>
                  <th scope="col" className="num">
                    Not expected
                  </th>
                </tr>
              </thead>
              <tbody>
                {closed.map((s) => (
                  <tr key={s.id}>
                    <td className="cell-first">
                      <Link className="cell-main" href={`/stocktake/${s.id}`}>
                        {s.locationName}
                      </Link>
                    </td>
                    <td data-label="Depot">
                      <span className="code">{s.siteCode}</span>
                    </td>
                    <td data-label="Closed">{s.closedAt ? ukMoment(s.closedAt) : '—'}</td>
                    <td data-label="Found" className="num">
                      {n(s.found ?? 0)}
                    </td>
                    <td data-label="Not found" className="num">
                      {n(s.notFound ?? 0)}
                    </td>
                    <td data-label="Not expected" className="num">
                      {n(s.unexpected ?? 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </>
  );
}
