import { createDb, sql, type Db } from '@northkit/db';
import type pg from 'pg';
import { loadActor } from '../auth/sessions';
import type { ActorContext } from '../context';
import { decideFault, submitPublicFault, type FaultProblem } from '../services/faults';
import { itemLabelCode } from '../services/labels';
import { saveView } from '../services/saved-views';
import { random, type DemoItem } from './demo-company';

// Three months of fictional fault reports for the demo company (S5-5): 25 reports from scanned
// labels, a mix left open, quarantined by the Kit Manager, found to be no fault and linked to
// an inspection; a few saved report views; and the daily figures back-filled so the Overview's
// delta chips have a real "same day last week" to compare with. It goes through the same
// services the screens do, so the limits, the rules and the audit log all apply. The plan comes
// from a fixed seed, and a second run adds nothing: the same reports and views are found.

export interface DemoFaultsResult {
  reports: number;
  open: number;
  quarantined: number;
  noFault: number;
  linked: number;
  views: number;
  figureDays: number;
}

interface Ctx {
  pool: pg.Pool;
  items: readonly DemoItem[];
  /** Item ids by tag. */
  itemIds: ReadonlyMap<string, string>;
  now?: Date;
}

const REPORTERS = [
  { name: 'A Whitfield', phone: '07700 900101' },
  { name: 'J Patel', phone: '07700 900102' },
  { name: 'M Kowalski', phone: null },
  { name: null, phone: null },
  { name: 'R Osei', phone: '07700 900104' },
  { name: 'L Fraser', phone: null },
];

const WORDS: Record<FaultProblem, string[]> = {
  damaged: [
    'Casing cracked near the handle',
    'Cable sheath split, copper showing',
    'Guard bent and rubbing the disc',
  ],
  not_working: ['Won’t start on battery or mains', 'Trigger sticks on', 'Cuts out after a minute'],
  missing_parts: ['Blade guard missing', 'No chuck key in the case', 'Strap and buckle gone'],
  unsafe: ['Sparks from the vents when running', 'Hook latch doesn’t close', 'Smells of burning'],
  label_or_cert: [
    'Label torn, can only read half the number',
    'Inspection tag out of date',
    'No test label on the lead',
  ],
  other: [
    'Left out in the rain overnight, please check it',
    'Very noisy compared with the other one',
  ],
};

export async function seedDemoFaults(ctx: Ctx): Promise<DemoFaultsResult> {
  const db: Db = createDb(ctx.pool);
  const rnd = random(20261210);
  const now = ctx.now ?? new Date();
  const result: DemoFaultsResult = {
    reports: 0,
    open: 0,
    quarantined: 0,
    noFault: 0,
    linked: 0,
    views: 0,
    figureDays: 0,
  };

  const actorFor = async (email: string): Promise<ActorContext> => {
    const { rows } = await ctx.pool.query<{ id: string }>(
      'SELECT id FROM core.users WHERE email = $1',
      [email],
    );
    return db.transaction().execute((tx) => loadActor(tx, rows[0]!.id, { allSites: true }));
  };
  const manager = await actorFor('demo.kitmanager@northkit.test');

  // Idempotent: a second run finds the reports and adds none.
  const existing = await ctx.pool.query<{ n: string }>('SELECT count(*) AS n FROM faults.reports');
  if (Number(existing.rows[0]!.n) === 0) {
    // Live items that are in store or out now, as the database has them: what a passer-by might scan.
    const live = await ctx.pool.query<{ id: string; asset_number: string; status: string }>(
      `SELECT id, asset_number, status FROM register.items WHERE status IN ('available', 'out') AND parent_id IS NULL ORDER BY asset_number`,
    );
    const candidates = live.rows;
    const problems = Object.keys(WORDS) as FaultProblem[];
    const chosen = new Set<number>();
    while (chosen.size < 25 && chosen.size < candidates.length)
      chosen.add(Math.floor(rnd() * candidates.length));
    let k = 0;
    for (const index of chosen) {
      const item = candidates[index]!;
      const problem = problems[k % problems.length]!;
      const words = WORDS[problem];
      const details = words[Math.floor(rnd() * words.length)]!;
      const reporter = REPORTERS[k % REPORTERS.length]!;
      const daysAgo = Math.floor(rnd() * 90);
      const reportedAt = new Date(
        now.getTime() - daysAgo * 86_400_000 - Math.floor(rnd() * 8) * 3_600_000,
      );
      const code = await itemLabelCode(db, manager, item.id);
      const made = await submitPublicFault(
        db,
        code,
        { problem, details, name: reporter.name ?? '', phone: reporter.phone ?? '' },
        null,
        { ipAddress: `203.0.113.${(k % 40) + 10}` },
        reportedAt,
      );
      // The report's time is when it was "sent": set once, as the seed, before any decision.
      await ctx.pool.query('ALTER TABLE faults.reports DISABLE TRIGGER guard_change');
      try {
        await ctx.pool.query('UPDATE faults.reports SET reported_at = $2 WHERE id = $1', [
          made.reportId,
          reportedAt,
        ]);
      } finally {
        await ctx.pool.query('ALTER TABLE faults.reports ENABLE TRIGGER guard_change');
      }
      result.reports += 1;
      // The newest ones wait for a decision; the rest were decided.
      if (daysAgo < 20) {
        result.open += 1;
      } else if (k % 3 === 0 && item.status === 'available') {
        await decideFault(
          db,
          manager,
          made.reportId,
          { kind: 'quarantine', note: 'Agree: kept back for repair.' },
          new Date(reportedAt.getTime() + 2 * 3_600_000),
        );
        result.quarantined += 1;
      } else if (k % 3 === 1) {
        await decideFault(
          db,
          manager,
          made.reportId,
          {
            kind: 'no_fault',
            note: 'Checked on the bench and ran it for ten minutes: working as it should.',
          },
          new Date(reportedAt.getTime() + 26 * 3_600_000),
        );
        result.noFault += 1;
      } else {
        const record = await ctx.pool.query<{ id: string }>(
          'SELECT id FROM inspections.records WHERE item_id = $1 ORDER BY inspected_on DESC LIMIT 1',
          [item.id],
        );
        if (record.rows[0]) {
          await decideFault(
            db,
            manager,
            made.reportId,
            { kind: 'link', recordId: record.rows[0].id },
            new Date(reportedAt.getTime() + 4 * 3_600_000),
          );
          result.linked += 1;
        } else {
          result.open += 1;
        }
      }
      k += 1;
    }
  }

  // Saved report views for the Kit Manager, one shared to Supervisors.
  const supervisorRole = await ctx.pool.query<{ id: string }>(
    `SELECT id FROM core.roles WHERE code = 'supervisor'`,
  );
  const views: { listPath: string; name: string; query: string; roleId?: string }[] = [
    { listPath: '/reports/movements-out', name: 'Overdue by person', query: 'group=person' },
    { listPath: '/reports/inspections-due', name: 'Lifting gear due', query: 'kind=Lifting+gear' },
    {
      listPath: '/reports/quarantined',
      name: 'Quarantined power tools',
      query: 'kind=Power+tool',
      roleId: supervisorRole.rows[0]?.id,
    },
    { listPath: '/reports/utilisation', name: 'Use by kind, last quarter', query: 'group=kind' },
  ];
  for (const v of views) {
    try {
      await saveView(db, manager, v);
      result.views += 1;
    } catch {
      // Already there from an earlier run.
    }
  }

  // A hundred days of figures, so the chips and sparklines have history; today's row as well.
  const days = await sql<{
    n: number;
  }>`SELECT core.backfill_figures((current_date - 100)::date) AS n`.execute(db);
  result.figureDays = days.rows[0]?.n ?? 0;
  await sql`SELECT core.snapshot_figures(${now})`.execute(db);
  return result;
}
