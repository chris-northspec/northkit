import { can, dueCsv, type DueQuery } from '@northkit/core';
import { firstValues } from '@/lib/list-filters';
import { db } from '@/lib/server/db';
import { dueQueryFrom } from '@/lib/server/inspection-params';
import { currentSession, siteSelection } from '@/lib/server/session';

/** The due list as a CSV, with the screen's filters (IN-4). Formula-safe; every match, not one page. */
export async function GET(request: Request): Promise<Response> {
  const session = await currentSession();
  if (!session || !can(session.actor, 'inspections.view'))
    return new Response('Not found', { status: 404 });
  const params = firstValues(Object.fromEntries(new URL(request.url).searchParams));
  const selection = await siteSelection();
  const query: DueQuery = {
    ...dueQueryFrom(params),
    siteIds: selection.current ? [selection.current.id] : null,
  };
  const csv = await dueCsv(db(), session.actor, query);
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="northkit-inspections-due-${stamp}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
