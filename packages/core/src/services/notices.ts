import type { Db } from '@northkit/db';
import { can, type ActorContext } from '../context';
import { openFaults } from './faults';
import { inspectionCounts } from './inspections';
import { myKit, overdueItems } from './movements';

// In-app notices (S5-0, K52 follow-up): the same things the reminder emails say, for the
// signed-in person, shown in the app so nobody depends on email. For everyone: kit they
// hold that is overdue or due back within a week. For people who manage inspections at their
// depots: inspections overdue or due within 30 days, kit in quarantine, certificates that
// have run out, and fault reports waiting for a decision. Each notice links to the list that
// settles it. Read from the database every time; nothing is stored.

export interface Notice {
  key: string;
  tone: 'action' | 'attention' | 'info';
  text: string;
  href: string;
}

export async function myNotices(db: Db, actor: ActorContext, now = new Date()): Promise<Notice[]> {
  const out: Notice[] = [];
  if (can(actor, 'checkouts.view')) {
    const held = await myKit(db, actor, actor.userId, now);
    const overdue = held.filter((h) => h.overdue);
    const weekAhead = new Date(now.getTime() + 7 * 86_400_000).toISOString().slice(0, 10);
    const soon = held.filter((h) => !h.overdue && h.dueBackOn && h.dueBackOn <= weekAhead);
    if (overdue.length)
      out.push({
        key: 'my-overdue',
        tone: 'action',
        text:
          overdue.length === 1
            ? `${overdue[0]!.assetNumber} is overdue: check it in or ask for more time.`
            : `${overdue.length} items you hold are overdue: check them in or ask for more time.`,
        href: '/my-kit',
      });
    if (soon.length)
      out.push({
        key: 'my-due',
        tone: 'attention',
        text:
          soon.length === 1
            ? `${soon[0]!.assetNumber} is due back by ${soon[0]!.dueBackOn}.`
            : `${soon.length} items you hold are due back within a week.`,
        href: '/my-kit',
      });
  }
  if (can(actor, 'inspections.edit')) {
    // Counts only: the bell runs on every page (S6-3).
    const figures = await inspectionCounts(db, actor, null, now);
    {
      if (figures.overdue)
        out.push({
          key: 'insp-overdue',
          tone: 'action',
          text: `${figures.overdue} inspection${figures.overdue === 1 ? ' is' : 's are'} overdue at your depots.`,
          href: '/inspections?tab=overdue',
        });
      if (figures.quarantined)
        out.push({
          key: 'quarantined',
          tone: 'action',
          text: `${figures.quarantined} item${figures.quarantined === 1 ? ' is' : 's are'} in quarantine waiting for a passed inspection.`,
          href: '/inspections?tab=quarantined',
        });
      if (figures.dueSoon)
        out.push({
          key: 'insp-soon',
          tone: 'attention',
          text: `${figures.dueSoon} inspection${figures.dueSoon === 1 ? ' is' : 's are'} due in the next 30 days.`,
          href: '/inspections?tab=soon',
        });
      if (figures.certificatesExpired)
        out.push({
          key: 'certs',
          tone: 'attention',
          text: `${figures.certificatesExpired} certificate${figures.certificatesExpired === 1 ? ' has' : 's have'} run out.`,
          href: '/inspections?tab=certificates',
        });
    }
    const faults = await openFaults(db, actor, actor.siteIds, 1);
    if (faults.total)
      out.push({
        key: 'faults',
        tone: 'attention',
        text: `${faults.total} fault report${faults.total === 1 ? ' is' : 's are'} waiting for a decision.`,
        href: '/faults?status=open',
      });
  }
  if (can(actor, 'checkouts.edit')) {
    const late = await overdueItems(db, actor, { limit: 1, now });
    if (late.length)
      out.push({
        key: 'returns',
        tone: 'attention',
        text: 'Some kit at your depots is overdue back.',
        href: '/who-has-what?overdue=1',
      });
  }
  return out;
}
