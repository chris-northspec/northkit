'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';

// The one tab component (standard 16, sections 6 and 13.2; Industrial PR B, copied from
// NorthFend). Status tabs on a list and any other set of pages a person moves between are
// links in a labelled <nav>, the current one marked with aria-current="page" and a 3 px teal
// bar. A count sits in a small grey chip after the label and is part of the link's name
// ("Overdue 3"). On a phone the row scrolls sideways inside itself, and the current tab is
// scrolled into view.

export interface Tab {
  href: string;
  label: string;
  current: boolean;
  /** How many records the tab holds, when the list knows. */
  count?: number;
  /** The count needs attention (overdue, missing): the warning pair, with the word in the label. */
  attention?: boolean;
}

export function Tabs({
  label,
  tabs,
  sub = false,
}: {
  /** What the tabs choose between, e.g. "Filter by status". */
  label: string;
  tabs: readonly Tab[];
  /** Sub-tabs: the same tab at 32 px, with no hairline. */
  sub?: boolean;
}) {
  const row = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const list = row.current;
    const current = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!list || !current || list.scrollWidth <= list.clientWidth) return;
    // Scroll the row only, never the page: the current tab sits in view at the left.
    list.scrollLeft = Math.max(0, current.offsetLeft - list.offsetLeft - 16);
  }, [tabs]);
  return (
    <nav aria-label={label} className="tabs-nav">
      <ul ref={row} className={sub ? 'tabs tabs-sub' : 'tabs'}>
        {tabs.map((tab) => (
          <li key={tab.href}>
            <Link className="tab" href={tab.href} aria-current={tab.current ? 'page' : undefined}>
              {tab.label}
              {tab.count !== undefined ? (
                <span
                  className={
                    tab.attention && tab.count > 0 ? 'tab-count tab-count-attention' : 'tab-count'
                  }
                >
                  {tab.count.toLocaleString('en-GB')}
                </span>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
