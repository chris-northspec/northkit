import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Overview } from '@northkit/core';
import { daysBetween, n, plural, relativeDays, ukDay, ukMoment } from '@/lib/format';

// The Overview's body (standard 16, 10.5; NorthFend's Sprint 14 PR C, adapted): one focal
// point, Needs action now, with the screen's one copper spine. It lists only what is late or
// waiting, under Needs action (a date has passed) and Needs attention (someone should look),
// each figure a link to the list behind it and the oldest records named under it, or says All
// clear. Below it, every other figure is a row in its area, on one quiet surface: no grid of
// identical cards, no KPI band, and a figure shown in Needs action now isn't repeated.

type Tone = 'action' | 'attention';
const WORD: Record<Tone, string> = { action: 'Needs action', attention: 'Needs attention' };

interface Named {
  key: string;
  href: string;
  /** The record's code, in code type. */
  code?: string;
  label: ReactNode;
  context?: ReactNode;
}
interface Metric {
  key: string;
  label: string;
  value: number;
  href: string;
  tone?: Tone;
  /** The oldest records behind the figure, each a link (up to 5). */
  named?: Named[];
  detail?: string;
}
interface Area {
  key: string;
  title: string;
  metrics: Metric[];
}

function areas(o: Overview, now: Date): Area[] {
  const a = o.needsAction;
  const k = o.kit;
  const out: Area[] = [];
  if (k) {
    out.push({
      key: 'kit',
      title: 'Kit',
      metrics: [
        { key: 'items', label: 'Items on the register', value: k.items, href: '/items' },
        { key: 'out', label: 'Items out', value: k.out, href: '/items?status=out' },
        {
          key: 'overdue',
          label: 'Overdue returns',
          value: k.overdue,
          href: '/who-has-what?overdue=1',
          tone: 'action',
          detail:
            k.overdue > 0
              ? k.overdueNew7 > 0
                ? `${n(k.overdueNew7)} new this week`
                : 'None new this week'
              : undefined,
          named: a.overdue.map((i) => {
            const late = i.dueBackOn ? daysBetween(new Date(`${i.dueBackOn}T12:00:00Z`), now) : 0;
            return {
              key: i.id,
              href: `/items/${i.id}`,
              code: i.assetNumber,
              label: `with ${i.holderName ?? i.placeName ?? 'unknown'}`,
              context: `due ${ukDay(i.dueBackOn)}${late > 0 ? `, ${plural(late, 'day')} overdue` : ''}`,
            };
          }),
        },
        {
          key: 'due',
          label: 'Due back this week',
          value: k.dueNext7,
          href: '/who-has-what',
        },
        {
          key: 'missing',
          label: 'Missing',
          value: k.missing,
          href: '/items?status=missing',
          tone: 'action',
          detail:
            k.missing > 0
              ? k.missingNew7 > 0
                ? `${n(k.missingNew7)} reported this week`
                : 'None reported this week'
              : undefined,
          named: a.missing.map((m) => ({
            key: m.id,
            href: `/items/${m.id}`,
            code: m.assetNumber,
            label: `reported ${m.reportedAt ? relativeDays(m.reportedAt, now) : ''}${m.reportedBy ? ` by ${m.reportedBy}` : ''}`,
            context: m.lastSeen ? `last with ${m.lastSeen}` : undefined,
          })),
        },
      ],
    });
    out.push({
      key: 'transfers',
      title: 'Transfers',
      metrics: [
        {
          key: 'transit',
          label: 'In transit between depots',
          value: k.inTransit,
          href: '/transfers',
        },
        {
          key: 'late',
          label: 'Not received by the expected date',
          value: k.transitLate,
          href: '/transfers',
          tone: 'attention',
          named: a.lateTransfers.map((t) => ({
            key: t.id,
            href: '/transfers',
            code: t.assetNumber,
            label: `${t.fromSiteCode} to ${t.toSiteCode}, ${t.carrier}`,
            context: `expected ${ukDay(t.expectedOn)}`,
          })),
        },
      ],
    });
  }
  const s = o.inspections;
  if (s) {
    out.push({
      key: 'safe',
      title: 'Safe to use',
      metrics: [
        {
          key: 'insp-overdue',
          label: 'Inspections overdue',
          value: s.overdue,
          href: '/inspections?tab=overdue',
          tone: 'action',
          named: s.overdueNamed.map((r) => ({
            key: r.scheduleId,
            href: `/items/${r.itemId}`,
            code: r.assetNumber,
            label: r.title.toLowerCase(),
            context: `due ${ukDay(r.dueOn)}, ${plural(-r.daysLeft, 'day')} overdue`,
          })),
        },
        {
          key: 'quarantined',
          label: 'Quarantined',
          value: s.quarantined,
          href: '/inspections?tab=quarantined',
          tone: 'action',
          named: s.quarantinedNamed.map((r) => ({
            key: r.itemId,
            href: `/items/${r.itemId}`,
            code: r.assetNumber,
            label: r.defectNotes,
            context: `reported by ${r.reportedBy} ${relativeDays(r.openedAt, now)}`,
          })),
        },
        {
          key: 'insp-month',
          label: 'Due this month',
          value: s.dueThisMonth,
          href: '/inspections?tab=month',
        },
        {
          key: 'insp-soon',
          label: 'Due in the next 30 days',
          value: s.dueSoon,
          href: '/inspections?tab=soon',
        },
        {
          key: 'certs',
          label: 'Certificates expired',
          value: s.certificatesExpired,
          href: '/inspections',
          tone: 'attention',
        },
      ],
    });
  }
  out.push({
    key: 'stocktake',
    title: 'Stocktake',
    metrics: [
      {
        key: 'recount',
        label: 'Locations due a count',
        value: a.recount.length,
        href: '/stocktake',
        tone: 'attention',
        named: a.recount.map((l) => ({
          key: l.id,
          href: '/stocktake',
          label: l.name,
          context: `${l.siteCode} · ${l.lastCountedAt ? `last counted ${ukMoment(l.lastCountedAt, now)}` : 'never counted'}`,
        })),
      },
    ],
  });
  out.push({
    key: 'depots',
    title: 'Depots',
    metrics: [
      { key: 'depots', label: 'Depots', value: o.totals.depots, href: '/sites' },
      {
        key: 'locations',
        label: 'Stores, vans, yards and job sites',
        value: o.totals.locations,
        href: '/sites',
      },
      {
        key: 'empty',
        label: 'Depots with no locations yet',
        value: a.emptyDepots.length,
        href: '/sites',
        tone: 'attention',
        named: a.emptyDepots.map((d) => ({
          key: d.siteId,
          href: `/sites/${d.siteId}/locations`,
          code: d.code,
          label: d.name,
          context: 'It has no stores, vans or yards yet',
        })),
      },
      ...(a.lockedAccounts !== null
        ? [
            {
              key: 'locked',
              label: 'Accounts locked after failed sign-ins',
              value: a.lockedAccounts,
              href: '/users',
              tone: 'attention' as const,
            },
          ]
        : []),
    ],
  });
  return out;
}

const urgent = (m: Metric) => Boolean(m.tone && m.value > 0);

/** One figure: its name and number as one link to the list. */
function MetricRow({ m, now }: { m: Metric; now: boolean }) {
  const tone = urgent(m) ? m.tone : undefined;
  return (
    <li className={`metric${tone ? ` metric-${tone}` : ''}`}>
      {/* The name reads "Label 3"; the figure is shown first. */}
      <Link className="metric-link" href={m.href}>
        <span className="metric-label">{m.label}</span>{' '}
        <span className="metric-figure num">{n(m.value)}</span>
      </Link>
      {m.detail ? <span className="metric-detail">{m.detail}</span> : null}
      {now && m.named?.length ? (
        <ul className="plain metric-named" aria-label={`The oldest: ${m.label.toLowerCase()}`}>
          {m.named.map((r) => (
            <li key={r.key}>
              <Link href={r.href} className="metric-named-link">
                {r.code ? <span className="code">{r.code}</span> : null}
                {r.code ? ' ' : null}
                <span>{r.label}</span>
              </Link>
              {r.context ? (
                <span className="metric-named-context">
                  <span className="metric-named-sep" aria-hidden="true">
                    {' · '}
                  </span>
                  {r.context}
                </span>
              ) : null}
            </li>
          ))}
          {m.value > m.named.length ? (
            <li>
              <Link href={m.href} className="metric-named-link">
                {n(m.value - m.named.length)} more
              </Link>
            </li>
          ) : null}
        </ul>
      ) : null}
    </li>
  );
}

/** Needs action now, then every area's other figures. */
export function OverviewBody({ o, now }: { o: Overview; now: Date }) {
  const all = areas(o, now);
  const urgentRows = all.flatMap((a) => a.metrics.filter(urgent));
  return (
    <>
      <section className="panel card-hero needs-now" aria-labelledby="needs-now-heading">
        <h2 id="needs-now-heading">Needs action now</h2>
        {urgentRows.length ? (
          (['action', 'attention'] as const).map((tone) => {
            const rows = urgentRows.filter((m) => m.tone === tone);
            return rows.length ? (
              <div key={tone} className={`metric-group metric-${tone}`}>
                <h3 className="metric-group-title" id={`needs-${tone}`}>
                  {WORD[tone]}
                </h3>
                <ul className="plain metrics" aria-labelledby={`needs-${tone}`}>
                  {rows.map((m) => (
                    <MetricRow key={m.key} m={m} now />
                  ))}
                </ul>
              </div>
            ) : null;
          })
        ) : (
          <p className="all-clear" role="status">
            All clear: nothing is overdue, missing, quarantined or late, every location has been
            counted lately, and nobody is locked out.
          </p>
        )}
      </section>
      <section className="panel dash-areas" aria-labelledby="areas-heading">
        <h2 id="areas-heading" className="visually-hidden">
          Everything else
        </h2>
        {all.map((a) => {
          const rest = a.metrics.filter((m) => !urgent(m));
          return (
            <section key={a.key} className="dash-area" aria-labelledby={`area-${a.key}`}>
              <h3 id={`area-${a.key}`}>{a.title}</h3>
              {rest.length ? (
                <ul className="plain metrics">
                  {rest.map((m) => (
                    <MetricRow key={m.key} m={m} now={false} />
                  ))}
                </ul>
              ) : (
                <p className="metric-moved">Everything here is in Needs action now.</p>
              )}
            </section>
          );
        })}
      </section>
    </>
  );
}
