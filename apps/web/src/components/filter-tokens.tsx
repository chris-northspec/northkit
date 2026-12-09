import { X } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import type { Chip } from '@/lib/list-filters';
import { SavedViews } from './saved-views';

// Filter tokens (standard 16, section 11.2; copied from NorthFend, Industrial PR B; replaces
// filter-chips.tsx). Every filter a list is using shows as one token, read as field, operator,
// value ("Depot is ASH"), with a remove button that names it ("Remove filter: Depot: ASH").
// Clear all removes them together, Save view keeps them under a name (saved-views.tsx), and
// the live count says how many records match. Filters stay in the address, so a list can be
// shared and the back button works.

/** "Depot: ASH" becomes field "Depot", value "ASH"; "Kits only" is a value on its own. */
function parts(label: string): { field: string | null; op: string | null; value: string } {
  const at = label.indexOf(': ');
  if (at < 0) return { field: null, op: null, value: label };
  const field = label.slice(0, at);
  return { field, op: field === 'Search' ? 'for' : 'is', value: label.slice(at + 2) };
}

/** The list with every token removed: the keys all the remove links agree on. */
function clearAll(chips: Chip[]): string | null {
  if (chips.length < 2) return null;
  const urls = chips.map((c) => new URL(c.removeHref, 'http://list.invalid'));
  const first = urls[0]!;
  const query = new URLSearchParams();
  for (const [k, v] of first.searchParams)
    if (urls.every((u) => u.searchParams.get(k) === v)) query.set(k, v);
  const text = query.toString();
  return text ? `${first.pathname}?${text}` : first.pathname;
}

export function FilterTokens({
  chips,
  count,
}: {
  chips: Chip[];
  /** The live count, when the list does not show it in its own toolbar. */
  count?: string;
}) {
  const clear = clearAll(chips);
  return (
    <div className="list-summary">
      {/* Saved views read the address on the client; the boundary keeps that from holding up
          the rest of the page (Next renders a useSearchParams subtree on the client). */}
      <Suspense fallback={null}>
        <SavedViews canSave={chips.length > 0}>
          {chips.length ? (
            <div role="group" aria-label="Filters">
              <ul className="ftokens">
                {chips.map((chip) => {
                  const { field, op, value } = parts(chip.label);
                  return (
                    <li key={chip.label} className="ftoken">
                      {field ? <span className="ftoken-field">{field}</span> : null}
                      {op ? <span className="ftoken-op">{op}</span> : null}
                      <span className="ftoken-value">{value}</span>
                      <Link
                        className="ftoken-remove"
                        href={chip.removeHref}
                        aria-label={`Remove filter: ${chip.label}`}
                      >
                        <X size={14} aria-hidden="true" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
          {clear ? (
            <Link className="button button-quiet filters-clear" href={clear}>
              Clear all
            </Link>
          ) : null}
        </SavedViews>
      </Suspense>
      {count ? (
        <p className="list-count" role="status">
          {count}
        </p>
      ) : null}
    </div>
  );
}
