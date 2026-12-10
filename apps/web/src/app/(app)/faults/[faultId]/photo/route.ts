import { faultPhoto, NotFoundError } from '@northkit/core';
import { db } from '@/lib/server/db';
import { currentSession } from '@/lib/server/session';

/** The photo sent with a fault report, for people who can see the item's depot. */
export async function GET(_request: Request, { params }: { params: Promise<{ faultId: string }> }) {
  const session = await currentSession();
  if (!session) return new Response('Not found', { status: 404 });
  try {
    const photo = await faultPhoto(db(), session.actor, (await params).faultId);
    return new Response(new Uint8Array(photo.bytes), {
      headers: {
        'content-type': photo.contentType,
        'cache-control': 'private, no-store',
        'content-security-policy': "default-src 'none'",
        'x-content-type-options': 'nosniff',
      },
    });
  } catch (error) {
    if (error instanceof NotFoundError || (error as { name?: string }).name === 'ForbiddenError')
      return new Response('Not found', { status: 404 });
    throw error;
  }
}
