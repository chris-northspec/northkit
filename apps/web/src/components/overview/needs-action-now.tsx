import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Dashboard } from '@northkit/core';
import { daysBetween, n, plural, relativeDays, ukDay, ukMoment } from '@/lib/format';

// The Overview's body (standard 16, 10.5; NorthFend's Sprint 14 PR C, adapted; S5-1): one
// focal point, Needs action now, with the screen's one copper spine. It lists only what is late
// or waiting, in the order Chris set (quarantined kit, overdue inspections, overdue returns,
// missing kit, transfers not received, fault reports, then the rest), each figure a link to the
// list behind it with what to do and the oldest records named under it, or says All clear.
// Below it, every other figure is a row in its area, on one quiet surface: no grid of identical
// cards, and a figure shown in Needs action now isn't repeated.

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
  /** What to do about it, in one short sentence (shown in Needs action now). */
  todo?: string;
  /** The oldest records behind the figure, each a link (up to 5). */
  named?: Named[];
  detail?: string;
}
interface Area {
  key: string;
  title: string;
  metrics: Metric[];
}

function areas(o: Dashboard, now: Date): Area[] {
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
          todo: 'Ask the holder to check it in, or extend the due date on the item.',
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
          todo: 'Search the last known place; record Found when it turns up.',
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
          todo: 'Ask the receiving depot to receive it, or the carrier where it is.',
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
          todo: 'Book the inspection; record the result when the competent person has it.',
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
          todo: 'Get it repaired or inspected; only a passed inspection recorded by a person clears it.',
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
          href: '/inspections?tab=certificates',
          tone: 'attention',
          todo: 'Chase the new certificate and record it on the item.',
        },
      ],
    });
  }
  if (o.faults.total > 0 || o.inspections) {
    out.push({
      key: 'faults',
      title: 'Fault reports',
      metrics: [
        {
          key: 'faults',
          label: 'Fault reports waiting for a decision',
          value: o.faults.total,
          href: '/faults?status=open',
          tone: 'attention',
          todo: 'Open each report and decide: quarantine, no fault found, or link to an inspection.',
          named: o.faults.rows.map((r) => ({
            key: r.id,
            href: `/faults/${r.id}`,
            code: r.assetNumber,
            label: `${r.reference}: ${r.details ?? r.problem.replace('_', ' ')}`,
            context: `reported ${relativeDays(r.reportedAt, now)}${r.reporterName ? ` by ${r.reporterName}` : ''}`,
          })),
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
        todo: 'Start a count there from Stocktake.',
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
        todo: 'Add its stores, vans and yards so kit can be placed.',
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
              todo: 'Unlock the account from its user page once you know who tried.',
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
        {now && tone ? <span className="metric-word">{WORD[tone]}</span> : null}
      </Link>
      {m.detail ? <span className="metric-detail">{m.detail}</span> : null}
      {now && m.todo ? <span className="metric-todo">{m.todo}</span> : null}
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

/** The order Needs action now lists things in (S5-1): the rest follow in area order. */
const ORDER = ['quarantined', 'insp-overdue', 'overdue', 'missing', 'late', 'faults'];
const rank = (m: Metric) => {
  const i = ORDER.indexOf(m.key);
  return i < 0 ? ORDER.length : i;
};

/** Needs action now, then every area's other figures. */
export function OverviewBody({ o, now }: { o: Dashboard; now: Date }) {
  const all = areas(o, now);
  const urgentRows = all.flatMap((a) => a.metrics.filter(urgent)).sort((x, y) => rank(x) - rank(y));
  return (
    <>
      <section className="panel card-hero needs-now" aria-labelledby="needs-now-heading">
        <h2 id="needs-now-heading">Needs action now</h2>
        {urgentRows.length ? (
          <ol className="plain metrics metrics-ordered" aria-label="In order of urgency">
            {urgentRows.map((m) => (
              <MetricRow key={m.key} m={m} now />
            ))}
          </ol>
        ) : (
          <p className="all-clear" role="status">
            All clear: nothing is quarantined, overdue, missing or late, no fault report is waiting,
            every location has been counted lately, and nobody is locked out.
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
