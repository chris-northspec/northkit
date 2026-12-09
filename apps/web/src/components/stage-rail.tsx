// The stage rail (standard 16, section 10.2; copied from NorthFend): where a record is in its
// life, at a glance, and what comes next. An ordered list of 3 to 7 stages, each done, current,
// to come, a problem or skipped, shown by its position, its marker's shape and its words, never
// by colour alone. The current stage has aria-current="step". It is a status, not a control:
// never teal, and it isn't interactive. In a list row the compact rail is decoration
// (aria-hidden), because the row's status pill already says the stage in words.

import type { Stage, StageState } from '@/lib/record-stages';

const SR: Record<StageState, string> = {
  done: 'done',
  current: 'current stage',
  todo: 'to come',
  problem: 'current stage, needs attention',
  skipped: 'skipped',
};

export function StageRail({
  label,
  stages,
  compact = false,
}: {
  /** What the rail is, e.g. "Custody". */
  label: string;
  stages: readonly Stage[];
  compact?: boolean;
}) {
  return (
    <ol
      className={`stage-rail${compact ? ' stage-rail-compact' : ''}`}
      aria-label={compact ? undefined : label}
      aria-hidden={compact ? true : undefined}
    >
      {stages.map((s) => (
        <li
          key={s.key}
          className={`stage stage-${s.state}`}
          aria-current={s.state === 'current' || s.state === 'problem' ? 'step' : undefined}
        >
          <span className="stage-marker" aria-hidden="true" />
          {compact ? null : (
            <span className="stage-name">
              {s.label}
              {s.note ? `: ${s.note}` : ''}
              <span className="visually-hidden"> ({SR[s.state]})</span>
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}
