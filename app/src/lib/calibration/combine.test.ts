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
  it('a cell missing in one photo uses the others; a nub that had to fall back is never used', () => {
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
  });
  it('a cell with no clean reading in any photo is unreadable, not read "from all" (Dec 13 rule)', () => {
    const d = combineMeasurements([
      [nub(2, [0.5, 0.5, 0.5], 'w')],
      [nub(2, [0.7, 0.7, 0.7], 'w')],
    ]);
    expect(d.nubs).toHaveLength(0);
    expect(d.unreadable).toEqual([2]);
    // a cell asked for that no photo has at all is unreadable too; before any photo is loaded nothing is asked
    const e = combineMeasurements([[nub(0, [0.2, 0.2, 0.2])]], [0, 1]);
    expect(e.unreadable).toEqual([1]);
    expect(combineMeasurements([[]], [0, 1]).unreadable).toEqual([]);
  });
  it('G6: three photos with one outlier raise the disagreement flag but keep every photo; the value is the median', () => {
    const withSe = (index: number, v: number): MeasuredNub => ({
      ...nub(index, [v, v, v]),
      se: [0.005, 0.005, 0.005],
    });
    const c = combineMeasurements([
      [withSe(0, 0.2)],
      [withSe(0, 0.205)],
      [withSe(0, 0.4)],
      [],
    ]);
    expect(c.nubs[0].lin[0]).toBeCloseTo(0.205);
    expect(c.disagree.has(0)).toBe(true);
    // agreeing photos: no flag
    const ok = combineMeasurements([
      [withSe(0, 0.2)],
      [withSe(0, 0.203)],
      [withSe(0, 0.198)],
    ]);
    expect(ok.disagree.size).toBe(0);
  });
  it('photos without cells (not loaded yet) are ignored', () => {
    const c = combineMeasurements([[nub(0, [0.2, 0.2, 0.2])], []]);
    expect(c.nubs).toHaveLength(1);
    expect(c.spread.size).toBe(0);
  });
});
