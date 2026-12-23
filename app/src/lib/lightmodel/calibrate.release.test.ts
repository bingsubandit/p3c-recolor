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

const opts = { rounds: 2, photons: 3000, seed: 5 };
/** yellow's blue channel truly reflects little; its solid reading is clipped to the floor, its mixtures are not */
const dim = cloneModel(model);
dim.filaments[2].alb[2] = 0.3;
const read = (
  slots: number[],
  ratios: number[],
  seed: number,
): Observation => ({
  slots,
  ratios,
  angle: 90,
  measuredLin: predict(dim, slots, ratios, 90, 20000, seed) as RGB,
});
const solid = read([2], [1], 1);
const clipped: Observation[] = [
  {
    ...solid,
    measuredLin: [solid.measuredLin[0], solid.measuredLin[1], 1e-5],
    outOfRange: [2],
  },
  read([3], [1], 2),
  read([4], [1], 3),
  read([2, 4], [0.5, 0.5], 4),
  read([2, 4], [0.2, 0.8], 5),
  read([2, 3], [0.9, 0.1], 6),
];

describe('release option on', () => {
  it.each(['coord', 'lm'] as const)(
    'changes nothing without an out-of-range channel (%s)',
    (search) => {
      const obs = clipped.map(({ outOfRange: _, ...o }) => o);
      const off = fitAll(model, obs, { ...opts, search });
      const on = fitAll(model, obs, {
        ...opts,
        search,
        releaseOutOfRange: { references: [3, 4] },
      });
      expect(on).toEqual(off);
    },
    300000,
  );
  it.each(['coord', 'lm'] as const)(
    'recovers an out-of-range albedo better than the exact inversion (%s)',
    (search) => {
      const err = (releaseOutOfRange?: { references: number[] }) =>
        Math.abs(
          fitAll(model, clipped, { ...opts, search, releaseOutOfRange }).model
            .filaments[2].alb[2] - 0.3,
        );
      const on = err({ references: [3, 4] });
      expect(on).toBeLessThan(err());
      expect(on).toBeLessThan(0.15);
    },
    300000,
  );
  it('never releases a black or white reference filament, whatever its strip reads', () => {
    // the strips of the black (3) and white (4) reference are flagged, as a raw 0 would flag them
    const obs = clipped.map((o) =>
      o.slots.length === 1 && o.slots[0] >= 3
        ? { ...o, outOfRange: [0, 1, 2] }
        : { ...o, outOfRange: undefined },
    );
    const off = fitAll(model, obs, opts);
    const on = fitAll(model, obs, {
      ...opts,
      releaseOutOfRange: { references: [3, 4] },
    });
    expect(on).toEqual(off);
  }, 300000);
});
