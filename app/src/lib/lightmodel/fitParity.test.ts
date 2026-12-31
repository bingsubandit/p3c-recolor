// 1A M3 parity: the fit's forward calls go through predictApi.prepare; every result equals, to the last bit, what the
// direct engine/v1 calls gave before (fixture written by the code of commit 27460ab's parent, UPDATE_PARITY=1).
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RGB } from '../color';
import modelJson from '../../../tests/fixtures/historical/model_cone.json';
import { fitAll, type Observation } from './calibrate';
import { bakeSnapshot } from './bakeCore';
import { modelFromSnapshot } from './material';
import { cloneModel, modelFromJson, predict } from './model';

const FIXTURE = resolve(__dirname, '../../../tests/fixtures/parity/fit.json');
const model = modelFromJson(modelJson);

const truth = cloneModel(model);
truth.filaments[2].mut = truth.filaments[2].mut.map((x) => x * 1.7) as RGB;
truth.filaments[3].mut = truth.filaments[3].mut.map((x) => x * 0.8) as RGB;
const mk = (
  slots: number[],
  ratios: number[],
  angle: number,
  seed: number,
): Observation => ({
  slots,
  ratios,
  angle,
  measuredLin: predict(truth, slots, ratios, angle, 6000, seed) as RGB,
});
const wall = [
  mk([2], [1], 90, 1),
  mk([3], [1], 90, 2),
  mk([4], [1], 90, 3),
  mk([2, 4], [0.5, 0.5], 90, 4),
  mk([2, 3], [0.9, 0.1], 90, 5),
];
const mixed = [
  ...wall,
  mk([1, 2], [0.4, 0.6], 60, 6),
  mk([2, 4], [0.7, 0.3], 30, 7),
];

// The fixtures were written without a prior on mu_t: an infinitely wide one is that fit, to the last bit.
const flat = { priorSigma: Infinity };
const cases: Record<string, () => unknown> = {
  'lm fixed 1200 (wall and slope)': () =>
    fitAll(model, mixed, { ...flat, photons: 1200, seed: 5 }),
  'lm planned 3 dE00 (wall)': () =>
    fitAll(model, wall, { ...flat, mcTarget: 3, seed: 7 }),
};

describe('fit parity (prepare().channel is the former direct calls)', () => {
  it.each(Object.keys(cases))(
    '%s',
    (name) => {
      const got = JSON.parse(JSON.stringify(cases[name]()));
      if (process.env.UPDATE_PARITY) {
        let all: Record<string, unknown> = {};
        try {
          all = JSON.parse(readFileSync(FIXTURE, 'utf8'));
        } catch {
          // first case
        }
        all[name] = got;
        writeFileSync(FIXTURE, `${JSON.stringify(all)}\n`);
        return;
      }
      const want = JSON.parse(readFileSync(FIXTURE, 'utf8'))[name];
      expect(got).toEqual(want);
    },
    300000,
  );
});

describe('fit worker job (1A M4)', () => {
  it('a fit on the Model rebuilt from a structured-cloned snapshot equals the fit on the Model, bitwise', () => {
    const o = { photons: 800, seed: 2 };
    const snap = structuredClone(bakeSnapshot(model));
    expect(fitAll(modelFromSnapshot(snap), wall, o)).toEqual(
      fitAll(model, wall, o),
    );
  }, 300000);
});
