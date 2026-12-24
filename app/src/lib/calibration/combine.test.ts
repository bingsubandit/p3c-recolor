import { describe, expect, it } from 'vitest';
import { combineMeasurements } from './combine';
import type { MeasuredNub } from './measure';
import type { RGB } from '../color';

/** cells 1..n that all photos agree on within a little lighting scatter (context for the pooled sigma_b of 3 or more photos) */
const context = (photo: number, n = 15): MeasuredNub[] =>
  Array.from({ length: n }, (_, k) => {
    const v = 0.2 + 0.02 * k;
    const f = 1 + 0.01 * Math.sin(7 * k + 3 * photo);
    return nub(k + 1, [v * f, v * (2 - f), v]);
  });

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
    // geometric mean per channel (the mean in natural-log linear light; Dec 15, was the arithmetic mean 0.25, 0.3, 0.2)
    expect(c.nubs[0].lin[0]).toBeCloseTo(Math.sqrt(0.2 * 0.3));
    expect(c.nubs[0].lin[1]).toBeCloseTo(Math.sqrt(0.2 * 0.4));
    expect(c.nubs[0].lin[2]).toBeCloseTo(0.2);
    expect(c.spread.get(0)).toBeGreaterThan(0);
  });
  it('three photos: one bad photo does not move the cell (its reading is set aside as glare); the spread is the largest pair', () => {
    // Dec 15: the pooled sigma_b needs other cells to look at, so 15 agreeing cells were added (old: the cell alone,
    // exact per-channel median [0.21, 0.2, 0.2]; new: the outlier is dropped and the other two are averaged)
    const c = combineMeasurements([
      [nub(0, [0.2, 0.2, 0.2]), ...context(1)],
      [nub(0, [0.21, 0.19, 0.2]), ...context(2)],
      [nub(0, [0.9, 0.9, 0.9]), ...context(3)],
    ]);
    expect(c.nubs[0].lin[0]).toBeCloseTo(Math.sqrt(0.2 * 0.21), 3);
    expect(c.nubs[0].lin[1]).toBeCloseTo(Math.sqrt(0.2 * 0.19), 3);
    expect(c.nubs[0].lin[2]).toBeCloseTo(0.2, 3);
    expect(c.dropped).toEqual([{ cell: 0, photo: 3, kind: 'glare' }]);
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
    expect(c.nubs[0].lin[0]).toBeCloseTo(Math.sqrt(0.2 * 0.4)); // (geometric) mean of the two photos that have it; old: 0.3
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
  it('G6: two photos that disagree beyond lighting scatter raise the flag and keep both readings; a third photo makes the outlier a set-aside reading instead', () => {
    const withSe = (index: number, v: number): MeasuredNub => ({
      ...nub(index, [v, v, v]),
      se: [0.005, 0.005, 0.005],
    });
    // Dec 15: sigma_b is pooled over cells, so 15 agreeing cells are added to each photo (old: the cell alone)
    const ctx = (k: number) =>
      context(k).map((n) => ({ ...n, se: [0.005, 0.005, 0.005] as RGB }));
    const two = combineMeasurements([
      [withSe(0, 0.2), ...ctx(1)],
      [withSe(0, 0.4), ...ctx(2)],
    ]);
    expect(two.disagree.has(0)).toBe(true);
    expect(two.dropped).toEqual([]); // a colourless difference of two photos is not attributable to either
    expect(two.nubs[0].lin[0]).toBeCloseTo(Math.sqrt(0.2 * 0.4));
    // old: three photos [0.2, 0.205, 0.4] gave disagree true and the median 0.205; now the 0.4 is glare (set aside,
    // the cell is read from the other two) and the photos left agree
    const c = combineMeasurements([
      [withSe(0, 0.2), ...ctx(1)],
      [withSe(0, 0.205), ...ctx(2)],
      [withSe(0, 0.4), ...ctx(3)],
      [],
    ]);
    expect(c.dropped).toEqual([{ cell: 0, photo: 3, kind: 'glare' }]);
    expect(c.nubs[0].lin[0]).toBeCloseTo(Math.sqrt(0.2 * 0.205), 3);
    expect(c.disagree.has(0)).toBe(false);
    // agreeing photos: no flag
    const ok = combineMeasurements([
      [withSe(0, 0.2), ...ctx(1)],
      [withSe(0, 0.203), ...ctx(2)],
      [withSe(0, 0.198), ...ctx(3)],
    ]);
    expect(ok.disagree.size).toBe(0);
  });
  it('photos without cells (not loaded yet) are ignored', () => {
    const c = combineMeasurements([[nub(0, [0.2, 0.2, 0.2])], []]);
    expect(c.nubs).toHaveLength(1);
    expect(c.spread.size).toBe(0);
  });
});
