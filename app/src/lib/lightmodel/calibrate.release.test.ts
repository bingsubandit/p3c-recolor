import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RGB } from '../color';
import modelJson from '../../../tests/fixtures/historical/model_cone.json';
import { fitAll, type Observation } from './calibrate';
import { cloneModel, modelFromJson, predict } from './model';

// written by the code of main BEFORE the release option existed (UPDATE_PARITY=1); the observations carry an
// out-of-range flag that this code must ignore unless the option is on
const FIXTURE = resolve(
  __dirname,
  '../../../tests/fixtures/parity/release-off.json',
);
const model = modelFromJson(modelJson);
const truth = cloneModel(model);
truth.filaments[2].mut = truth.filaments[2].mut.map((x) => x * 1.7) as RGB;
truth.filaments[3].mut = truth.filaments[3].mut.map((x) => x * 0.8) as RGB;
const mk = (slots: number[], ratios: number[], seed: number): Observation => ({
  slots,
  ratios,
  angle: 90,
  measuredLin: predict(truth, slots, ratios, 90, 6000, seed) as RGB,
});
const wall = [
  mk([2], [1], 1),
  mk([3], [1], 2),
  mk([4], [1], 3),
  mk([2, 4], [0.5, 0.5], 4),
  mk([2, 3], [0.9, 0.1], 5),
];
wall[0] = {
  ...wall[0],
  measuredLin: [wall[0].measuredLin[0], wall[0].measuredLin[1], 1e-5],
  outOfRange: [2],
};

const cases: Record<string, () => unknown> = {
  coord: () => fitAll(model, wall, { rounds: 2, mcTarget: 3, seed: 5 }),
  lm: () =>
    fitAll(model, wall, { search: 'lm', rounds: 2, mcTarget: 3, seed: 7 }),
};

describe('release option off', () => {
  it.each(Object.keys(cases))(
    'is bit-identical to the code without it (%s)',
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
