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
