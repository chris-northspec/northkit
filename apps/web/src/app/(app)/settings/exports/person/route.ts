import { redirect } from 'next/navigation';
import { personExport } from '@northkit/core';
import { db } from '@/lib/server/db';
import { isUuid } from '@/lib/server/load';
import { currentSession } from '@/lib/server/session';
import { zipResponse } from '@/lib/server/zip-response';

/** One person's data as a streamed ZIP (S5-3). Administrators only; the service checks and audits. */
export async function GET(request: Request) {
  const session = await currentSession();
  if (!session?.actor.administrator) return new Response('Not found', { status: 404 });
  const userId = new URL(request.url).searchParams.get('user') ?? '';
  if (!isUuid(userId)) redirect('/settings/exports');
  const day = new Date().toISOString().slice(0, 10);
  return zipResponse(
    personExport(db(), session.actor, userId),
    `northkit-person-${userId.slice(0, 8)}-${day}.zip`,
  );
}
