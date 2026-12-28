// Where the estimates are calculated: here without Worker, else in estimate.worker.ts, with the same result.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { activeSet } from '../sets';
import {
  computeEstimates,
  estimateAway,
  getEstimateProgress,
  modelsFor,
  subscribeEstimateProgress,
  type EstimateJob,
} from './estimates';

const posted: unknown[] = [];
let failing = false;
vi.mock('./estimate.worker?worker&inline', () => ({
  default: class {
    onmessage?: (e: { data: unknown }) => void;
    terminate() {}
    async postMessage(jobs: EstimateJob[]) {
      posted.push(jobs);
      if (failing)
        return this.onmessage?.({ data: { error: 'no such filament' } });
      const { modelsFor } = await import('./estimates');
      const models = await modelsFor(jobs, (frac) =>
        this.onmessage?.({ data: { frac } }),
      );
      this.onmessage?.({ data: { models } });
    }
  },
}));

const options = { seed: 3, photons: 200 };

afterEach(() => {
  vi.unstubAllGlobals();
  posted.length = 0;
  failing = false;
});

describe('estimates away from the page', () => {
  it('are the same in a worker as here, with progress to the end', async () => {
    const set = activeSet();
    const [here] = await modelsFor([{ set, options }], () => {});
    const seen: number[] = [];
    expect(
      await estimateAway(set, options, undefined, (f) => seen.push(f)),
    ).toEqual(here);
    expect(seen.at(-1)).toBeCloseTo(1);
    expect(posted).toEqual([]);

    vi.stubGlobal('Worker', class {});
    seen.length = 0;
    expect(
      await estimateAway(set, options, undefined, (f) => seen.push(f)),
    ).toEqual(here);
    expect(seen.at(-1)).toBeCloseTo(1);
    expect(posted).toEqual([[{ set, options }]]);
  });

  it('shows the progress of a file being loaded only while it runs, and passes an error on', async () => {
    const set = activeSet();
    const shown: (number | null)[] = [];
    const stop = subscribeEstimateProgress(() =>
      shown.push(getEstimateProgress()),
    );
    vi.stubGlobal('Worker', class {});
    expect(await computeEstimates([])).toEqual([]);
    expect(await computeEstimates([{ set, options }])).toHaveLength(1);
    expect(shown[0]).toBe(0);
    expect(shown.at(-1)).toBeNull();
    failing = true;
    await expect(computeEstimates([{ set, options }])).rejects.toThrow(
      'no such filament',
    );
    await expect(estimateAway(set, options)).rejects.toThrow(
      'no such filament',
    );
    expect(getEstimateProgress()).toBeNull();
    stop();
  });
});
