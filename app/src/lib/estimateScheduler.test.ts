// The automatic estimate's scheduling against a host that is stood in for.
import { describe, expect, it, vi } from 'vitest';
import {
  createEstimateScheduler,
  type EstimateHost,
} from './estimateScheduler';

/** One set whose estimate never finishes by itself: each run is settled by the test. */
function host() {
  const runs: { fail(e: Error): void; signal: AbortSignal }[] = [];
  const h: EstimateHost = {
    setId: () => 'a',
    digest: () => 'same',
    finished: () => false,
    settled: () => Promise.resolve(),
    open: () => ({
      digest: 'same',
      bake: ({ signal }) =>
        new Promise((_done, fail) => runs.push({ fail, signal: signal! })),
      done: () => {},
      current: (e) => (e as Error).name !== 'StaleResultError',
    }),
  };
  const s = createEstimateScheduler(h);
  s.configureEstimate({ auto: true, delayMs: 0 });
  return { s, runs };
}

const stale = () =>
  Object.assign(new Error('superseded'), { name: 'StaleResultError' });
const pause = () => new Promise((done) => setTimeout(done, 20));

describe('an estimate that ends superseded', () => {
  it('is started again when its set was activated while it still ran', async () => {
    const { s, runs } = host();
    s.ensureEstimate();
    await vi.waitFor(() => expect(runs).toHaveLength(1));
    // the same configuration is activated again: its bake is dropped by its ticket, and the estimate is asked
    // for while the run is still on its way out
    s.ensureEstimate();
    runs[0].fail(stale());
    await vi.waitFor(() => expect(runs).toHaveLength(2));
    s.reset();
  });

  it('is not started again after it was cancelled', async () => {
    const { s, runs } = host();
    s.ensureEstimate();
    await vi.waitFor(() => expect(runs).toHaveLength(1));
    s.cancelRebake();
    runs[0].fail(stale());
    await pause();
    expect(runs).toHaveLength(1);
  });
});
