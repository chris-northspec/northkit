import type { ReactNode } from 'react';

// The record header (standard 16, section 13.1; copied from NorthFend): the top of every
// record page answers what this is, where it is in its life, whether anything is wrong, its
// key facts and what to do next, in one place and the same layout on every record type. From
// the top: the code in code type, the name as the page's one title, the actions on the right
// (one primary at most), the stage rail, the flags (status, time, safety) as chips with words,
// and up to four key facts divided by hairlines. The breadcrumb stays above it, as the
// context line.

export function RecordHeader({
  code,
  context,
  title,
  actions,
  rail,
  flags,
  facts,
}: {
  code?: string;
  /** Plain words beside the code: the kind, the depot. */
  context?: ReactNode;
  title: ReactNode;
  /** One primary action at most; the rest are secondary or in the page's own panels. */
  actions?: ReactNode;
  rail?: ReactNode;
  flags?: ReactNode;
  /** Up to four key facts: a label and its value. */
  facts?: readonly { label: string; value: ReactNode }[];
}) {
  return (
    <header className="record-head">
      <div className="record-head-top">
        <div className="record-head-name">
          {code || context ? (
            <p className="record-code">
              {code ? <span className="code">{code}</span> : null}
              {code && context ? ' · ' : null}
              {context ? <span className="record-context">{context}</span> : null}
            </p>
          ) : null}
          <h1>{title}</h1>
        </div>
        {actions ? <div className="record-head-actions">{actions}</div> : null}
      </div>
      {rail}
      {flags ? <p className="record-flags">{flags}</p> : null}
      {facts?.length ? (
        <dl className="record-facts">
          {facts.slice(0, 4).map((f) => (
            <div key={f.label}>
              <dt>{f.label}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </header>
  );
}
