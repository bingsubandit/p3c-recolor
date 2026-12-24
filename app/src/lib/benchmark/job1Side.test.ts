// The side check of the job-1 photos (job1Side.ts) on the evaluation cards as printed (the final plate's plans), with
// synthetic readings around the estimate's frozen prediction. The error rates are the ones preregistration Amendment 4
// states. The two error sizes are development data of the opened Dec 13 card:
//  - per-cell error of the estimate: median 9.23 dE00 (data/benchmark/production/latest/report.md, estimate, all);
//  - standard error of a reading: the median relSe of its cells (card-2026-12-13/intake/measured-current.json).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rebuildCardPlan, type CardPlan } from '../calibration/card';
import { PHOTO_SD_DE00 } from '../calibration/cardCoverage';
import { cardSide, type CardSide } from '../calibration/cardSide';
import { GUARD_ALPHA } from '../calibration/guards';
import type { MeasuredNub } from '../calibration/measure';
import { labToLin, type Lab, type RGB } from '../color';
import { mulberry32 } from '../rng';
import { recipeIndexOf } from './evalPlate';
import { sidePlan } from './job1Side';
import { CONVENTION_PRIMARY } from './score';

const ROOT = new URL('../../../../', import.meta.url);
const json = (path: string) =>
  JSON.parse(readFileSync(new URL(path, ROOT), 'utf8'));
const FREEZE = 'data/benchmark/production/eval-2b/freeze/';
const PLATE = 'project/test-prints/eval-2b-job1/final/';

const ESTIMATE_DE00 = 9.23;
/** median of a chi with 3 degrees of freedom: median Lab distance per unit standard deviation per channel */
const CHI3_MEDIAN = 1.5382;

const median = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1];
const relSe = [0, 1, 2].map((c) =>
  median(
    (
      json(
        'project/test-prints/card-2026-12-13/intake/measured-current.json',
      ) as {
        nubs: { index: number; relSe?: number[] }[];
      }[]
    ).flatMap((s) =>
      s.nubs.flatMap((n) => (n.index < 16 && n.relSe ? [n.relSe[c]] : [])),
    ),
  ),
);

const estimate = json(`${FREEZE}freeze-estimate.json`);
const recipes = json(`${FREEZE}recipes-v2.json`);
const cards = (['A', 'B'] as const).map((name) => {
  const plan = rebuildCardPlan(
    readFileSync(new URL(`${PLATE}plan_${name}.json`, ROOT), 'utf8'),
  );
  const cellRecipe = plan.nubs.slice(0, plan.cells).map((n) =>
    recipeIndexOf(recipes, {
      slots: n.recipe.slots,
      ratios: n.recipe.ratios,
    }),
  );
  return { name, plan: sidePlan(plan, cellRecipe, estimate) };
});

/** `k` times both error sizes (and the photo scatter); `back`: every cell is seen at its mirrored position. */
function rates(plan: CardPlan, k: number, back: boolean, trials = 4000) {
  const rnd = mulberry32(20261224);
  const g = () =>
    Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const { bK, bW } = CONVENTION_PRIMARY;
  const se = relSe.map((v, c) => k * v * (bW[c] - bK[c])) as RGB;
  const cells = plan.nubs.slice(0, plan.cells);
  const n: Record<CardSide, number> = { front: 0, back: 0, unknown: 0 };
  for (let t = 0; t < trials; t++) {
    const print = cells.map(
      (cell) =>
        cell.lab.map(
          (v) => v + ((k * ESTIMATE_DE00) / CHI3_MEDIAN) * g(),
        ) as Lab,
    );
    const nubs: MeasuredNub[] = cells.map((cell, i) => {
      // two rows of 8: the back shows the columns of a row in reverse order
      const seen = back
        ? cells.findIndex(
            (m) => m.row === cell.row && m.col === plan.cols - 1 - cell.col,
          )
        : i;
      const scatter = print[seen].map(
        (v) => v + ((k * PHOTO_SD_DE00) / Math.sqrt(3)) * g(),
      ) as Lab;
      const lin = labToLin(scatter).map((v, c) =>
        Math.max(1e-5, v + se[c] * g()),
      ) as RGB;
      return { index: i, raw: lin, lin, se };
    });
    n[cardSide(nubs, plan).side]++;
  }
  return {
    front: n.front / trials,
    back: n.back / trials,
    unknown: n.unknown / trials,
  };
}

describe('the side check on the job-1 cards', () => {
  it('rarely refuses a front photo and never passes a back photo, at the expected errors and at twice them', () => {
    const out = [];
    for (const { name, plan } of cards)
      for (const k of [1, 2]) {
        expect(plan.cols % 2).toBe(0);
        const front = rates(plan, k, false);
        const back = rates(plan, k, true);
        out.push({ name, k, front, back });
        expect(front.back, `${name} x${k}`).toBeLessThanOrEqual(GUARD_ALPHA);
        expect(back.front, `${name} x${k}`).toBeLessThanOrEqual(GUARD_ALPHA);
      }
    console.log(JSON.stringify({ relSe, out }));
  }, 600_000);
});
