import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueuedOp } from '../src/lib/offline/store';

// The queue on the phone, in memory: what the replay reads and removes.
const queue: QueuedOp[] = [];
vi.mock('../src/lib/offline/store', () => ({
  queuedOps: () => Promise.resolve([...queue]),
  removeOp: (_seq: number, opId: string) => {
    const at = queue.findIndex((o) => o.opId === opId);
    if (at >= 0) queue.splice(at, 1);
    return Promise.resolve();
  },
  markRefused: () => Promise.resolve(),
}));

const { flush } = await import('../src/lib/offline/sync');

function op(opId: string): QueuedOp {
  return {
    opId,
    seq: queue.length + 1,
    group: 'stocktake:1',
    kind: 'stocktake_scan',
    label: `scan ${opId}`,
    href: '/stocktake/1',
    payload: { opId },
    error: null,
  } as unknown as QueuedOp;
}

describe('the offline replay (S3-6)', () => {
  beforeEach(() => queue.splice(0));
  afterEach(() => vi.unstubAllGlobals());

  it('a flush asked for while one runs gets a fresh pass, so a scan queued since is not missed', async () => {
    // The first pass is held on its request, as a slow connection would hold it.
    let releaseFirst!: () => void;
    const firstHeld = new Promise<void>((resolve) => (releaseFirst = resolve));
    const sent: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        const body = JSON.parse(init.body) as { opId: string };
        sent.push(body.opId);
        if (body.opId === 'A') await firstHeld;
        return { ok: true, status: 200, json: () => Promise.resolve({ message: 'Sent.' }) };
      }),
    );

    queue.push(op('A'));
    const first = flush('user');
    // Finish scanning, pressed after the last scan went into the queue.
    queue.push(op('B'));
    const second = flush('user');
    releaseFirst();
    expect((await first).sent).toBe(1);
    const result = await second;
    expect(sent).toEqual(['A', 'B']);
    expect(result).toEqual({ sent: 1, waiting: false, lastError: null });
    expect(queue).toEqual([]);
  });

  it('reports what is still waiting when the server cannot take a change now', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve({ ok: false, status: 503, json: () => Promise.resolve({}) })),
    );
    queue.push(op('A'));
    const result = await flush('user');
    expect(result.waiting).toBe(true);
    expect(result.sent).toBe(0);
    expect(queue).toHaveLength(1);
  });
});
