// Where the estimates are calculated: here without Worker, else in estimate.worker.ts, with the same result.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { activeSet } from '../sets';
import {
  estimateAway,
  modelsFor,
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

  it('passes an error of the worker on', async () => {
    vi.stubGlobal('Worker', class {});
    failing = true;
    await expect(estimateAway(activeSet(), options)).rejects.toThrow(
      'no such filament',
    );
  });

  it('has the worker post a rejection back to the page', async () => {
    const sent: unknown[] = [];
    const self = {
      onmessage: null as null | ((e: { data: unknown }) => Promise<void>),
      postMessage: (m: unknown) => sent.push(m),
    };
    vi.stubGlobal('self', self);
    vi.doUnmock('./estimate.worker?worker&inline');
    await import('./estimate.worker');
    await self.onmessage!({ data: [{ set: null }] });
    expect(sent).toEqual([{ error: expect.any(String) }]);
  });
});
