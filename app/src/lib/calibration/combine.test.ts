import { describe, expect, it } from 'vitest';
import { combineMeasurements } from './combine';
import type { MeasuredNub } from './measure';
import type { RGB } from '../color';

const nub = (index: number, lin: RGB, warning?: string): MeasuredNub => ({
  index,
  raw: lin,
  lin,
  perNub: !warning,
  ...(warning ? { warning } : {}),
});

describe('combineMeasurements', () => {
  it('one photo is returned as is, without a spread', () => {
    const c = combineMeasurements([[nub(0, [0.2, 0.3, 0.4])]]);
    expect(c.nubs[0].lin).toEqual([0.2, 0.3, 0.4]);
    expect(c.spread.size).toBe(0);
  });
  it('two photos: the mean in linear light, with their dE00 as the spread', () => {
    const c = combineMeasurements([
      [nub(0, [0.2, 0.2, 0.2])],
      [nub(0, [0.3, 0.4, 0.2])],
    ]);
    expect(c.nubs[0].lin[0]).toBeCloseTo(0.25);
    expect(c.nubs[0].lin[1]).toBeCloseTo(0.3);
    expect(c.nubs[0].lin[2]).toBeCloseTo(0.2);
    expect(c.spread.get(0)).toBeGreaterThan(0);
  });
  it('three photos: the per-channel median, so one bad photo does not move the cell; the spread is the largest pair', () => {
    const c = combineMeasurements([
      [nub(0, [0.2, 0.2, 0.2])],
      [nub(0, [0.21, 0.19, 0.2])],
      [nub(0, [0.9, 0.9, 0.9])],
    ]);
    expect(c.nubs[0].lin).toEqual([0.21, 0.2, 0.2]);
    expect(c.spread.get(0)!).toBeGreaterThan(30);
  });
  it('a cell missing in one photo uses the others; a cell that fell back is read from the photos where it did not', () => {
    const c = combineMeasurements([
      [
        nub(0, [0.2, 0.2, 0.2]),
        nub(1, [0.5, 0.5, 0.5], 'glare; using the card'),
      ],
      [nub(1, [0.3, 0.3, 0.3])],
      [
        nub(0, [0.4, 0.4, 0.4]),
        nub(1, [0.7, 0.7, 0.7], 'glare; using the card'),
      ],
    ]);
    expect(c.nubs.map((n) => n.index)).toEqual([0, 1]);
    expect(c.nubs[0].lin[0]).toBeCloseTo(0.3); // mean of the two photos that have it
    expect(c.nubs[1].lin).toEqual([0.3, 0.3, 0.3]); // only the clean one
    expect(c.spread.has(1)).toBe(false);
    // fell back in every photo: all are used
    const d = combineMeasurements([
      [nub(2, [0.5, 0.5, 0.5], 'w')],
      [nub(2, [0.7, 0.7, 0.7], 'w')],
    ]);
    expect(d.nubs[0].lin[0]).toBeCloseTo(0.6);
  });
  it('photos without cells (not loaded yet) are ignored', () => {
    const c = combineMeasurements([[nub(0, [0.2, 0.2, 0.2])], []]);
    expect(c.nubs).toHaveLength(1);
    expect(c.spread.size).toBe(0);
  });
});
