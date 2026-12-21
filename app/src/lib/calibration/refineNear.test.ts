// Dec 21 (b): the near candidates of a palette target are refined, then the optimizer picks again from the refined values.
import { defaultModel } from '../../../tests/fixtures/historical/ownerFit';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hexToLin, type RGB } from '../color';
import { cloneModel } from '../lightmodel/model';
import {
  defaultTable,
  optimizeColor,
  rankedCandidates,
  recipeKey,
} from '../optimizer';
import { inContention } from './nearCandidates';
import {
  clearRefineCache,
  nearRecipes,
  requestRefine,
  setRefineDeps,
  tick,
} from './refine';
import {
  applyCalibration,
  currentCalibration,
  resetCalibration,
  type Calibration,
} from './store';

const cal = (): Calibration => ({
  model: cloneModel(defaultModel),
  table: {
    ...defaultTable,
    version: 'fitted',
    recipes: defaultTable.recipes.map((r) => ({
      ...r,
      lin: r.lin.map((l) => [...l]),
    })),
  },
  meta: { fittedAt: '2026-12-21T00:00:00.000Z' },
});
const HEX = '#6a8f3c';

let restore: () => void;
beforeEach(async () => {
  clearRefineCache();
  await resetCalibration();
  restore = setRefineDeps({ debounceMs: 0 });
});
afterEach(async () => {
  restore();
  await resetCalibration();
});

describe('near candidates of a target', () => {
  it('are the best plus the entries the noise leaves in contention, and fewer once refined', async () => {
    await applyCalibration(cal(), false);
    const c = currentCalibration()!;
    const near = nearRecipes(c, { hexes: [HEX] });
    const ranked = rankedCandidates(HEX, 0);
    expect(near.length).toBeGreaterThan(1);
    expect(near.length).toBeLessThan(ranked.length);
    expect(recipeKey(near[0])).toBe(recipeKey(ranked[0].recipe));
    // every near entry costs less than every excluded one
    const keep = new Set(near.map(recipeKey));
    const worstKept = Math.max(
      ...ranked.filter((r) => keep.has(r.key)).map((r) => r.cost),
    );
    const bestDropped = Math.min(
      ...ranked.filter((r) => !keep.has(r.key)).map((r) => r.cost),
    );
    expect(worstKept).toBeLessThanOrEqual(bestDropped);
    const fine = inContention(ranked, () => 0.43);
    expect(fine.length).toBeLessThan(near.length);
  });
});

describe('refine then pick again', () => {
  it('re-bakes a near candidate and the optimizer then chooses it when the refined winner was a noise artefact', async () => {
    await applyCalibration(cal(), false);
    const c = currentCalibration()!;
    const ranked = rankedCandidates(HEX, 0);
    const best = ranked[0];
    const near = nearRecipes(c, { hexes: [HEX] }).filter(
      (r) => recipeKey(r) !== best.key,
    );
    expect(near.length).toBeGreaterThan(0);
    const runnerUp = near[0];
    expect(optimizeColor(HEX, { simplicityPenalty: 0 }).best.recipe).toEqual(
      best.recipe,
    );
    // the refined bake says: the old winner is far from the target, the runner-up is on it
    const requested: string[] = [];
    const truth = hexToLin(HEX) as RGB;
    setRefineDeps({
      bake: async (_m, specs) =>
        specs.map((s) => {
          const k = recipeKey({
            slots: s.comps.map((x) => x + 1),
            ratios: s.ratios,
          });
          requested.push(k);
          if (k === best.key) return [0.9, 0.05, 0.05] as RGB;
          if (k === recipeKey(runnerUp)) return truth;
          return defaultTable.recipes.find(
            (t) => recipeKey({ slots: t.c, ratios: t.r }) === k,
          )!.lin[0] as RGB;
        }),
    });
    // the palette uses only the old winner; the runner-up is refined because it is near
    requestRefine([best.recipe], { hexes: [HEX], lambda: 0 });
    await tick();
    expect(requested).toContain(recipeKey(runnerUp));
    expect(requested.length).toBeGreaterThan(1);
    expect(optimizeColor(HEX, { simplicityPenalty: 0 }).best.recipe).toEqual(
      runnerUp,
    );
  });
});
