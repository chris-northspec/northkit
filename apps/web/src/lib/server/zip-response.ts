import 'server-only';
import { ForbiddenError, NotFoundError } from '@northkit/core';

/**
 * A streamed download from an async generator of bytes. The first chunk is awaited before the
 * response starts, so a permission refusal or a missing record becomes a 404 rather than a
 * broken file.
 */
export async function zipResponse(
  gen: AsyncGenerator<Uint8Array>,
  filename: string,
): Promise<Response> {
  let first: IteratorResult<Uint8Array>;
  try {
    first = await gen.next();
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof NotFoundError)
      return new Response('Not found', { status: 404 });
    throw error;
  }
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      if (!first.done) controller.enqueue(first.value);
      else controller.close();
    },
    async pull(controller) {
      const next = await gen.next();
      if (next.done) controller.close();
      else controller.enqueue(next.value);
    },
    cancel() {
      void gen.return(undefined);
    },
  });
  return new Response(stream, {
    headers: {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="${filename}"`,
      'cache-control': 'no-store',
    },
  });
}
