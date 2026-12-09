// The inline measure (standard 16, section 10.4; copied from NorthFend): a part of a whole,
// shown as a bar and its value so the eye can compare down a column (a stocktake's progress:
// counted of expected). The value is real text and the bar is aria-hidden, so a screen reader
// hears the words. The same 0 to 100% scale is used down a column; a fill over 100% stops at
// the end and the value says how far over it is. A word goes before the value at warning or
// critical; with nothing to measure the track is empty and a reason is shown instead.

export function InlineMeasure({
  part,
  whole,
  label,
  tone,
  word,
  empty = 'Nothing to measure',
  large = false,
}: {
  part: number;
  whole: number;
  /** Read before the value by screen readers, e.g. "Counted". */
  label?: string;
  tone?: 'warning' | 'critical';
  /** The word shown before the value at warning or critical, e.g. "Short". */
  word?: string;
  empty?: string;
  /** The 10 px bar for panels and reports; the 6 px bar is for tables. */
  large?: boolean;
}) {
  const cls = `measure${large ? ' measure-large' : ''}${tone ? ` measure-${tone}` : ''}`;
  if (whole <= 0)
    return (
      <span className={cls}>
        <span className="measure-track" aria-hidden="true" />
        <span className="measure-value measure-empty">{empty}</span>
      </span>
    );
  const pct = Math.round((part / whole) * 100);
  return (
    <span className={cls}>
      <span className="measure-track" aria-hidden="true">
        <span className="measure-fill" style={{ width: `${Math.min(pct, 100)}%` }} />
      </span>
      <span className="measure-value">
        {label ? <span className="visually-hidden">{label} </span> : null}
        {tone && word ? <span className="measure-word">{word} </span> : null}
        <span className="num">{pct}%</span>
      </span>
    </span>
  );
}
