'use client';

import { X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useId, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useOfflineUser } from './offline/offline-user';

// Saved views (standard 16, section 11.2; copied from NorthFend, Industrial PR B): a named set
// of a list's filters, which a person can come back to. Filters already live in the address,
// so a view is the list's address under a name. Views are kept in this browser, per person and
// per list, so a shared phone never shows one person's views to another (K42: saving them on
// the server would need a new table, which is Chris's decision). A view that has been edited
// since it was opened says "Changed" in copper; Save view saves the current filters under a
// new name.

const MAX_VIEWS = 12;
const EVENT = 'northkit:views';

interface View {
  name: string;
  /** The search part of the list's address, without `?` and without `panel`. */
  query: string;
}

const keyOf = (user: string, path: string) => `northkit:views:${user}:${path}`;
const openedKey = (path: string) => `northkit:view-opened:${path}`;

function read(key: string): View[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter(
          (v): v is View =>
            typeof v === 'object' &&
            v !== null &&
            typeof (v as View).name === 'string' &&
            typeof (v as View).query === 'string',
        )
      : [];
  } catch {
    return [];
  }
}
function write(key: string, views: View[]) {
  try {
    localStorage.setItem(key, JSON.stringify(views));
  } catch {
    // Storage full or turned off: the view simply isn't kept.
  }
  window.dispatchEvent(new Event(EVENT));
}
function subscribe(listener: () => void) {
  window.addEventListener(EVENT, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener('storage', listener);
  };
}

/** The list's filters as a query, in a fixed order, without the side panel. */
function normalise(search: URLSearchParams): string {
  const copy = new URLSearchParams(search);
  copy.delete('panel');
  copy.sort();
  return copy.toString();
}

export function SavedViews({
  children,
  canSave = true,
}: {
  children: ReactNode;
  /** Whether there is anything to save: a list with no filters is not a view. */
  canSave?: boolean;
}) {
  const user = useOfflineUser()?.id ?? null;
  const path = usePathname();
  const search = useSearchParams();
  const here = normalise(search);
  const key = user ? keyOf(user, path) : null;
  const stored = useSyncExternalStore(
    subscribe,
    () => (key ? (localStorage.getItem(key) ?? '[]') : '[]'),
    () => '[]',
  );
  const views = key && stored !== '[]' ? read(key) : [];
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState('');
  const opened = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return sessionStorage.getItem(openedKey(path));
      } catch {
        return null;
      }
    },
    () => null,
  );
  const inputId = useId();

  if (!key) return <>{children}</>;

  const remember = (view: View | null) => {
    try {
      if (view) sessionStorage.setItem(openedKey(path), view.name);
      else sessionStorage.removeItem(openedKey(path));
    } catch {
      // Not kept: "Changed" simply won't show.
    }
    window.dispatchEvent(new Event(EVENT));
  };
  const save = () => {
    const trimmed = name.trim();
    if (!trimmed) return setProblem('Give the view a name.');
    if (trimmed.length > 40) return setProblem('Keep the name to 40 characters or fewer.');
    if (views.some((v) => v.name.toLowerCase() === trimmed.toLowerCase()))
      return setProblem('You already have a view with that name.');
    if (views.length >= MAX_VIEWS)
      return setProblem(`You can keep ${MAX_VIEWS} views here. Remove one first.`);
    write(key, [...views, { name: trimmed, query: here }]);
    remember({ name: trimmed, query: here });
    setNaming(false);
    setName('');
    setProblem('');
  };

  return (
    <>
      {views.length ? (
        <ul className="views" aria-label="Your saved views">
          {views.map((v) => {
            const current = v.query === here;
            const changed = !current && opened === v.name;
            return (
              <li key={v.name} className="view-item">
                <Link
                  className={changed ? 'view view-changed' : 'view'}
                  href={v.query ? `${path}?${v.query}` : path}
                  aria-current={current ? 'true' : undefined}
                  onClick={() => remember(v)}
                >
                  {v.name}
                  {changed ? <span className="view-changed-note">Changed</span> : null}
                </Link>
                <button
                  type="button"
                  className="view-remove"
                  aria-label={`Remove view: ${v.name}`}
                  onClick={() => {
                    write(
                      key,
                      views.filter((x) => x.name !== v.name),
                    );
                    if (opened === v.name) remember(null);
                  }}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <div className="filters-row">
        {children}
        {naming ? (
          <form
            className="view-name"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <label htmlFor={inputId}>Name this view</label>
            <input
              id={inputId}
              className="input"
              value={name}
              maxLength={60}
              autoFocus
              aria-invalid={problem ? true : undefined}
              aria-describedby={problem ? `${inputId}-error` : undefined}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setNaming(false);
                  setProblem('');
                }
              }}
            />
            <button type="submit" className="button">
              Save
            </button>
            <button
              type="button"
              className="button button-quiet"
              onClick={() => {
                setNaming(false);
                setProblem('');
              }}
            >
              Cancel
            </button>
            {problem ? (
              <span className="field-error" id={`${inputId}-error`}>
                {problem}
              </span>
            ) : null}
          </form>
        ) : canSave ? (
          <button
            type="button"
            className="button button-quiet filters-save"
            onClick={() => setNaming(true)}
          >
            Save view
          </button>
        ) : null}
      </div>
    </>
  );
}
