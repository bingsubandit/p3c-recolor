// The calibration run on its own: what it reports, records and applies, and that an abort or a changed set leaves
// nothing behind. Coverage and fit (Monte Carlo) are stood in for; the sets and the calibration store are real.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Sets from '../sets';
import { genericShared } from '../genericOptics';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { planCard } from './card';
import type { CardCoverage } from './cardCoverage';
import { cleanStartModel } from './inputs';
import type { MeasuredNub } from './measure';
import { currentCalibration, currentModel, currentTable } from './store';

const coverage = vi.fn<() => number[]>();
const started = vi.fn<(m: ReturnType<typeof currentModel>) => void>();
const fitting = vi.fn<() => Promise<void>>();
vi.mock('./cardCoverageRun', async (orig) => ({
  ...(await orig<typeof import('./cardCoverageRun')>()),
  runCoverage: async () => ({
    accepted: { calibrated: coverage() } as unknown as CardCoverage,
  }),
}));
vi.mock('./fit', async (orig) => ({
  ...(await orig<typeof import('./fit')>()),
  fitAndBake: async (
    model: ReturnType<typeof currentModel>,
    _obs: unknown,
    table: ReturnType<typeof currentTable>,
    o: {
      signal: AbortSignal;
      onStage: (s: 'fit' | 'bake') => void;
      onFit: (f: number) => void;
      onBake: (d: number, t: number) => void;
    },
  ) => {
    started(model);
    o.onStage('fit');
    o.onFit(0.5);
    await fitting();
    o.signal.throwIfAborted();
    o.onStage('bake');
    o.onBake(1, 4);
    return {
      fit: { model },
      table,
      summary: { before: 3, after: 1, perFilament: [] },
    };
  },
}));

import { runCalibration, type CalibrationInput } from './runCalibration';

const mem = installMemStorage();
const plan = planCard();
const measured: MeasuredNub[] = plan.nubs.map((n) => ({
  index: n.index,
  raw: [0.3, 0.3, 0.3],
  lin: [0.3, 0.3, 0.3],
}));

const input = (more: Partial<CalibrationInput> = {}): CalibrationInput => ({
  plan,
  measured,
  accepted: new Set(measured.map((m) => m.index)),
  cardPhotos: { photos: [measured], dropped: [] },
  photons: 200,
  workers: 1,
  signal: new AbortController().signal,
  ...more,
});

beforeEach(() => {
  coverage.mockReturnValue([0, 1, 2, 3, 4]);
  fitting.mockResolvedValue();
});
afterEach(async () => {
  mem.clear();
  await Sets.resetSetupForTests();
});

describe('runCalibration', () => {
  it('reports the stages, records the fit and applies the table', async () => {
    const progress: [string, number][] = [];
    const onSummary = vi.fn();
    const outcome = await runCalibration(
      input({
        onProgress: (s, f) => progress.push([s, f]),
        onSummary,
      }),
    );
    expect(outcome).toBe('applied');
    expect(progress).toEqual([
      ['coverage', 0],
      ['fit', 0],
      ['fit', 0.5],
      ['bake', 0],
      ['bake', 0.25],
    ]);
    expect(onSummary).toHaveBeenCalledWith({
      before: 3,
      after: 1,
      perFilament: [],
    });
    expect(Sets.calibrationStatus().every((f) => f.calibrated)).toBe(true);
    expect(currentCalibration()?.meta).toMatchObject({
      before: 3,
      after: 1,
      nObservations: measured.length,
    });
    expect(currentCalibration()?.meta.partial).toBeUndefined();
  });

  it('cells that determine no filament change nothing', async () => {
    coverage.mockReturnValue([]);
    expect(await runCalibration(input())).toBe('undetermined');
    expect(fitting).not.toHaveBeenCalled();
    expect(currentCalibration()).toBeNull();
  });

  it('an abort during the fit rejects and records nothing', async () => {
    const ac = new AbortController();
    fitting.mockImplementation(async () => ac.abort());
    const fitted = Sets.calibrationStatus().map((f) => f.fittedAt);
    await expect(
      runCalibration(input({ signal: ac.signal })),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(Sets.calibrationStatus().map((f) => f.fittedAt)).toEqual(fitted);
    expect(currentCalibration()).toBeNull();
  });

  it('a set changed during the fit discards the result', async () => {
    fitting.mockImplementation(async () => {
      await Sets.saveSet({
        id: 'other',
        name: 'Other',
        filaments: [
          { slot: 1, name: 'Red', hex: '#d02020' },
          { slot: 2, name: 'White', hex: '#f4f4f4' },
        ],
      });
    });
    await expect(runCalibration(input())).rejects.toBeInstanceOf(
      Sets.StaleResultError,
    );
    expect(currentCalibration()?.meta.after).toBeUndefined();
  });
});

describe('shared terms of a new calibration', () => {
  /** the two terms of the fit of Dec 10, which calibrations made before Dec 15 carry */
  const OLD = { rback: 0.935, ri: 0.6 };
  const terms = ({
    rback,
    ri,
    layer,
    depth,
  }: ReturnType<typeof currentModel>) => ({
    rback,
    ri,
    layer,
    depth,
  });
  const all = [0, 1, 2, 3, 4];

  async function calibratedOnOldTerms() {
    await Sets.recordFit({ ...currentModel(), ...OLD }, all);
    await Sets.restoreSetup();
    expect(currentModel()).toMatchObject(OLD);
    started.mockClear();
  }

  it('fitting every filament uses the current terms, not those of the older fit', async () => {
    await calibratedOnOldTerms();
    await runCalibration(input());
    const start = started.mock.lastCall![0];
    expect(terms(start)).toEqual(genericShared());
    expect(terms(currentModel())).toEqual(genericShared());
    expect(terms(Sets.composeModel(Sets.activeSet()))).toEqual(genericShared());
  });

  it('a partial calibration keeps the terms of the model in use, which the held filaments were fitted with', async () => {
    await calibratedOnOldTerms();
    coverage.mockReturnValue([0, 1, 2]);
    await runCalibration(input());
    expect(started.mock.lastCall![0]).toMatchObject(OLD);
    expect(currentModel()).toMatchObject(OLD);
  });

  it('a set on the current terms starts from exactly the model in use with the fitted filaments reset', async () => {
    await Sets.recordFit(currentModel(), all);
    await Sets.restoreSetup();
    const want = await cleanStartModel(currentModel(), Sets.activeSet(), all, {
      photons: 200,
    });
    await runCalibration(input());
    expect(JSON.stringify(started.mock.lastCall![0])).toBe(
      JSON.stringify(want),
    );
  });
});
