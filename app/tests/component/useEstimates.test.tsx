// @vitest-environment jsdom
// The photo step's recommendation of another photo (useEstimates) rests on the calculation the run starts with: the
// real coverage, on the combined readings and their combined error. The workers are run in this thread.
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useEstimates } from '../../src/components/useEstimates';
import type { RGB } from '../../src/lib/color';
import { planCard } from '../../src/lib/calibration/card';
import {
  cleanEstimate,
  readingSes,
  runCoverage,
} from '../../src/lib/calibration/cardCoverageRun';
import { combineMeasurements } from '../../src/lib/calibration/combine';
import type { MeasuredNub } from '../../src/lib/calibration/measure';
import * as Sets from '../../src/lib/sets';
import './setup';

vi.mock('../../src/lib/userState/estimate.worker?worker&inline', async () => {
  const { modelFromSetAsync } = await import('../../src/lib/filaments');
  return {
    default: class {
      onmessage?: (e: { data: unknown }) => void;
      terminate() {}
      async postMessage(
        jobs: import('../../src/lib/userState/estimates').EstimateJob[],
      ) {
        const models = await Promise.all(
          jobs.map((j) => modelFromSetAsync(j.set, j.options)),
        );
        this.onmessage?.({ data: { models } });
      }
    },
  };
});

vi.mock('../../src/lib/calibration/coverage.worker?worker&inline', async () => {
  const { limitedRows } =
    await import('../../src/lib/calibration/cardCoverage');
  return {
    default: class {
      onmessage?: (e: { data: unknown }) => void;
      terminate() {}
      postMessage(
        job: import('../../src/lib/calibration/coverage.worker').RowsJob,
      ) {
        if (!job.rows) throw new Error('only the rows are asked of the worker');
        const rows = limitedRows(job.model, job.plan);
        queueMicrotask(() => this.onmessage!({ data: rows }));
      }
    },
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const plan = planCard();
const all = new Set(plan.nubs.map((n) => n.index));
/** one photo of the whole card, every cell with the same relative error in all three channels (a grey factor) */
const photo = (se: number): MeasuredNub[] =>
  plan.nubs.map((n) => ({
    index: n.index,
    raw: [0.3, 0.3, 0.3] as RGB,
    lin: [0.3, 0.3, 0.3] as RGB,
    se: [se, se, se] as RGB,
    relSe: [se, se, se] as RGB,
  }));

const estimatesOf = async (measured: MeasuredNub[]) => {
  const { result, unmount } = renderHook(() =>
    useEstimates(true, plan, measured, all),
  );
  await waitFor(() => expect(result.current.names).toBeDefined(), {
    timeout: 120_000,
  });
  unmount();
  return result.current.names!;
};

describe('the filaments the photo step says would stay estimates', () => {
  it('are those the run itself leaves, in every order of three photos', async () => {
    vi.stubGlobal('Worker', class {});
    const photos = [photo(0.01), photo(0.03), photo(0.05)];
    const model = await cleanEstimate(Sets.activeSet());
    const orders = [
      [0, 1, 2],
      [2, 1, 0],
      [1, 2, 0],
    ].map((o) => combineMeasurements(o.map((i) => photos[i])).nubs);
    for (const measured of [photos[1], ...orders]) {
      const run = (
        await runCoverage(
          model,
          plan,
          all,
          ['limited', 'accepted'],
          undefined,
          {
            relSe: readingSes(measured),
          },
        )
      ).accepted!;
      const left = run.materials
        .filter((m) => m.state !== 'calibrated')
        .map((m) => m.name);
      expect(await estimatesOf(measured)).toEqual(left);
      // a grey error of a few per cent is no hue error: no retake is asked for
      expect(left).toEqual([]);
    }
    expect(await estimatesOf(photo(5))).not.toEqual([]);
  }, 600_000);
});
