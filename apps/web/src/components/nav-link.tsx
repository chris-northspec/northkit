'use client';

import Link, { useLinkStatus } from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';

/**
 * A sidebar link that marks itself as the current page (aria-current) for its section.
 * The label stays in the page when the sidebar collapses to icons, so screen readers still
 * hear it. From NorthFend (Industrial PR B): items further down the menu are off screen, so
 * Next hasn't fetched them ahead; the link fetches on hover or focus, so the page (or its
 * skeleton) is ready on the click, and while its page loads it shows a moving bar and says
 * "Loading" to screen readers.
 */
export function NavLink({
  href,
  icon,
  children,
}: {
  href: string;
  icon?: ReactNode;
  children: ReactNode;
}) {
  const path = usePathname();
  const router = useRouter();
  const current = href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={current ? 'page' : undefined}
      onMouseEnter={() => router.prefetch(href)}
      onFocus={() => router.prefetch(href)}
    >
      {icon}
      <span className="nav-label">{children}</span>
      <Pending />
    </Link>
  );
}

function Pending() {
  const { pending } = useLinkStatus();
  return pending ? (
    <span className="nav-pending" role="status">
      <span className="visually-hidden">Loading</span>
    </span>
  ) : null;
}
