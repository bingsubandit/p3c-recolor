import { describe, expect, it } from 'vitest';
import { defaultWorkerCount, runWorkerOnce } from './workers';

class FakeWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  terminated = 0;
  posted: unknown[] = [];
  postMessage(m: unknown) {
    this.posted.push(m);
  }
  terminate() {
    this.terminated++;
  }
  emit(data: unknown) {
    this.onmessage?.({ data } as MessageEvent);
  }
}
const asWorker = (w: FakeWorker) => w as unknown as Worker;

/** An AbortSignal that counts its listeners. */
function countingSignal() {
  const ctl = new AbortController();
  let live = 0;
  const add = ctl.signal.addEventListener.bind(ctl.signal);
  const rem = ctl.signal.removeEventListener.bind(ctl.signal);
  ctl.signal.addEventListener = ((...a: Parameters<typeof add>) => {
    live++;
    add(...a);
  }) as typeof add;
  ctl.signal.removeEventListener = ((...a: Parameters<typeof rem>) => {
    live--;
    rem(...a);
  }) as typeof rem;
  return { ctl, live: () => live };
}

describe('runWorkerOnce', () => {
  it('posts the job, resolves with the first message and terminates', async () => {
    const w = new FakeWorker();
    const p = runWorkerOnce<number>(asWorker(w), { a: 1 });
    expect(w.posted).toEqual([{ a: 1 }]);
    w.emit(42);
    expect(await p).toBe(42);
    expect(w.terminated).toBe(1);
  });

  it('keeps waiting while onMessage returns undefined (progress)', async () => {
    const w = new FakeWorker();
    const seen: number[] = [];
    const p = runWorkerOnce<string, { f?: number; r?: string }>(
      asWorker(w),
      null,
      {
        onMessage: (d) => {
          if (d.f !== undefined) {
            seen.push(d.f);
            return undefined;
          }
          return { value: d.r! };
        },
      },
    );
    w.emit({ f: 0.5 });
    expect(w.terminated).toBe(0);
    w.emit({ r: 'done' });
    expect(await p).toBe('done');
    expect(seen).toEqual([0.5]);
  });

  it('rejects and terminates on a worker error', async () => {
    const w = new FakeWorker();
    const p = runWorkerOnce(asWorker(w), null);
    w.onerror?.({ message: 'boom' } as ErrorEvent);
    await expect(p).rejects.toThrow('boom');
    expect(w.terminated).toBe(1);
  });

  it('rejects with the onMessage throw', async () => {
    const w = new FakeWorker();
    const p = runWorkerOnce(asWorker(w), null, {
      onMessage: () => {
        throw new Error('bad result');
      },
    });
    w.emit(1);
    await expect(p).rejects.toThrow('bad result');
    expect(w.terminated).toBe(1);
  });

  it('abort rejects with AbortError and terminates', async () => {
    const w = new FakeWorker();
    const { ctl } = countingSignal();
    const p = runWorkerOnce(asWorker(w), null, { signal: ctl.signal });
    ctl.abort();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect(w.terminated).toBe(1);
  });

  it('an abort after completion does nothing, and the listener is removed', async () => {
    const w = new FakeWorker();
    const { ctl, live } = countingSignal();
    const p = runWorkerOnce<number>(asWorker(w), null, { signal: ctl.signal });
    expect(live()).toBe(1);
    w.emit(7);
    expect(await p).toBe(7);
    expect(live()).toBe(0);
    ctl.abort();
    expect(w.terminated).toBe(1);
  });
});

describe('defaultWorkerCount', () => {
  it('is within 1..cap and honours reserve and cap', () => {
    const n = defaultWorkerCount();
    expect(n).toBeGreaterThanOrEqual(1);
    expect(n).toBeLessThanOrEqual(8);
    expect(defaultWorkerCount(0, 1)).toBe(1);
    expect(defaultWorkerCount(1000)).toBe(1);
  });
});
