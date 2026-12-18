// The set N stage 3B scoring core (sims/setnScoreLib.ts) on synthetic readings built from the frozen predictions: a
// reading made to equal arm X's value must select X, and a broken pin gives FAILED, never a substitute reference.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  de00,
  hodgesLehmann,
  holm2,
  pairQ,
  scoreSet,
  wilcoxonOneSided,
  type CellReading,
  type PredCell,
} from '../sims/setnScoreLib';

const pred = (
  JSON.parse(
    readFileSync(
      new URL(
        '../../project/research/s3b-setN/predictions.json',
        import.meta.url,
      ),
      'utf8',
    ),
  ) as {
    cells: PredCell[];
  }
).cells;

/** A reading whose own-footing value of `arm` is exactly arm's Rx (any lighting rawK, rawW). */
function fromArm(
  arm: (c: PredCell) => string,
  light = { k: [0.02, 0.03, 0.04], w: [0.6, 0.7, 0.8] },
): Map<string, CellReading> {
  const m = new Map<string, CellReading>();
  for (const c of pred.filter((p) => p.scorable)) {
    const t = c.arms[arm(c)];
    const q = [0, 1, 2].map((i) => (t.Rx[i] - t.RK[i]) / (t.RW[i] - t.RK[i]));
    const rawK = light.k as [number, number, number],
      rawW = light.w as [number, number, number];
    m.set(c.id, {
      id: c.id,
      photos: [
        {
          raw: [0, 1, 2].map((i) => rawK[i] + q[i] * (rawW[i] - rawK[i])) as [
            number,
            number,
            number,
          ],
          rawK,
          rawW,
        },
      ],
    });
  }
  return m;
}

describe('statistics', () => {
  it('Hodges-Lehmann is the median of Walsh averages', () => {
    expect(hodgesLehmann([1, 2, 3])).toBe(2);
    expect(hodgesLehmann([-1, 0, 5])).toBe(1);
  });
  it('exact one-sided Wilcoxon: all positive of n = 8 gives 1/256; mid-ranks and zeros', () => {
    expect(wilcoxonOneSided([1, 2, 3, 4, 5, 6, 7, 8])).toBeCloseTo(1 / 256, 12);
    expect(wilcoxonOneSided([-1, -2, -3, -4, -5, -6, -7, -8])).toBe(1);
    expect(wilcoxonOneSided([0, 0])).toBe(1);
    // ties: |d| = 1, 1 get ranks 1.5, 1.5; both positive: P(W >= 3) = 1/4
    expect(wilcoxonOneSided([1, 1])).toBeCloseTo(1 / 4, 12);
  });
  it('Holm over two: the smaller against 0.025, then the other against 0.05', () => {
    expect(holm2([0.01, 0.04])).toEqual([true, true]);
    expect(holm2([0.03, 0.04])).toEqual([false, false]);
    expect(holm2([0.2, 0.001])).toEqual([false, true]);
  });
  it('the pin pair is undefined when W is not above K', () => {
    expect(
      pairQ([0.3, 0.3, 0.3], [0.5, 0.1, 0.1], [0.4, 0.9, 0.9]),
    ).toBeUndefined();
  });
  it('de00 floors the channels', () => {
    expect(de00([0, 0, 0], [1e-5, 1e-5, 1e-5])).toBe(0);
  });
});

describe('scoreSet on synthetic photos rendered from one arm', () => {
  it('readings equal to TL select TL (D3) and, with E45 on the roofs, select E45 (D2)', () => {
    const r = scoreSet(
      pred,
      fromArm((c) => (c.feature === 'top' ? 'TL' : 'E45')),
    );
    expect(r.tops.readable).toBe(8);
    expect(r.d3).toBe('TL');
    expect(r.roofs.readable).toBe(16);
    expect(r.d2).toBe('E45');
    expect(r.tops.signDiffers).toBe(false);
  });
  it('readings equal to T10 keep T10 and readings equal to R90 keep the 30 degree rule', () => {
    const r = scoreSet(
      pred,
      fromArm((c) => (c.feature === 'top' ? 'T10' : 'R90')),
    );
    expect(r.d3).toBe('T10');
    expect(r.d2).toBe('R90');
  });
  it('is independent of the lighting (the pair cancels it)', () => {
    const a = scoreSet(
      pred,
      fromArm((c) => (c.feature === 'top' ? 'TL' : 'E45')),
    );
    const b = scoreSet(
      pred,
      fromArm((c) => (c.feature === 'top' ? 'TL' : 'E45'), {
        k: [0.05, 0.05, 0.06],
        w: [0.3, 0.35, 0.4],
      }),
    );
    expect(b.tops.hl).toBeCloseTo(a.tops.hl!, 8);
  });
  it('a broken pin gives FAILED for the cell, never a substitute; two failed tops make the family INCONCLUSIVE', () => {
    const m = fromArm((c) => (c.feature === 'top' ? 'TL' : 'E45'));
    const top = pred
      .filter((c) => c.scorable && c.feature === 'top')
      .map((c) => c.id);
    // pin pair broken (W not above K) in one top: that cell is FAILED, the other seven still decide
    const p = m.get(top[0])!.photos[0];
    m.set(top[0], { id: top[0], photos: [{ ...p, rawW: p.rawK }] });
    let r = scoreSet(pred, m);
    expect(r.cells.find((c) => c.id === top[0])!.failed).toBeTruthy();
    expect(r.cells.find((c) => c.id === top[0])!.e).toBeUndefined();
    expect(r.tops.readable).toBe(7);
    expect(r.d3).toBe('TL');
    // a second one with no accepted photo: 6 of 8 readable, below 7: INCONCLUSIVE
    m.delete(top[1]);
    r = scoreSet(pred, m);
    expect(r.tops.readable).toBe(6);
    expect(r.d3).toBe('INCONCLUSIVE');
  });

  it('G3 is per cell: a window missing from one photo drops that photo from that cell only; a cell in no photo fails alone', () => {
    const m = fromArm((c) => (c.feature === 'top' ? 'TL' : 'E45'));
    const top = pred
      .filter((c) => c.scorable && c.feature === 'top')
      .map((c) => c.id);
    // a second photo of the same view for the first top: its window failed G3 there, so it is not listed; the cell is
    // read from the photo that has it, and every other cell is untouched
    const r1 = m.get(top[0])!;
    m.set(top[0], { id: top[0], photos: [r1.photos[0]] });
    const a = scoreSet(pred, m);
    expect(a.cells.find((c) => c.id === top[0])!.e).toBeDefined();
    expect(a.tops.readable).toBe(8);
    // the only photo of another top failed G3 for it: that cell FAILED, the others (also those of its photo) read
    m.delete(top[1]);
    const b = scoreSet(pred, m);
    expect(b.cells.find((c) => c.id === top[1])!.failed).toBeTruthy();
    expect(b.tops.readable).toBe(7);
    expect(b.d3).toBe('TL');
  });
});
