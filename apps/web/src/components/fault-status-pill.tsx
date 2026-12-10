import { FAULT_STATUS_LABELS, type FaultStatus } from '@northkit/core';
import { StatusPill } from '@/components/badges';

/** A fault report's status as a pill: colour plus word, never colour alone. */
export function FaultStatusPill({ status }: { status: FaultStatus }) {
  const tone =
    status === 'open'
      ? 'warning'
      : status === 'quarantined'
        ? 'danger'
        : status === 'no_fault_found'
          ? 'success'
          : 'info';
  return <StatusPill label={FAULT_STATUS_LABELS[status]} tone={tone} />;
}
