import Link from 'next/link';

/** One figure in a page header's summary strip. */
export type SummaryFigure = {
  /** What the figure counts, in sentence case ("Due a count"). */
  label: string;
  /** The figure as it is shown, already formatted ("12", "94%"). */
  figure: string;
  /** A short note under it ("2 at Ashgrove"). */
  note?: string;
  /** A word that says it needs action ("Overdue"), in the warning word colour. */
  attention?: string;
  /** The list, filtered to what the figure counts. */
  href?: string;
};

/**
 * The summary strip under a list or dashboard page's header (standard 16, sections 6, 10.6
 * and 12.2; copied from NorthFend): 3 to 5 figures on one white surface, divided by
 * hairlines, never a card each. The label comes first in the markup and the figure is shown
 * first with CSS order, so a screen reader says what a number is before reading it.
 */
export function SummaryStrip({ label, figures }: { label: string; figures: SummaryFigure[] }) {
  return (
    <ul className="summary-strip" aria-label={label}>
      {figures.map((f) => {
        const body = (
          <>
            <span className="summary-label">{f.label}</span>
            <span className="summary-figure num">{f.figure}</span>
            {f.attention || f.note ? (
              <span className="summary-note">
                {f.attention ? <span className="summary-attention">{f.attention}</span> : null}
                {f.attention && f.note ? ' · ' : null}
                {f.note}
              </span>
            ) : null}
          </>
        );
        return (
          <li key={f.label}>
            {f.href ? (
              <Link className="summary-item" href={f.href}>
                {body}
              </Link>
            ) : (
              <div className="summary-item">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
