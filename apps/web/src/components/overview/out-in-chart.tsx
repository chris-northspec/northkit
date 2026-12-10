import type { WeekPoint } from '@northkit/core';
import { n } from '@/lib/format';

// Check-outs against check-ins by week (S5-1; standard 16, 12.5 chart grammar): two lines for
// this period, the previous period's check-outs as a dashed grey line, a light grid, the
// weeks along the foot, and the same figures as a table under "Show as a table". An honest
// empty state when there are no movements yet. Inline SVG with tokens only: no chart library.

const W = 640;
const H = 200;
const PAD = { top: 12, right: 12, bottom: 28, left: 36 };

function ukWeek(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export function OutInChart({ weeks, previous }: { weeks: WeekPoint[]; previous: WeekPoint[] }) {
  if (!weeks.length) {
    return (
      <p className="chart-empty muted">
        No check-outs or check-ins recorded in the last 12 weeks. The chart draws itself as kit
        moves.
      </p>
    );
  }
  const max = Math.max(1, ...weeks.flatMap((w) => [w.out, w.in]), ...previous.map((w) => w.out));
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (i * innerW) / Math.max(1, weeks.length - 1);
  const y = (v: number) => PAD.top + innerH - (v / max) * innerH;
  const line = (pick: (w: WeekPoint) => number, series: WeekPoint[]) =>
    series
      .map((w, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(pick(w)).toFixed(1)}`)
      .join(' ');
  const ticks = [0, Math.round(max / 2), max];
  const totals = weeks.reduce((t, w) => ({ out: t.out + w.out, in: t.in + w.in }), {
    out: 0,
    in: 0,
  });
  const prevOut = previous.reduce((t, w) => t + w.out, 0);

  return (
    <figure className="chart">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="chart-svg"
        role="img"
        aria-label={`Check-outs and check-ins by week for the last 12 weeks: ${n(totals.out)} out and ${n(totals.in)} in, against ${n(prevOut)} out in the 12 weeks before.`}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="chart-grid" />
            <text x={PAD.left - 6} y={y(t) + 4} className="chart-tick num" textAnchor="end">
              {n(t)}
            </text>
          </g>
        ))}
        <path d={line((w) => w.out, previous)} className="chart-line chart-line-previous" />
        <path d={line((w) => w.out, weeks)} className="chart-line chart-line-1" />
        <path d={line((w) => w.in, weeks)} className="chart-line chart-line-2" />
        {weeks.map((w, i) =>
          i % 3 === 0 || i === weeks.length - 1 ? (
            <text key={w.weekStart} x={x(i)} y={H - 8} className="chart-tick" textAnchor="middle">
              {ukWeek(w.weekStart)}
            </text>
          ) : null,
        )}
      </svg>
      <figcaption className="chart-legend">
        <span className="chart-key chart-key-1">Checked out</span>
        <span className="chart-key chart-key-2">Checked in</span>
        <span className="chart-key chart-key-previous">Checked out, previous 12 weeks</span>
      </figcaption>
      <details className="chart-table">
        <summary>Show as a table</summary>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Week starting</th>
                <th scope="col" className="num">
                  Checked out
                </th>
                <th scope="col" className="num">
                  Checked in
                </th>
                <th scope="col" className="num">
                  Out, previous period
                </th>
              </tr>
            </thead>
            <tbody>
              {weeks.map((w, i) => (
                <tr key={w.weekStart}>
                  <td>{ukWeek(w.weekStart)}</td>
                  <td className="num">{n(w.out)}</td>
                  <td className="num">{n(w.in)}</td>
                  <td className="num">{n(previous[i]?.out ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
