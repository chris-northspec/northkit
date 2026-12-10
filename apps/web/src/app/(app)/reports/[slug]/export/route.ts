import {
  reportCsv,
  reportDefinition,
  siteCodesFor,
  ValidationError,
  type ReportFilters,
} from '@northkit/core';
import { db } from '@/lib/server/db';
import { currentSession, siteSelection } from '@/lib/server/session';

// The report as CSV (S5-2): the same filters as the screen, streamed a page at a time, after
// an audit event naming who exported what. Formula-safe (toReportCsv) and UTF-8 with a BOM so
// Excel opens it as it is.

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const def = reportDefinition(slug);
  const session = await currentSession();
  if (!def || !session) return new Response('Not found', { status: 404 });
  const url = new URL(request.url);
  const selection = await siteSelection();
  const siteCodes = await siteCodesFor(
    db(),
    session.actor,
    selection.current ? [selection.current.id] : null,
  );
  const filters: ReportFilters = {
    siteCodes,
    kind: url.searchParams.get('kind')?.trim() || null,
    from: url.searchParams.get('from')?.trim() || null,
    to: url.searchParams.get('to')?.trim() || null,
    group: url.searchParams.get('group')?.trim() || null,
    status: url.searchParams.get('status')?.trim() || null,
  };
  let gen: AsyncGenerator<string>;
  try {
    gen = reportCsv(db(), session.actor, slug, filters);
    // The first chunk runs the permission check and writes the audit event.
    const first = await gen.next();
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        if (!first.done) controller.enqueue(encoder.encode(first.value));
      },
      async pull(controller) {
        const next = await gen.next();
        if (next.done) controller.close();
        else controller.enqueue(encoder.encode(next.value));
      },
      cancel() {
        void gen.return(undefined);
      },
    });
    const day = new Date().toISOString().slice(0, 10);
    return new Response(stream, {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="northkit-${slug}-${day}.csv"`,
        'cache-control': 'no-store',
      },
    });
  } catch (error) {
    if (error instanceof ValidationError) return new Response(error.message, { status: 400 });
    if ((error as { name?: string }).name === 'ForbiddenError')
      return new Response('Not found', { status: 404 });
    throw error;
  }
}
