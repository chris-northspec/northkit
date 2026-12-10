import type { Metadata } from 'next';
import { Building2, ArrowLeftRight, Boxes } from 'lucide-react';
import { can, dashboard, type DepotRow } from '@northkit/core';
import { CardHead } from '@/components/ui/primitives';
import { DensityToggle } from '@/components/ui/density-toggle';
import { KpiBand } from '@/components/overview/kpi-band';
import { OutInChart } from '@/components/overview/out-in-chart';
import { ShareBar } from '@/components/overview/share-bar';
import { OverviewBody } from '@/components/overview/needs-action-now';
import { EmptyState } from '@/components/states';
import { db } from '@/lib/server/db';
import { requireSession, siteSelection, type SiteSelection } from '@/lib/server/session';
import { ukMoment, n } from '@/lib/format';
import { chooseSiteAction } from '../site-actions';

export const metadata: Metadata = { title: 'Overview' };

const shortWhen = (d: Date) => ukMoment(d);

/**
 * The Overview (S1-9, S5-1; standard 16, 10.5 and 12): depot pills, then one focal point,
 * Needs action now, in a fixed order with what to do; a calm KPI band with a delta chip
 * against the same day last week only where the history exists; the kit by state; check-outs
 * against check-ins by week; then every other figure as a row in its area and the depots
 * table. Every figure comes from the database for the depots in the site filter.
 */
export default async function OverviewPage() {
  const session = await requireSession();
  const selection = await siteSelection();
  const { current } = selection;
  const heading = current
    ? `${current.code} · ${current.name}`
    : selection.allLabel.replace(/ \(\d+\)$/, '');

  if (!can(session.actor, 'overview.view') || selection.sites.length === 0) {
    return (
      <>
        <h1>Overview</h1>
        <EmptyState title="You’re not assigned to any depots yet">
          <p>Ask an administrator to add you to the depots you work at.</p>
        </EmptyState>
      </>
    );
  }

  const now = new Date();
  const o = await dashboard(db(), session.actor, current ? [current.id] : null, now);

  return (
    <>
      <div className="page-head">
        <div className="page-head-text">
          <p className="page-head-meta">Overview · Figures at {shortWhen(now)}</p>
          <h1>{heading}</h1>
        </div>
      </div>

      {selection.sites.length > 1 ? <DepotPills selection={selection} /> : null}

      <OverviewBody o={o} now={now} />

      {o.kpis ? (
        <section className="panel dash-figures" aria-labelledby="figures-heading">
          <h2 id="figures-heading" className="visually-hidden">
            Key figures
          </h2>
          <KpiBand kpis={o.kpis} />
          <div className="dash-viz">
            <section className="dash-viz-part" aria-labelledby="share-heading">
              <CardHead
                icon={Boxes}
                title="Kit by state"
                headingId="share-heading"
                meta="Every item on the register, by where it stands"
              />
              {o.share ? <ShareBar parts={o.share} label="Kit by state" /> : null}
            </section>
            <section className="dash-viz-part" aria-labelledby="chart-heading">
              <CardHead
                icon={ArrowLeftRight}
                title="Out against in"
                headingId="chart-heading"
                meta="Check-outs and check-ins each week, the last 12 weeks"
              />
              {o.chart ? <OutInChart weeks={o.chart.weeks} previous={o.chart.previous} /> : null}
            </section>
          </div>
        </section>
      ) : null}

      <DepotsPanel depots={o.depots} />
    </>
  );
}

/** The depot pills (standard 16, 11.2): one per depot and "My depots", the current one filled. */
function DepotPills({ selection }: { selection: SiteSelection }) {
  const all = selection.allLabel.startsWith('All my') ? 'My depots' : 'All depots';
  return (
    <nav className="pill-row" aria-label="Filter by depot">
      <form action={chooseSiteAction} className="pill-form">
        <button
          type="submit"
          name="siteId"
          value="all"
          className="pill-filter"
          aria-current={selection.current ? undefined : 'true'}
        >
          {all}
        </button>
      </form>
      {selection.sites.map((s) => (
        <form key={s.id} action={chooseSiteAction} className="pill-form">
          <button
            type="submit"
            name="siteId"
            value={s.id}
            className="pill-filter"
            aria-current={selection.current?.id === s.id ? 'true' : undefined}
          >
            <span className="code">{s.code}</span> {s.name}
          </button>
        </form>
      ))}
    </nav>
  );
}

/** One row per depot: choosing one sets the site filter and stays on the Overview. */
function DepotsPanel({ depots }: { depots: DepotRow[] }) {
  return (
    <section className="table-card" id="depots-card" aria-labelledby="depots-heading">
      <div className="table-toolbar">
        <CardHead
          icon={Building2}
          title="Depots"
          headingId="depots-heading"
          meta={`${n(depots.length)} ${depots.length === 1 ? 'depot' : 'depots'} you work at`}
        />
        <span className="grow" />
        <DensityToggle targetId="depots-card" />
      </div>
      <div className="table-wrap" role="region" aria-label="Depots" tabIndex={0}>
        <table className="table table-cards">
          <thead>
            <tr>
              <th scope="col">Depot</th>
              <th scope="col" className="num">
                Stores
              </th>
              <th scope="col" className="num">
                Vans
              </th>
              <th scope="col" className="num">
                Yards
              </th>
              <th scope="col" className="num">
                Job sites
              </th>
            </tr>
          </thead>
          <tbody>
            {depots.map((d) => (
              <tr key={d.siteId}>
                <td className="cell-first">
                  <form action={chooseSiteAction} className="cell-identity">
                    <input type="hidden" name="siteId" value={d.siteId} />
                    <span className="icon-chip" aria-hidden="true">
                      <Building2 size={18} className="icon" />
                    </span>
                    <span className="cell-text">
                      <button type="submit" className="button-link site-choose cell-main">
                        <span className="visually-hidden">Show </span>
                        {d.code} · {d.name}
                      </button>
                      <span className="cell-sub">{n(d.locations)} locations</span>
                    </span>
                  </form>
                </td>
                <td data-label="Stores" className="num">
                  {n(d.stores)}
                </td>
                <td data-label="Vans" className="num">
                  {n(d.vans)}
                </td>
                <td data-label="Yards" className="num">
                  {n(d.yards)}
                </td>
                <td data-label="Job sites" className="num">
                  {n(d.jobSites)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
