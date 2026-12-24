// The back of the card reads every cell mirrored while the strips look the same (cardSide.ts).
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import type { RGB } from '../color';
import { mulberry32 } from '../rng';
import { planCard, type CardPlan } from './card';
import { detectCard } from './cardDetect';
import { measureCard } from './cardMeasure';
import { cardSide, type CardSide } from './cardSide';
import { GUARD_ALPHA } from './guards';
import type { MeasuredNub } from './measure';
import { hexToLin } from '../color';
import { renderCardPhoto } from '../../../tests/helpers/cardPhoto';

/** The default set, subsets of it (few colours, odd column counts) and a set without black. */
const SETS: Record<string, number[] | undefined> = {
  cmykw: undefined,
  cmyw: [1, 2, 3, 5],
  cmy: [1, 2, 3],
  yw: [3, 5],
  kw: [4, 5],
  mykw: [2, 3, 4, 5],
  one: [1],
};
const plans = Object.fromEntries(
  Object.entries(SETS).map(([k, v]) => [k, planCard(v)]),
);

const where = (p: CardPlan, i: number) => {
  const n = p.nubs[i];
  const [row, col] =
    p.cols % 2 === 0
      ? [n.row, p.cols - 1 - n.col]
      : [p.rows - 1 - n.row, n.col];
  return p.nubs.slice(0, p.cells).find((m) => m.row === row && m.col === col);
};

/**
 * A print that differs from the estimate: every filament's channel is off by a factor exp(err N(0,1)) (so the error is
 * shared by the cells that hold it), each cell by a third of that again, plus 1 % reading noise.
 */
function readings(
  p: CardPlan,
  err: number,
  rnd: () => number,
  back: boolean,
): MeasuredNub[] {
  const g = () =>
    Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const off = new Map<number, number[]>(
    p.available.map((s) => [s, [g(), g(), g()].map((x) => x * err)]),
  );
  const truth = p.nubs.slice(0, p.cells).map((n) => {
    const lin = hexToLin(n.hex);
    return lin.map((v, c) => {
      const f = n.recipe.slots.reduce(
        (a, s, j) => a + n.recipe.ratios[j] * off.get(s)![c],
        0,
      );
      return v * Math.exp(f + (g() * err) / 3);
    }) as RGB;
  });
  const base = hexToLin('#151515');
  return truth.map((_, i) => {
    const seen = back ? where(p, i) : p.nubs[i];
    const v = (seen ? truth[seen.index] : base).map(
      (x) => x * (1 + 0.01 * g()),
    ) as RGB;
    return { index: i, raw: v, lin: v, se: v.map((x) => x * 0.005) as RGB };
  });
}

function rates(p: CardPlan, err: number, back: boolean, trials = 300) {
  const rnd = mulberry32(7);
  const n: Record<CardSide, number> = { front: 0, back: 0, unknown: 0 };
  for (let t = 0; t < trials; t++)
    n[cardSide(readings(p, err, rnd, back), p).side]++;
  return {
    front: n.front / trials,
    back: n.back / trials,
    unknown: n.unknown / trials,
  };
}

describe('which face of the card is in the photo', () => {
  const ERRORS = [0.1, 0.3, 0.6, 1.2];
  it('a front photo is called the back less often than the error rate, at any estimate error', () => {
    for (const [name, p] of Object.entries(plans))
      for (const e of ERRORS)
        expect(rates(p, e, false).back, `${name} ${e}`).toBeLessThanOrEqual(
          GUARD_ALPHA,
        );
  });
  it('a back photo is called the back with a good estimate, and never passes as the front', () => {
    expect(rates(plans.cmykw, 0.1, true).back).toBeGreaterThan(0.99);
    expect(rates(plans.cmykw, 0.3, true).back).toBeGreaterThan(0.8);
    for (const [name, p] of Object.entries(plans))
      for (const e of ERRORS)
        expect(rates(p, e, true).front, `${name} ${e}`).toBeLessThanOrEqual(
          GUARD_ALPHA,
        );
  });
  it('says it cannot tell with one colour or too few pairs', () => {
    for (const name of ['one', 'kw']) {
      const p = plans[name];
      const r = rnd1(p);
      expect(r.side, name).toBe('unknown');
    }
  });
  it('says it cannot tell when the estimate says nothing about the side', () => {
    const p = plans.cmykw;
    const flat = {
      ...p,
      nubs: p.nubs.map((n) => ({ ...n, lab: p.nubs[0].lab })),
    };
    expect(cardSide(readings(p, 0.1, mulberry32(1), true), flat).side).toBe(
      'unknown',
    );
  });
  const rnd1 = (p: CardPlan) =>
    cardSide(readings(p, 0.1, mulberry32(1), true), p);

  it('a synthetic photo of the front passes; mirrored (the back), the card is still found and called the back', () => {
    for (const name of ['cmykw', 'cmyw']) {
      const p = plans[name];
      for (const back of [false, true]) {
        const png = PNG.sync.read(renderCardPhoto(p, { shift: true }).png);
        const { width, height, data } = png;
        // the back of a card with an even number of columns is the front's photo, left and right exchanged
        if (back)
          for (let y = 0; y < height; y++)
            data
              .subarray(y * width * 4, (y + 1) * width * 4)
              .set(
                Buffer.from(
                  new Uint32Array(
                    data.buffer.slice(
                      data.byteOffset + y * width * 4,
                      data.byteOffset + (y + 1) * width * 4,
                    ),
                  ).reverse().buffer,
                ),
              );
        const image = { width, height, data };
        const d = detectCard(image, p);
        const m = measureCard(
          { image, corners: d.corners!, cornerCov: d.cov },
          p,
        );
        expect(cardSide(m.nubs, p).side, name).toBe(back ? 'back' : 'front');
      }
    }
  });

  it('the four accepted photos of the printed Dec 13 card (recorded readings) are not called the back', () => {
    const shots = JSON.parse(
      readFileSync(
        new URL(
          '../../../../project/test-prints/card-2026-12-13/intake/measured-dll.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ) as { photo: string; nubs: MeasuredNub[] }[];
    expect(shots).toHaveLength(4);
    for (const s of shots)
      expect(cardSide(s.nubs, plans.cmykw).side, s.photo).toBe('front');
  });
});
