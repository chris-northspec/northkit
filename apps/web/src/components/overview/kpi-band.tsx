import Link from 'next/link';
import type { Kpi } from '@northkit/core';
import { n } from '@/lib/format';

// The KPI band (S5-1; standard 16, section 12.2): up to five figures on one quiet surface,
// each a link to the list behind it, with a delta chip against the same day last week and a
// sparkline of the last fortnight. A chip or a line is shown only when the database has
// the history (core.daily_figures): no history, no chip, never a made-up zero. Every figure
// here is one where more is worse, so a rise is the warning pair and a fall the success pair,
// and the chip carries the word as well as the colour.

function Sparkline({ points, label }: { points: number[]; label: string }) {
  const w = 72;
  const h = 24;
  const max = Math.max(1, ...points);
  const min = Math.min(...points);
  const span = Math.max(1, max - min);
  const step = w / Math.max(1, points.length - 1);
  const d = points
    .map(
      (p, i) =>
        `${i === 0 ? 'M' : 'L'}${(i * step).toFixed(1)},${(h - 2 - ((p - min) / span) * (h - 4)).toFixed(1)}`,
    )
    .join(' ');
  return (
    <svg
      className="spark"
      viewBox={`0 0 ${w} ${h}`}
      width={w}
      height={h}
      role="img"
      aria-label={label}
    >
      <path
        d={d}
        fill="none"
        stroke="var(--chart-1)"
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function DeltaChip({
  delta,
  period = 'vs same day last week',
}: {
  delta: number | null;
  period?: string;
}) {
  if (delta === null) return null;
  const word = delta === 0 ? 'No change' : delta > 0 ? `Up ${n(delta)}` : `Down ${n(-delta)}`;
  const tone = delta === 0 ? 'same' : delta > 0 ? 'worse' : 'better';
  return (
    <span className={`delta delta-${tone}`}>
      <span className="delta-word">{word}</span> <span className="delta-period">{period}</span>
    </span>
  );
}

export function KpiBand({ kpis }: { kpis: Kpi[] }) {
  return (
    <ul className="kpi-band" aria-label="Key figures">
      {kpis.map((k) => (
        <li key={k.key} className="kpi-tile">
          <Link href={k.href} className="kpi-tile-link">
            <span className="kpi-tile-label">{k.label}</span>
            <span className="kpi-tile-figure num">{n(k.value)}</span>
          </Link>
          <span className="kpi-tile-foot">
            <DeltaChip delta={k.delta} />
            {k.spark ? (
              <Sparkline
                points={k.spark}
                label={`${k.label} over the last ${n(k.spark.length)} days: from ${n(k.spark[0]!)} to ${n(k.spark.at(-1)!)}`}
              />
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
