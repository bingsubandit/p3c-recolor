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

it('keeps the colour cells only and combines the photos that read them without a warning', () => {
  const out = armInputs(
    { cells: 2 },
    [
      [nub(0, 0.3), nub(1, 0.5), nub(2, 1)],
      [nub(0, 0.33), nub(1, 0.9, { warning: 'glare' }), nub(2, 1)],
    ],
    all,
    bases,
  );
  expect(out.map((n) => n.index)).toEqual([0, 1]);
  expect(out[0].rel![0]).toBeGreaterThan(0.3);
  expect(out[0].rel![0]).toBeLessThan(0.33);
  expect(toModelScale(out[0].rel!, 'kw', bases)[0]).toBeCloseTo(
    out[0].lin[0],
    12,
  );
  expect(out[1].rel![0]).toBeCloseTo(0.5, 12);
  expect(out[1].warning).toBeUndefined();
});

it('takes one photo as it is', () => {
  const [got] = armInputs({ cells: 1 }, [[nub(0, 0.9)]], all, bases);
  expect(got.rel![0]).toBeCloseTo(0.9, 12);
  expect(got.relSe![0]).toBeCloseTo(0.1, 12);
  expect(got.lin).toEqual(toModelScale([0.9, 0.9, 0.9], 'kw', bases));
});

it('weights a photo that states a large error less', () => {
  const sure = { relSe: [0.002, 0.002, 0.002] as RGB };
  const unsure = { relSe: [0.1, 0.1, 0.1] as RGB };
  const mix = (a: Partial<MeasuredNub>, b: Partial<MeasuredNub>) =>
    armInputs(
      { cells: 1 },
      [[nub(0, 0.5, a)], [nub(0, 0.56, b)]],
      all,
      bases,
    )[0].rel![0];
  expect(mix(sure, unsure)).toBeLessThan(mix(sure, sure));
  expect(mix(unsure, sure)).toBeGreaterThan(mix(sure, sure));
});

it('lets one bad photo of three move a cell little', () => {
  // the other cells give the between-photo scatter: the photos agree on them
  const photo = (v: number, k: number) => [
    nub(0, v),
    ...[1, 2, 3, 4].map((i) => nub(i, (0.1 + 0.15 * i) * k)),
  ];
  const photos = [photo(0.5, 1), photo(0.51, 1.01), photo(0.9, 0.995)];
  const [got] = armInputs(
    { cells: 5 },
    photos,
    new Set([0, 1, 2, 3, 4]),
    bases,
  );
  expect(got.rel![0]).toBeGreaterThan(0.49);
  expect(got.rel![0]).toBeLessThan(0.53);
});

it('takes an accepted cell that every photo warned about from all of them', () => {
  const flagged = [0.3, 0.32].map((v) => [nub(0, v, { warning: 'glare' })]);
  const [got] = armInputs({ cells: 1 }, flagged, all, bases);
  expect(got.rel![0]).toBeGreaterThan(0.3);
  expect(got.rel![0]).toBeLessThan(0.32);
  expect(got.warning).toBe('glare');
});
