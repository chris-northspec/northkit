import type { Metadata } from 'next';
import Link from 'next/link';
import { Bell } from 'lucide-react';
import { myNotices } from '@northkit/core';
import { EmptyState } from '@/components/states';
import { CardHead } from '@/components/ui/primitives';
import { db } from '@/lib/server/db';
import { requireSession } from '@/lib/server/session';

export const metadata: Metadata = { title: 'Notices' };

/**
 * Notices (S5-0): what the reminder emails say, in the app, for the signed-in person: kit
 * they hold that is due or overdue, and for people who manage inspections, what is overdue,
 * due, quarantined, expired or waiting for a decision at their depots. Each links to the list.
 */
export default async function NoticesPage() {
  const session = await requireSession();
  const notices = await myNotices(db(), session.actor);
  return (
    <>
      <div className="page-head">
        <div className="page-head-text">
          <p className="page-head-meta">For you</p>
          <h1>Notices</h1>
        </div>
      </div>
      <section className="panel" aria-labelledby="notices-heading">
        <CardHead
          icon={Bell}
          title="What needs you"
          headingId="notices-heading"
          meta="The same things the reminder emails say, as of now"
        />
        {notices.length ? (
          <ul className="plain notices">
            {notices.map((x) => (
              <li key={x.key} className={`notice-row notice-row-${x.tone}`}>
                <Link href={x.href} className="notice-row-link">
                  <span className="notice-row-word">
                    {x.tone === 'action'
                      ? 'Needs action'
                      : x.tone === 'attention'
                        ? 'Needs attention'
                        : 'For information'}
                  </span>
                  <span>{x.text}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="Nothing needs you right now" picture="all-clear">
            <p>Nothing you hold is due, and nothing at your depots is waiting on you.</p>
          </EmptyState>
        )}
      </section>
    </>
  );
}
