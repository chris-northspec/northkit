import { getCertificate, NotFoundError } from '@northkit/core';
import { db } from '@/lib/server/db';
import { isUuid } from '@/lib/server/load';
import { currentSession } from '@/lib/server/session';

/**
 * A certificate or report file, only for a signed-in person with access to its depot
 * (IN-6). One that isn't there, isn't theirs to see, or whose address isn't an id is the
 * same 404. Served as a download with its content type from the checked bytes, never run.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ certificateId: string }> },
): Promise<Response> {
  const { certificateId } = await params;
  const session = await currentSession();
  if (
    !session ||
    session.user.mustChangePassword ||
    session.user.mfaSetupRequired ||
    !isUuid(certificateId)
  )
    return new Response('Not found', { status: 404 });
  try {
    const file = await getCertificate(db(), session.actor, certificateId);
    return new Response(new Uint8Array(file.bytes), {
      headers: {
        'Content-Type': file.contentType,
        'Content-Disposition': `attachment; filename="${file.fileName.replace(/"/g, '')}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    if (error instanceof NotFoundError) return new Response('Not found', { status: 404 });
    throw error;
  }
}
