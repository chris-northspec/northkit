import Link from 'next/link';
import type { PersonFigures } from '@northkit/core';
import { ShareBar } from '@/components/overview/share-bar';
import { n } from '@/lib/format';

/**
 * One person's kit figures (S5-1): the same tiles and share bar as the Overview, without delta
 * chips, because there is no per-person history to compare against and a chip without history
 * is never shown. For My kit and a person's page.
 */
export function PersonFiguresBand({
  figures,
  kitHref,
}: {
  figures: PersonFigures;
  kitHref: string;
}) {
  const tiles = [
    { key: 'holding', label: 'Holding', value: figures.holding, href: kitHref },
    { key: 'overdue', label: 'Overdue', value: figures.overdue, href: kitHref },
    { key: 'due7', label: 'Due back within 7 days', value: figures.dueNext7, href: kitHref },
    {
      key: 'out30',
      label: 'Checked out, last 30 days',
      value: figures.checkedOut30,
      href: kitHref,
    },
  ];
  return (
    <section className="panel dash-figures" aria-labelledby="person-figures-heading">
      <h2 id="person-figures-heading" className="visually-hidden">
        Kit figures
      </h2>
      <ul className="kpi-band" aria-label="Kit figures">
        {tiles.map((t) => (
          <li key={t.key} className="kpi-tile">
            <Link href={t.href} className="kpi-tile-link">
              <span className="kpi-tile-label">{t.label}</span>
              <span className="kpi-tile-figure num">{n(t.value)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {figures.holding ? (
        <div className="dash-viz-part">
          <h3>Holding, by kind</h3>
          <ShareBar parts={figures.byKind} label="Kit held, by kind" />
        </div>
      ) : null}
    </section>
  );
}
