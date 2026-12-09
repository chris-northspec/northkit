'use client';

import { Ellipsis } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { showToast } from './toast';

// The row menu ("⋯", standard 16, section 11.6; copied from NorthFend, Industrial PR B): every
// action on one row of a work list, in the same order on every list: Quick look (the side
// panel), the record's own actions, then Copy. It is a real menu: the button says whose actions
// they are, arrow keys move, Enter acts, Escape closes and focus goes back to the button. The
// menu is placed with `position: fixed` so the table's own sideways scroll never clips it. The
// trigger shows at 60% until its row is pointed at or focused, and is never hidden, so touch
// and keyboard users can find it.

export interface RowAction {
  href: string;
  /** "Check out", "Open the item". */
  label: string;
}

export interface RowMenuProps {
  /** The record's code, e.g. "ASH-PT-013": names the button and the copy action. */
  code: string;
  /** The same list with this record's side panel open (`?panel=<id>`), when the list has one. */
  quickLookHref?: string;
  /** The record's actions, the record's own page first. */
  actions: readonly RowAction[];
}

export function RowMenu({ code, quickLookHref, actions }: RowMenuProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLUListElement>(null);
  const id = useId();

  const items = () => [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };

  // The menu sits under its button, or above it near the foot of the window, and follows it
  // when the page or the table scrolls (a fixed menu would otherwise come adrift; closing on
  // scroll instead raced the focus scroll a click causes on a half-hidden button).
  const placeMenu = () => {
    if (!button.current || !menu.current) return;
    const b = button.current.getBoundingClientRect();
    const m = menu.current.getBoundingClientRect();
    const below = b.bottom + 4 + m.height <= window.innerHeight;
    // Written straight to the element, before paint, so the menu is never shown unplaced and
    // is visible (and focusable) by the time the open effect focuses its first item.
    menu.current.style.top = `${below ? b.bottom + 4 : Math.max(8, b.top - 4 - m.height)}px`;
    menu.current.style.left = `${Math.max(8, Math.min(b.right - m.width, window.innerWidth - m.width - 8))}px`;
  };
  useLayoutEffect(() => {
    if (open) placeMenu();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    items()[0]?.focus({ preventScroll: true });
    const away = (e: Event) => {
      if (!menu.current?.contains(e.target as Node) && e.target !== button.current) close(false);
    };
    const moved = () => placeMenu();
    document.addEventListener('pointerdown', away);
    window.addEventListener('resize', moved);
    window.addEventListener('scroll', moved, true);
    return () => {
      document.removeEventListener('pointerdown', away);
      window.removeEventListener('resize', moved);
      window.removeEventListener('scroll', moved, true);
    };
  }, [open]);

  const onMenuKey = (e: KeyboardEvent) => {
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => list[(i + list.length) % list.length]?.focus();
    if (e.key === 'ArrowDown') go(at + 1);
    else if (e.key === 'ArrowUp') go(at - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(list.length - 1);
    else if (e.key === 'Escape') close(true);
    else if (e.key === 'Tab') close(false);
    else return;
    if (e.key !== 'Tab') e.preventDefault();
  };

  const copy = async () => {
    close(true);
    try {
      await navigator.clipboard.writeText(code);
      showToast(`Copied ${code}.`);
    } catch {
      showToast(`This browser wouldn’t copy. The asset number is ${code}.`);
    }
  };

  return (
    <div className="row-menu">
      <button
        ref={button}
        type="button"
        className="row-menu-button"
        aria-label={`Actions for ${code}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <Ellipsis size={18} aria-hidden="true" />
      </button>
      {open ? (
        <ul
          ref={menu}
          id={id}
          role="menu"
          aria-label={`Actions for ${code}`}
          className="menu"
          onKeyDown={onMenuKey}
        >
          {quickLookHref ? (
            <li role="none">
              <Link
                role="menuitem"
                tabIndex={-1}
                className="menu-item"
                href={quickLookHref}
                scroll={false}
                onClick={() => close(false)}
              >
                Quick look
              </Link>
            </li>
          ) : null}
          {actions.map((a) => (
            <li role="none" key={a.href}>
              <Link role="menuitem" tabIndex={-1} className="menu-item" href={a.href}>
                {a.label}
              </Link>
            </li>
          ))}
          <li role="none">
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="menu-item"
              onClick={() => void copy()}
            >
              Copy {code}
            </button>
          </li>
        </ul>
      ) : null}
    </div>
  );
}
