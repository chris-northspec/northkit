'use client';

import { X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, type ReactNode } from 'react';

// The side panel (standard 16, sections 11.7 and 10.6; copied from NorthFend, Industrial PR B):
// a quick look at one record without losing your place in the list. It opens from the row
// menu's Quick look, which puts `?panel=<id>` in the address, so the back button and a shared
// link work. It is drawn only from the row the list already loaded: it never reads more than
// the list did. The list stays visible behind it (aria-modal is false). Focus moves to its
// title; Escape or Close shuts it and focus goes back to the row's menu button. Long work
// happens on the record.

export function SidePanel({
  code,
  name,
  status,
  openHref,
  openLabel,
  closeHref,
  children,
}: {
  /** The record's code, the panel's title. */
  code: string;
  /** What the record is, under the code. */
  name: string;
  /** The status pill. */
  status?: ReactNode;
  openHref: string;
  openLabel: string;
  /** The same list with the panel shut. */
  closeHref: string;
  /** The facts, as label and value rows. */
  children: ReactNode;
}) {
  const router = useRouter();
  const title = useRef<HTMLHeadingElement>(null);
  const id = useId();

  useEffect(() => {
    title.current?.focus();
    const back = () =>
      document
        .querySelector<HTMLElement>(`[aria-label="Actions for ${CSS.escape(code)}"]`)
        ?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      router.replace(closeHref, { scroll: false });
      setTimeout(back, 0);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [code, closeHref, router]);

  return (
    <aside className="side-panel" role="dialog" aria-modal="false" aria-labelledby={`${id}-title`}>
      <div className="side-panel-head">
        <div>
          <h2 id={`${id}-title`} ref={title} tabIndex={-1} className="side-panel-title code">
            {code}
          </h2>
          <p className="side-panel-sub">
            <span>{name}</span>
            {status}
          </p>
        </div>
        <Link
          className="button button-quiet side-panel-close"
          href={closeHref}
          scroll={false}
          aria-label={`Close ${code}`}
        >
          <X size={18} aria-hidden="true" />
        </Link>
      </div>
      <div className="side-panel-body">{children}</div>
      <div className="side-panel-foot">
        <Link className="button" href={openHref}>
          {openLabel}
        </Link>
      </div>
    </aside>
  );
}
