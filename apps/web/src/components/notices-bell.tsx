import Link from 'next/link';
import { Bell } from 'lucide-react';
import { myNotices } from '@northkit/core';
import type { ActorContext } from '@northkit/core';
import { db } from '@/lib/server/db';

/** The bell in the top bar: how many notices are waiting, as a link to them. */
export async function NoticesBell({ actor }: { actor: ActorContext }) {
  const notices = await myNotices(db(), actor).catch(() => []);
  const count = notices.length;
  const urgent = notices.some((x) => x.tone === 'action');
  return (
    <Link
      href="/notices"
      className={`icon-button notices-bell${urgent ? ' notices-bell-urgent' : ''}`}
      aria-label={count ? `Notices: ${count} waiting` : 'Notices: none waiting'}
    >
      <Bell size={20} className="icon" aria-hidden="true" />
      {count ? (
        <span className="notices-count num" aria-hidden="true">
          {count > 9 ? '9+' : count}
        </span>
      ) : null}
    </Link>
  );
}
