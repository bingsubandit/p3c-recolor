import { expect, it } from 'vitest';
import type { RGB } from '../color';
import { armInputs } from './armInputs';
import { toModelScale, type MeasuredNub } from './measure';

const bases = {
  whiteBase: [0.8, 0.8, 0.8] as RGB,
  blackBase: [0.02, 0.02, 0.02] as RGB,
};
const nub = (index: number, v: number, extra: Partial<MeasuredNub> = {}) => {
  const rel: RGB = [v, v, v];
  const lin = toModelScale(rel, 'kw', bases);
  return { index, raw: lin, lin, rel, relSe: [0.1, 0.1, 0.1] as RGB, ...extra };
};
const all = new Set([0, 1, 2]);

it('keeps the colour cells only and takes the centre of the photos that read them without a warning', () => {
  const out = armInputs(
    { cells: 2 },
    [
      [nub(0, 0.2), nub(1, 0.5), nub(2, 1)],
      [nub(0, 0.4), nub(1, 0.9, { warning: 'glare' }), nub(2, 1)],
    ],
    all,
    bases,
  );
  expect(out.map((n) => n.index)).toEqual([0, 1]);
  expect(out[0].rel![0]).toBeCloseTo(0.3, 12);
  expect(out[0].lin).toEqual(toModelScale(out[0].rel!, 'kw', bases));
  expect(out[0].relSe![0]).toBeCloseTo(0.1 / Math.SQRT2, 12);
  expect(out[1].rel![0]).toBe(0.5);
});

it('takes the median of three photos, and one photo as it is', () => {
  const three = [0.2, 0.25, 0.9].map((v) => [nub(0, v)]);
  expect(armInputs({ cells: 1 }, three, all, bases)[0].rel![0]).toBe(0.25);
  expect(armInputs({ cells: 1 }, [three[2]], all, bases)[0].rel![0]).toBe(0.9);
});

it('centres the model values of readings stored without a relative value', () => {
  const photos = [0.2, 0.4].map((v) => [nub(0, v, { rel: undefined })]);
  const got = armInputs({ cells: 1 }, photos, all, bases)[0];
  expect(got.lin[0]).toBeCloseTo(toModelScale([0.3, 0.3, 0.3], 'kw', bases)[0]);
  expect(got.rel).toBeUndefined();
});

it('takes an accepted cell that every photo warned about from all of them', () => {
  const flagged = [0.2, 0.4].map((v) => [nub(0, v, { warning: 'glare' })]);
  expect(armInputs({ cells: 1 }, flagged, all, bases)[0].rel![0]).toBeCloseTo(
    0.3,
    12,
  );
});
