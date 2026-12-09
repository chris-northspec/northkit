import Link from 'next/link';
import type { ReactNode } from 'react';
import { Illustration, type IllustrationName } from './illustration';
import { SlowNotice } from './slow-notice';

// The screen states (studio standard 02; standard 16, section 15): loading, empty, error and
// populated, with slow and offline on top. Loading is a skeleton shaped like the content, and
// after 5 seconds says it is taking longer (slow-notice.tsx); empty says why and what to do;
// error says what happened, that the person's work is safe, and offers a retry with a
// reference. Populated is the page itself.

export function EmptyState({
  title,
  children,
  action,
  picture,
}: {
  title: string;
  children?: ReactNode;
  action?: { href: string; label: string } | null;
  /** A picture from the pack for the main lists (empty register, no results, all clear). */
  picture?: IllustrationName;
}) {
  return (
    <div className="empty" role="status">
      {picture ? (
        <Illustration name={picture} className="empty-picture" width={240} height={160} />
      ) : null}
      <h2>{title}</h2>
      {children ? <div className="muted">{children}</div> : null}
      {action ? (
        <div className="form-actions">
          <Link className="button button-primary" href={action.href}>
            {action.label}
          </Link>
        </div>
      ) : null}
    </div>
  );
}

/** Skeleton rows for a table or list, hidden from assistive tech; a status says what's loading. */
export function LoadingState({
  label,
  rows = 5,
  tiles = 0,
}: {
  label: string;
  rows?: number;
  tiles?: number;
}) {
  return (
    <div aria-busy="true">
      <p className="visually-hidden" role="status">
        {label}
      </p>
      <SlowNotice />
      <span className="skeleton skeleton-title" aria-hidden="true" />
      {tiles ? (
        <div className="tiles" aria-hidden="true">
          {Array.from({ length: tiles }, (_, i) => (
            <span key={i} className="skeleton skeleton-tile" />
          ))}
        </div>
      ) : null}
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className="skeleton" aria-hidden="true" />
      ))}
    </div>
  );
}

/** Missing values show a dash, never "null" (studio standard 02, partial state). */
export function orDash(value: string | number | null | undefined): string {
  return value === null || value === undefined || value === '' ? '—' : String(value);
}
