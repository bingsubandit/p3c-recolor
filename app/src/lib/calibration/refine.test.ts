import { defaultModel } from '../../../tests/fixtures/historical/ownerFit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RGB } from '../color';
import { cloneModel } from '../lightmodel/model';
import { defaultTable, recipeKey, table as liveTable } from '../optimizer';
import type { Recipe } from '../types';
import { bake90 } from '../lightmodel/bakeCore';
import { engineModel } from '../lightmodel/engine';
import {
  bakeRefined,
  calibrationKey,
  clearRefineCache,
  getRefine,
  holdRefine,
  mergeRefined,
  planRefine,
  refinable,
  refineCacheSize,
  requestRefine,
  setRefineDeps,
  subscribeRefine,
  tick,
} from './refine';
import {
  applyCalibration,
  currentCalibration,
  resetCalibration,
  type Calibration,
} from './store';

// A calibration with its own (copied) table: refine works on the 90-degree column of the recipes it is asked for.
const recipe = (i: number): Recipe => {
  const t = defaultTable.recipes[i];
  return { slots: [...t.c], ratios: [...t.r] };
};
const R = [recipe(100), recipe(300), recipe(900), recipe(1500)];
const cal = (over: Partial<Calibration> = {}): Calibration => ({
  model: cloneModel(defaultModel),
  table: {
    ...defaultTable,
    version: 'fitted',
    recipes: defaultTable.recipes.map((r) => ({
      ...r,
      lin: r.lin.map((l) => [...l]),
    })),
  },
  meta: { fittedAt: '2026-12-13T00:00:00.000Z' },
  ...over,
});
const lin90 = (c: Calibration, r: Recipe) =>
  c.table.recipes.find(
    (t) => recipeKey({ slots: t.c, ratios: t.r }) === recipeKey(r),
  )!.lin;
const fake =
  (log: number[][][] = []) =>
  async (_m: unknown, specs: { comps: number[]; ratios: number[] }[]) => {
    log.push(specs.map((s) => s.comps));
    return specs.map((_, i) => [0.1 + i / 100, 0.2, 0.3] as RGB);
  };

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

describe('which recipes get refined', () => {
  it('lists the distinct used recipes that the table holds and nothing else', () => {
    const c = cal();
    const ghost: Recipe = { slots: [1, 2], ratios: [0.123, 0.877] };
    const items = planRefine(c, [R[0], R[1], R[0], ghost]);
    expect(items.map((i) => i.key)).toEqual([recipeKey(R[0]), recipeKey(R[1])]);
    // the spec is 0-based, as the bake takes it
    expect(items[0].spec).toEqual({
      comps: R[0].slots.map((s) => s - 1),
      ratios: R[0].ratios,
    });
  });
  it('skips what the calibration lists as refined, and ignores that list for other optics', () => {
    const c = cal();
    const key = calibrationKey(c);
    c.meta.refined = { key, recipes: [recipeKey(R[0])] };
    expect(planRefine(c, R.slice(0, 2)).map((i) => i.key)).toEqual([
      recipeKey(R[1]),
    ]);
    c.meta.refined = { key: 'other', recipes: [recipeKey(R[0])] };
    expect(planRefine(c, R.slice(0, 2))).toHaveLength(2);
  });
  it('plans nothing for what cannot be refined', () => {
    expect(planRefine(null, R)).toEqual([]);
    expect(planRefine(cal({ table: defaultTable }), R)).toEqual([]);
    expect(
      planRefine(cal({ meta: { fittedAt: 'x', uncalibrated: true } }), R),
    ).toEqual([]);
    const v2 = cal({ modelV2: {} as never });
    expect(refinable(v2)).toBe(false);
    expect(planRefine(v2, R)).toEqual([]);
  });
  it('the key follows the optics, not the table or the time', () => {
    const a = cal();
    const b = cal({ meta: { fittedAt: 'later' } });
    expect(calibrationKey(a)).toBe(calibrationKey(b));
    const m = cloneModel(defaultModel);
    m.filaments[0].mut = [m.filaments[0].mut[0] * 1.01, 1, 1];
    expect(calibrationKey(cal({ model: m }))).not.toBe(calibrationKey(a));
  });
});

describe('the cache and the merge', () => {
  it('changes the 90-degree column of the refined recipes only, and says so', () => {
    const c = cal();
    const before = lin90(c, R[0]);
    const v: RGB = [0.5, 0.4, 0.3];
    const m = mergeRefined(c, new Map([[recipeKey(R[0]), v]]));
    const after = lin90(m, R[0]);
    expect(after[0]).toEqual([0.5, 0.4, 0.3]);
    // slope columns are not touched
    expect(after.slice(1)).toEqual(before.slice(1));
    expect(lin90(m, R[1])).toEqual(lin90(c, R[1]));
    expect(m.table.version).toMatch(/fitted \+ 90 deg refined for 1 recipes/);
    expect(m.meta.refined).toEqual({
      key: calibrationKey(c),
      recipes: [recipeKey(R[0])],
    });
    // a second merge does not stack the version note and the same values change nothing
    const m2 = mergeRefined(m, new Map([[recipeKey(R[0]), v]]));
    expect(m2).toBe(m);
    const m3 = mergeRefined(m, new Map([[recipeKey(R[1]), v]]));
    expect(m3.table.version).toBe(
      'fitted + 90 deg refined for 2 recipes (0.43 dE00)',
    );
  });
  it('keeps values per calibration and restores them in a table that lost them', () => {
    const c = cal();
    const v: RGB = [0.5, 0.4, 0.3];
    mergeRefined(c, new Map([[recipeKey(R[2]), v]]));
    expect(refineCacheSize()).toBe(1);
    // the cached recipe is not planned again, a calibration with other optics plans it
    expect(planRefine(c, [R[2]])).toEqual([]);
    const m = cloneModel(defaultModel);
    m.filaments[1].mut = [9, 9, 9];
    expect(planRefine(cal({ model: m }), [R[2]])).toHaveLength(1);
    // a fresh table of the same calibration gets the cached value back
    expect(lin90(mergeRefined(cal()), R[2])[0]).toEqual([0.5, 0.4, 0.3]);
    // and the other optics do not
    expect(lin90(mergeRefined(cal({ model: m })), R[2])[0]).toEqual(
      lin90(cal(), R[2])[0],
    );
  });
});

describe('the controller', () => {
  it('refines the palette recipes after a calibration, then only the new ones', async () => {
    const log: number[][][] = [];
    setRefineDeps({ bake: fake(log) });
    await applyCalibration(cal(), false);
    requestRefine([R[0], R[1]]);
    await tick();
    expect(log).toHaveLength(1);
    expect(log[0]).toEqual(
      [R[0].slots, R[1].slots].map((s) => s.map((x) => x - 1)),
    );
    const c1 = currentCalibration()!;
    expect(lin90(c1, R[0])[0]).toEqual([0.1, 0.2, 0.3]);
    expect(lin90(c1, R[1])[0]).toEqual([0.11, 0.2, 0.3]);
    expect(c1.meta.refined?.recipes).toHaveLength(2);
    // the palette changes: R[1] stays, R[2] is new
    requestRefine([R[1], R[2]]);
    await tick();
    expect(log).toHaveLength(2);
    expect(log[1]).toEqual([R[2].slots.map((x) => x - 1)]);
    expect(currentCalibration()!.meta.refined?.recipes).toHaveLength(3);
    // nothing new: no bake at all
    requestRefine([R[0], R[2]]);
    await tick();
    expect(log).toHaveLength(2);
    expect(getRefine()).toBeNull();
  });
  it('reports progress while it runs and is idle after', async () => {
    const seen: (string | null)[] = [];
    const off = subscribeRefine(() => {
      const p = getRefine();
      seen.push(p ? `${p.done}/${p.total}` : null);
    });
    setRefineDeps({
      bake: async (_m, specs, o) => {
        o.onProgress(1, specs.length);
        return specs.map(() => [0.1, 0.1, 0.1] as RGB);
      },
    });
    await applyCalibration(cal(), false);
    requestRefine([R[0], R[1]]);
    await tick();
    off();
    expect(seen).toEqual(['0/2', '1/2', null]);
  });
  it('does nothing without a calibration and never touches the built-in table', async () => {
    const bake = vi.fn(fake());
    setRefineDeps({ bake });
    requestRefine(R);
    await tick();
    expect(bake).not.toHaveBeenCalled();
    expect(liveTable).toBe(defaultTable);
  });
  it('drops the result when the calibration changed meanwhile, and refines the new one', async () => {
    let release: (v: RGB[]) => void = () => {};
    let n = 0;
    setRefineDeps({
      bake: (_m, specs) =>
        n++ === 0
          ? new Promise<RGB[]>((r) => (release = r))
          : Promise.resolve(specs.map(() => [0.9, 0.9, 0.9] as RGB)),
    });
    const a = cal();
    await applyCalibration(a, false);
    requestRefine([R[0]]);
    const run = tick();
    const m = cloneModel(defaultModel);
    m.filaments[0].mut = [7, 7, 7];
    const b = cal({ model: m });
    await applyCalibration(b, false);
    release([[0.5, 0.5, 0.5]]);
    await run;
    // the new calibration got its own refinement, the old value is not in its table
    expect(lin90(currentCalibration()!, R[0])[0]).toEqual([0.9, 0.9, 0.9]);
  });
  it('a failed bake leaves the table as it was and does not retry in a loop', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bake = vi.fn(async () => {
      throw new Error('boom');
    });
    setRefineDeps({ bake });
    const c = cal();
    await applyCalibration(c, false);
    requestRefine([R[0]]);
    await tick();
    expect(bake).toHaveBeenCalledTimes(1);
    expect(currentCalibration()!.table).toBe(c.table);
    expect(getRefine()).toBeNull();
    warn.mockRestore();
  });
});

describe('a hold while the stored records are replaced', () => {
  it('lets no pass write, running or newly asked for, and runs the request after the release', async () => {
    await applyCalibration(cal(), false);
    const before = currentCalibration();
    let finish!: () => void;
    const log: number[][][] = [];
    setRefineDeps({
      bake: async (m, specs) => {
        if (!log.length) await new Promise<void>((done) => (finish = done));
        return fake(log)(m, specs);
      },
    });
    requestRefine([R[0]]);
    await vi.waitFor(() => expect(finish).toBeDefined());
    const release = holdRefine();
    // the running pass ends during the hold
    finish();
    await vi.waitFor(() => expect(getRefine()).toBeNull());
    requestRefine([R[1]]);
    await tick();
    expect(currentCalibration()).toBe(before);
    expect(log).toHaveLength(1);
    release();
    await vi.waitFor(() =>
      expect(currentCalibration()?.meta.refined?.recipes).toContain(
        recipeKey(R[1]),
      ),
    );
  });
});

describe('the bake', () => {
  it('is the engine at 90 degrees for the given recipes, in order (fixed photons)', async () => {
    const specs = [R[0], R[3]].map((r) => ({
      comps: r.slots.map((s) => s - 1),
      ratios: r.ratios,
    }));
    const m = cloneModel(defaultModel);
    const got = await bakeRefined(m, specs, {
      photons: 300,
      workers: 1,
      signal: new AbortController().signal,
      onProgress: () => {},
    });
    const em = engineModel(m);
    const round = (v: ArrayLike<number>) =>
      Array.from(v).map((x) => Math.round(x * 1e5) / 1e5);
    expect(got.map(round)).toEqual(
      specs.map((s) =>
        round(bake90(em, s.comps, s.ratios, { photons: 300 }, 7)),
      ),
    );
  });
});
