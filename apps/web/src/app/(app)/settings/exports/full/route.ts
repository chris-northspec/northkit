import { fullExport } from '@northkit/core';
import { db } from '@/lib/server/db';
import { currentSession } from '@/lib/server/session';
import { zipResponse } from '@/lib/server/zip-response';

/** The full export as a streamed ZIP (S5-3). Administrators only; the service checks and audits. */
export async function GET() {
  const session = await currentSession();
  if (!session?.actor.administrator) return new Response('Not found', { status: 404 });
  const day = new Date().toISOString().slice(0, 10);
  return zipResponse(fullExport(db(), session.actor), `northkit-full-export-${day}.zip`);
}
