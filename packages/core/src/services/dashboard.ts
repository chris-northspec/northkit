import { sql, withScope, type Db, type ItemStatus } from '@northkit/db';
import { can, requirePermission, scopeOf, type ActorContext } from '../context';
import { ForbiddenError } from '../errors';
import { openFaults, type FaultRow } from './faults';
import { overview, type Overview } from './overview';

// The Overview's data (S5-1, DR-1; standard 16, section 12): the KPI band with a delta chip
// against the same day last week (from core.daily_figures: no row a week ago, no chip), a
// share bar of the kit by state, twelve weeks of check-outs against check-ins, and Needs
// action now in the order Chris set: quarantined kit, overdue inspections, overdue returns,
// missing kit, transfers not received, fault reports. Every figure is a count from the
// database for the depots in the site filter, and every one links to the list behind it.
// The per-person view (My kit and a person's page) uses the same parts without chips: there
// is no history per person to compare with, and a chip without history is never shown.

export interface Kpi {
  key: 'out' | 'overdue' | 'due30' | 'quarantined' | 'missing';
  label: string;
  value: number;
  /** Today's figure minus the same day last week; null without a row that day. */
  delta: number | null;
  /** The last 14 days' figures, oldest first; null with fewer than 7 recorded days. */
  spark: number[] | null;
  /** Up is bad for every figure here: more overdue, more missing. */
  href: string;
}

export interface SharePart {
  key: string;
  label: string;
  value: number;
}

export interface WeekPoint {
  /** Monday of the week, YYYY-MM-DD. */
  weekStart: string;
  out: number;
  in: number;
}

export interface Dashboard extends Overview {
  kpis: Kpi[] | null;
  /** Kit by state: in store, out, in transit, quarantined, missing. Null without checkouts.view. */
  share: SharePart[] | null;
  /** The last 12 weeks, oldest first, and the 12 before them for the dashed line. */
  chart: { weeks: WeekPoint[]; previous: WeekPoint[] } | null;
  faults: { total: number; rows: FaultRow[] };
}

const DAY = 86_400_000;
const NONE = '00000000-0000-0000-0000-000000000000';

/** Monday of the week holding `d`, as YYYY-MM-DD (UTC). */
export function weekStartOf(d: Date): string {
  const day = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dow = (day.getUTCDay() + 6) % 7;
  day.setUTCDate(day.getUTCDate() - dow);
  return day.toISOString().slice(0, 10);
}

export async function dashboard(
  db: Db,
  actor: ActorContext,
  siteIds: readonly string[] | null,
  now = new Date(),
): Promise<Dashboard> {
  const base = await overview(db, actor, siteIds, now);
  const wanted = siteIds ? actor.siteIds.filter((id) => siteIds.includes(id)) : actor.siteIds;
  const sites = wanted.length ? [...wanted] : [NONE];
  const faults = await openFaults(db, actor, wanted, 5);
  if (!can(actor, 'checkouts.view'))
    return { ...base, kpis: null, share: null, chart: null, faults };

  return withScope(db, { ...scopeOf(actor), readOnly: true }, async (tx) => {
    // Live figures, as the KPI band's values.
    const live = await tx
      .selectFrom('register.items')
      .select([
        sql<number>`count(*) FILTER (WHERE status = 'available')::int`.as('available'),
        sql<number>`count(*) FILTER (WHERE status = 'out')::int`.as('out'),
        sql<number>`count(*) FILTER (WHERE status = 'out' AND overdue_at <= ${now})::int`.as(
          'overdue',
        ),
        sql<number>`count(*) FILTER (WHERE status = 'in_transit' AND parent_id IS NULL)::int`.as(
          'inTransit',
        ),
        sql<number>`count(*) FILTER (WHERE status = 'quarantined')::int`.as('quarantined'),
        sql<number>`count(*) FILTER (WHERE status = 'missing')::int`.as('missing'),
      ])
      .where('site_id', 'in', sites)
      .executeTakeFirstOrThrow();
    const due30 = can(actor, 'inspections.view')
      ? (
          await tx
            .selectFrom('inspections.schedules as sc')
            .innerJoin('core.sites as s', 's.id', 'sc.site_id')
            .select(sql<number>`count(*)::int`.as('n'))
            .where('sc.site_id', 'in', sites)
            .where('sc.active', '=', true)
            .where(
              sql<boolean>`sc.due_on BETWEEN (${now}::timestamptz AT TIME ZONE s.time_zone)::date AND (${now}::timestamptz AT TIME ZONE s.time_zone)::date + 30`,
            )
            .executeTakeFirstOrThrow()
        ).n
      : null;

    // History: the sum over the chosen depots for each of the last 14 days. A day counts
    // only when every chosen depot has a row for it, so a half-recorded day is no history.
    const history = await tx
      .selectFrom('core.daily_figures')
      .select([
        sql<string>`to_char(day, 'YYYY-MM-DD')`.as('day'),
        sql<number>`count(*)::int`.as('depots'),
        sql<number>`sum(items_out)::int`.as('out'),
        sql<number>`sum(overdue_returns)::int`.as('overdue'),
        sql<number>`sum(due_30)::int`.as('due30'),
        sql<number>`sum(quarantined)::int`.as('quarantined'),
        sql<number>`sum(missing)::int`.as('missing'),
      ])
      .where('site_id', 'in', sites)
      .where('day', '>=', new Date(now.getTime() - 15 * DAY).toISOString().slice(0, 10))
      .groupBy('day')
      .orderBy('day')
      .execute();
    const complete = history.filter((h) => h.depots === wanted.length);
    const byDay = new Map(complete.map((h) => [h.day, h]));
    const dayKey = (ago: number) => new Date(now.getTime() - ago * DAY).toISOString().slice(0, 10);
    const weekAgo = byDay.get(dayKey(7));
    const series = (pick: (h: (typeof complete)[number]) => number) => {
      const points: number[] = [];
      for (let ago = 14; ago >= 1; ago -= 1) {
        const h = byDay.get(dayKey(ago));
        if (h) points.push(pick(h));
      }
      return points.length >= 7 ? points : null;
    };
    const kpi = (
      key: Kpi['key'],
      label: string,
      value: number,
      pick: (h: (typeof complete)[number]) => number,
      href: string,
    ): Kpi => ({
      key,
      label,
      value,
      delta: weekAgo ? value - pick(weekAgo) : null,
      spark: series(pick),
      href,
    });
    const kpis: Kpi[] = [
      kpi('out', 'Items out', live.out, (h) => h.out, '/items?status=out'),
      kpi('overdue', 'Overdue returns', live.overdue, (h) => h.overdue, '/who-has-what?overdue=1'),
      ...(due30 !== null
        ? [
            kpi(
              'due30',
              'Inspections due in 30 days',
              due30,
              (h) => h.due30,
              '/inspections?tab=soon',
            ),
          ]
        : []),
      kpi(
        'quarantined',
        'Quarantined',
        live.quarantined,
        (h) => h.quarantined,
        '/inspections?tab=quarantined',
      ),
      kpi('missing', 'Missing', live.missing, (h) => h.missing, '/items?status=missing'),
    ];

    const share: SharePart[] = [
      { key: 'available', label: 'In store', value: live.available },
      { key: 'out', label: 'Out', value: live.out },
      { key: 'in_transit', label: 'In transit', value: live.inTransit },
      { key: 'quarantined', label: 'Quarantined', value: live.quarantined },
      { key: 'missing', label: 'Missing', value: live.missing },
    ];

    // Check-outs and check-ins by week: 24 weeks back, split into this period and the last.
    const from = new Date(Date.parse(`${weekStartOf(now)}T00:00:00Z`) - 23 * 7 * DAY);
    const weekly = await tx
      .selectFrom('movements.movements')
      .select([
        sql<string>`to_char(date_trunc('week', occurred_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD')`.as(
          'week',
        ),
        sql<number>`count(*) FILTER (WHERE movement_type = 'check_out')::int`.as('out'),
        sql<number>`count(*) FILTER (WHERE movement_type = 'check_in')::int`.as('in'),
      ])
      .where('site_id', 'in', sites)
      .where('occurred_at', '>=', from)
      .where('occurred_at', '<=', now)
      .groupBy('week')
      .execute();
    const byWeek = new Map(weekly.map((w) => [w.week, w]));
    const points = (startWeeksAgo: number): WeekPoint[] => {
      const out: WeekPoint[] = [];
      for (let w = startWeeksAgo; w > startWeeksAgo - 12; w -= 1) {
        const weekStart = new Date(Date.parse(`${weekStartOf(now)}T00:00:00Z`) - w * 7 * DAY)
          .toISOString()
          .slice(0, 10);
        const row = byWeek.get(weekStart);
        out.push({ weekStart, out: row?.out ?? 0, in: row?.in ?? 0 });
      }
      return out;
    };
    const any = weekly.some((w) => w.out > 0 || w.in > 0);
    const chart = any ? { weeks: points(11), previous: points(23) } : { weeks: [], previous: [] };
    return { ...base, kpis, share, chart, faults };
  });
}

// ---------------------------------------------------------------- one person

export interface PersonFigures {
  holding: number;
  overdue: number;
  dueNext7: number;
  /** Check-outs to this person in the last 30 days. */
  checkedOut30: number;
  /** Their kit by kind, largest first (up to 4 and Other). */
  byKind: SharePart[];
}

/**
 * The figures for one person's kit: the same tiles and share bar as the Overview, without
 * delta chips (there is no per-person history to compare with). Your own, or anyone's with
 * checkouts.edit.
 */
export async function personFigures(
  db: Db,
  actor: ActorContext,
  userId: string,
  now = new Date(),
): Promise<PersonFigures> {
  requirePermission(actor, 'checkouts.view');
  if (userId !== actor.userId && !can(actor, 'checkouts.edit'))
    throw new ForbiddenError('You can only see your own kit.');
  const weekAhead = new Date(now.getTime() + 7 * DAY);
  return withScope(db, { ...scopeOf(actor), readOnly: true }, async (tx) => {
    const c = await tx
      .selectFrom('register.items as i')
      .leftJoin('core.locations as l', 'l.id', 'i.location_id')
      .select([
        sql<number>`count(*)::int`.as('holding'),
        sql<number>`count(*) FILTER (WHERE i.overdue_at <= ${now})::int`.as('overdue'),
        sql<number>`count(*) FILTER (WHERE i.overdue_at > ${now} AND i.overdue_at <= ${weekAhead})::int`.as(
          'dueNext7',
        ),
      ])
      .where('i.status', '=', 'out')
      .where('i.parent_id', 'is', null)
      .where((eb) =>
        eb.or([eb('i.holder_user_id', '=', userId), eb('l.assigned_user_id', '=', userId)]),
      )
      .executeTakeFirstOrThrow();
    const kinds = await tx
      .selectFrom('register.items as i')
      .innerJoin('register.kinds as k', 'k.id', 'i.kind_id')
      .leftJoin('core.locations as l', 'l.id', 'i.location_id')
      .select(['k.name as label', sql<number>`count(*)::int`.as('value')])
      .where('i.status', '=', 'out')
      .where('i.parent_id', 'is', null)
      .where((eb) =>
        eb.or([eb('i.holder_user_id', '=', userId), eb('l.assigned_user_id', '=', userId)]),
      )
      .groupBy('k.name')
      .orderBy(sql`count(*) desc`)
      .orderBy('k.name')
      .execute();
    const recent = await tx
      .selectFrom('movements.movements')
      .select(sql<number>`count(*)::int`.as('n'))
      .where('movement_type', '=', 'check_out')
      .where('to_user_id', '=', userId)
      .where('occurred_at', '>=', new Date(now.getTime() - 30 * DAY))
      .executeTakeFirstOrThrow();
    const top = kinds.slice(0, 4).map((k) => ({ key: k.label, label: k.label, value: k.value }));
    const rest = kinds.slice(4).reduce((n, k) => n + k.value, 0);
    return {
      holding: c.holding,
      overdue: c.overdue,
      dueNext7: c.dueNext7,
      checkedOut30: recent.n,
      byKind: rest ? [...top, { key: 'other', label: 'Other', value: rest }] : top,
    };
  });
}

export const STATUS_WORDS: Record<ItemStatus, string> = {
  available: 'In store',
  out: 'Out',
  in_transit: 'In transit',
  quarantined: 'Quarantined',
  missing: 'Missing',
  retired: 'Retired',
};
