// Each record type's life as stage rail stages (standard 16, 10.2; copied from NorthFend). The
// words come from the status names already used on pills, so the rail and the pill never
// disagree. NorthKit's rails: custody (In store, Out, Overdue, Missing, Found) and the
// stocktake (Open, Counting, Reconciling, Closed), from the adoption file.

export type StageState = 'done' | 'current' | 'todo' | 'problem' | 'skipped';

export interface Stage {
  key: string;
  label: string;
  state: StageState;
  /** What is wrong at a problem stage, or a detail at the current one ("on hold"). */
  note?: string;
}

/** Builds a rail from an ordered list of stages and where the record is now. */
export function stagesAt(
  order: readonly { key: string; label: string }[],
  at: string,
  {
    problem,
    note,
    skip = [],
    finished = false,
  }: { problem?: boolean; note?: string; skip?: readonly string[]; finished?: boolean } = {},
): Stage[] {
  const i = order.findIndex((s) => s.key === at);
  return order.map((s, j) => ({
    key: s.key,
    label: s.label,
    state: skip.includes(s.key)
      ? 'skipped'
      : finished || j < i
        ? 'done'
        : j === i
          ? problem
            ? 'problem'
            : 'current'
          : 'todo',
    note: j === i ? note : undefined,
  }));
}

const CUSTODY = {
  store: { key: 'store', label: 'In store' },
  out: { key: 'out', label: 'Out' },
  due: { key: 'due', label: 'Due back' },
  back: { key: 'back', label: 'Returned' },
  missing: { key: 'missing', label: 'Missing' },
  found: { key: 'found', label: 'Found' },
  transit: { key: 'transit', label: 'In transit' },
  received: { key: 'received', label: 'Received' },
  retired: { key: 'retired', label: 'Retired' },
} as const;

/**
 * An item's custody rail (the adoption file: In store, Out, Overdue, Missing, Found). The
 * stages shown depend on where the item is, so the rail never carries a stage that can't
 * happen from here: a loan runs In store, Out, Due back, Returned; missing kit runs to Found;
 * a transfer to Received. The words are the status pill's, so the two never disagree.
 */
export function custodyStages(
  status: 'available' | 'out' | 'in_transit' | 'quarantined' | 'missing' | 'retired',
  { overdue = false, holder }: { overdue?: boolean; holder?: string | null } = {},
): Stage[] {
  switch (status) {
    case 'out':
      return overdue
        ? stagesAt([CUSTODY.store, CUSTODY.out, CUSTODY.due, CUSTODY.back], 'due', {
            problem: true,
            note: 'overdue',
          })
        : stagesAt([CUSTODY.store, CUSTODY.out, CUSTODY.due, CUSTODY.back], 'out', {
            note: holder ? `with ${holder}` : undefined,
          });
    case 'missing':
      return stagesAt([CUSTODY.store, CUSTODY.out, CUSTODY.missing, CUSTODY.found], 'missing', {
        problem: true,
        note: 'reported',
      });
    case 'in_transit':
      return stagesAt([CUSTODY.store, CUSTODY.transit, CUSTODY.received], 'transit');
    case 'quarantined':
      return stagesAt([CUSTODY.store, CUSTODY.out, CUSTODY.back], 'store', {
        problem: true,
        note: 'quarantined',
      });
    case 'retired':
      return stagesAt([CUSTODY.store, CUSTODY.retired], 'retired', { finished: true });
    default:
      return stagesAt([CUSTODY.store, CUSTODY.out, CUSTODY.due, CUSTODY.back], 'store');
  }
}
