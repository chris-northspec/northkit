import type { SharePart } from '@northkit/core';
import { n } from '@/lib/format';

// The share bar (standard 16, 12.3): one bar of parts with a legend naming each part, its
// count and its share. Series colours in order; the status words carry the meaning, never
// the colour alone. Empty when there is no kit, and it says so.

const SERIES = ['series-1', 'series-2', 'series-4', 'series-warning', 'series-critical'];

export function ShareBar({ parts, label }: { parts: SharePart[]; label: string }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const shown = parts.filter((p) => p.value > 0);
  return (
    <div className={`share${total ? '' : ' share-empty'}`}>
      <div
        className="share-bar"
        role="img"
        aria-label={`${label}: ${shown.map((p) => `${p.label} ${n(p.value)}`).join(', ') || 'nothing yet'}`}
      >
        {shown.map((p) => (
          <span
            key={p.key}
            className={`share-seg ${SERIES[parts.indexOf(p) % SERIES.length]}`}
            style={{ flexGrow: p.value }}
          />
        ))}
      </div>
      <ul className="share-legend">
        {parts.map((p, i) => (
          <li key={p.key} className={`share-key ${SERIES[i % SERIES.length]}`}>
            {p.label} <span className="share-val num">{n(p.value)}</span>
            {total ? (
              <span className="share-val num"> · {Math.round((100 * p.value) / total)}%</span>
            ) : null}
          </li>
        ))}
      </ul>
      {!total ? <p className="share-note">No kit on the register yet for these depots.</p> : null}
    </div>
  );
}
