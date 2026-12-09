'use client';

import { ChevronDown } from 'lucide-react';
import { useSyncExternalStore, type ReactNode } from 'react';

// Grouped rows with counts (standard 16, section 11.1; copied from NorthFend). A list people
// work through is split into groups they act on in turn (overdue first), each a <tbody> with a
// header row: a button that folds the group, its name and its count. The order is fixed, not by
// count, and a header never acts on its rows. The fold is remembered per list for this tab.

const EVENT = 'northkit:fold';
const key = (view: string, group: string) => `northkit:fold:${view}:${group}`;

function subscribe(change: () => void) {
  window.addEventListener(EVENT, change);
  window.addEventListener('storage', change);
  return () => {
    window.removeEventListener(EVENT, change);
    window.removeEventListener('storage', change);
  };
}

/** One group: its header row, then its rows, folded away when someone closes it. */
export function RowGroup({
  view,
  group,
  label,
  count,
  columns,
  tone,
  children,
}: {
  /** The list, so each list remembers its own folds (e.g. "/who-has-what?by=person"). */
  view: string;
  group: string;
  label: string;
  count: number;
  columns: number;
  /** A status mark beside the name: the overdue group is critical, due today a warning. */
  tone?: 'critical' | 'warning';
  children: ReactNode;
}) {
  const folded = useSyncExternalStore(
    subscribe,
    () => sessionStorage.getItem(key(view, group)) === '1',
    () => false,
  );
  const id = `group-${group}`;
  const toggle = () => {
    if (folded) sessionStorage.removeItem(key(view, group));
    else sessionStorage.setItem(key(view, group), '1');
    window.dispatchEvent(new Event(EVENT));
  };
  return (
    <tbody id={id} className="row-group" data-folded={folded ? 'true' : undefined}>
      <tr className="group-row">
        <th scope="colgroup" colSpan={columns}>
          <button
            type="button"
            className={`group-toggle${tone ? ` group-${tone}` : ''}`}
            aria-expanded={!folded}
            aria-controls={id}
            onClick={toggle}
          >
            <ChevronDown className="group-chevron" size={16} aria-hidden="true" />
            <span className="group-name">{label}</span>
            <span className="group-count num">{count.toLocaleString('en-GB')}</span>
          </button>
        </th>
      </tr>
      {children}
    </tbody>
  );
}
