// Sloped faces (plan 3B.3): the preview is linear in the true angle between the flat face, the engine's staircase at
// 30 and 60 degrees and the wall column; the paint takes S under 22.5 degrees, M up to 67.5 and R from there.
// the research numbers below are of the old built-in spools: their set, shipped table and columns
import '../helpers/oldTable';
import genericTable from '../../src/assets/generic_table.json';
import { oldShipped } from '../legacyFiles';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as Cal from '../../src/lib/calibration/store';
import { deltaE00, linToLab, type RGB } from '../../src/lib/color';
import {
  BUILTIN_SET,
  GENERIC_SET,
  modelFromSet,
} from '../../src/lib/filaments';
import { slopeColour, staircaseGeometry } from '../../src/lib/flatTopColour';
import { installFlatTop } from '../../src/lib/flatTopPreview';
import { ESTIMATE_SEED } from '../../src/lib/genericOptics';
import { BAKE_TARGET_DE00 } from '../../src/lib/lightmodel/photonBudget';
import {
  assignmentFor,
  defaultTable,
  installedMidColumn,
  midRecipeFor,
  setMidColumn,
  predictedLin,
  predictedLinRegular,
  predictedLinUnder,
  recipeKey,
  resetTable,
  setTopColumn,
  topRecipeFor,
} from '../../src/lib/optimizer';
import { exportP3C, type TopExportReport } from '../../src/lib/threemf/export';
import { load } from '../../src/lib/threemf/load';
import { flatTopModel } from '../../src/lib/topColumnBake';
import {
  asExported,
  TOP_MID,
  TOP_PAINT,
  topFaceDecision,
} from '../../src/lib/topFaceRule';
import {
  ensureSlopes,
  ensureTopRecipes,
  shippedTopColumn,
} from '../../src/lib/topRecipe';
import type { Recipe } from '../../src/lib/types';
import { fixtureBytes } from '../helpers';

const json = (p: string) =>
  JSON.parse(readFileSync(resolve(__dirname, '../..', p), 'utf8'));
type Slopes = {
  table: string;
  top: [number[], number[]][];
  under: [number[], number[]][];
};
const asset = json('public/legacy/slope_lin.json') as Slopes;
const underFlat = json('public/legacy/under_lin.json').under_lin as number[][];

const model = flatTopModel(
  modelFromSet(BUILTIN_SET, {
    kernel: 'engine',
    mcTarget: BAKE_TARGET_DE00,
    seed: ESTIMATE_SEED,
  }),
);
const indexOf = (r: Recipe) =>
  defaultTable.recipes.findIndex(
    (t) => recipeKey({ slots: t.c, ratios: t.r }) === recipeKey(r),
  );
const wallOf = (r: Recipe) => defaultTable.recipes[indexOf(r)].lin[0] as RGB;
const dE = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  deltaE00(linToLab([a[0], a[1], a[2]]), linToLab([b[0], b[1], b[2]]));

// label, recipe, dE00 of R at 45 degrees against its own wall (research note, table of sliced-depth runs)
const MIXES: [string, Recipe, number][] = [
  ['M60Y40', { slots: [2, 3], ratios: [0.6, 0.4] }, 12.0],
  ['K15W85', { slots: [4, 5], ratios: [0.15, 0.85] }, 7.3],
  ['C35M35Y30', { slots: [1, 2, 3], ratios: [0.35, 0.35, 0.3] }, 8.6],
];

let off: () => void;
beforeAll(async () => {
  off = installFlatTop();
  setTopColumn(shippedTopColumn(oldShipped));
  await ensureTopRecipes([]);
});
afterAll(() => {
  off();
  setTopColumn(null);
  setMidColumn(null);
  resetTable();
});

describe('shipped slope values', () => {
  it('belong to the shipped table and are what the app computes', () => {
    expect(asset.table).toBe(defaultTable.version);
    expect(asset.top).toHaveLength(defaultTable.recipes.length);
    expect(asset.under).toHaveLength(defaultTable.recipes.length);
    for (let i = 3; i < defaultTable.recipes.length; i += 331) {
      const t = defaultTable.recipes[i];
      const r = { slots: t.c, ratios: t.r };
      for (const side of ['top', 'under'] as const)
        [30, 60].forEach((angle, k) =>
          slopeColour(model, r, side, angle).forEach((v, c) =>
            expect(Math.abs(v - asset[side][i][k][c])).toBeLessThan(1e-4),
          ),
        );
    }
  }, 120_000);

  it('belong to the unbranded set’s table and are what the app computes', () => {
    const generic = json('src/assets/generic_slope_lin.json') as Slopes;
    const m = flatTopModel(
      modelFromSet(GENERIC_SET, {
        kernel: 'engine',
        mcTarget: BAKE_TARGET_DE00,
        seed: ESTIMATE_SEED,
      }),
    );
    expect(generic.table).toBe(genericTable.version);
    expect(generic.top).toHaveLength(genericTable.recipes.length);
    expect(generic.under).toHaveLength(genericTable.recipes.length);
    for (let i = 3; i < genericTable.recipes.length; i += 331) {
      const t = genericTable.recipes[i];
      const r = { slots: t.c, ratios: t.r };
      for (const side of ['top', 'under'] as const)
        [30, 60].forEach((angle, k) =>
          slopeColour(m, r, side, angle).forEach((v, c) =>
            expect(Math.abs(v - generic[side][i][k][c])).toBeLessThan(1e-4),
          ),
        );
    }
  }, 120_000);

  it('the staircase is as deep as sliced', () => {
    const r = MIXES[0][1];
    const depth = (a: number, side: 'top' | 'under' = 'top') =>
      staircaseGeometry(model, r, side, a).depth;
    // the wall: its loops alone
    expect(depth(90)).toBeCloseTo(model.depth, 9);
    expect(depth(45)).toBeCloseTo(model.depth + 4 * model.layer, 9);
    expect(depth(45, 'under')).toBeCloseTo(model.depth + 2 * model.layer, 9);
    // a tread wider than the loops
    const w = model.layer / Math.tan((5 * Math.PI) / 180);
    expect(depth(5)).toBeCloseTo(5 * w, 9);
  });
});

describe('preview of a sloped face', () => {
  it('ends at the flat top and the wall column, and passes the values at 30 and 60', () => {
    for (const [, r] of MIXES) {
      const i = indexOf(r);
      expect(predictedLinRegular(r, 0)).toEqual(
        shippedTopColumn(oldShipped)!.get(recipeKey(r)),
      );
      expect(predictedLinUnder(r, 0)).toEqual(underFlat[i]);
      expect(predictedLinRegular(r, 90)).toEqual(wallOf(r));
      expect(predictedLinUnder(r, 90)).toEqual(wallOf(r));
      [30, 60].forEach((a, k) => {
        predictedLinRegular(r, a).forEach((v, c) =>
          expect(v).toBeCloseTo(asset.top[i][k][c], 12),
        );
        predictedLinUnder(r, a).forEach((v, c) =>
          expect(v).toBeCloseTo(asset.under[i][k][c], 12),
        );
      });
    }
  });

  it('is continuous in the angle for one recipe', () => {
    for (const [name, r] of MIXES)
      for (const at of [predictedLinRegular, predictedLinUnder])
        for (let a = 0; a < 90; a += 0.5)
          expect(dE(at(r, a), at(r, a + 0.5)), `${name} ${a}`).toBeLessThan(1);
  });

  it('at 45 degrees agrees with a direct engine run and with the research numbers', () => {
    for (const [name, r, slope] of MIXES) {
      const p = predictedLinRegular(r, 45);
      expect(dE(p, slopeColour(model, r, 'top', 45)), name).toBeLessThan(1.5);
      expect(Math.abs(dE(p, wallOf(r)) - slope), name).toBeLessThan(1.5);
    }
  }, 120_000);

  it('M is the allowed mix nearest at 45 degrees to the wall of R', () => {
    expect(installedMidColumn()!.size).toBe(defaultTable.recipes.length);
    for (const [name, r] of MIXES) {
      const m = midRecipeFor(r)!;
      const allowed = new Set([...r.slots, 5]);
      expect(
        m.recipe.slots.every((s) => allowed.has(s)),
        name,
      ).toBe(true);
      expect(m.de, name).toBeLessThanOrEqual(m.deR);
      // the value it was chosen by is the preview's own at 45 degrees
      expect(
        dE(predictedLinRegular(m.recipe, 45), wallOf(r)),
        name,
      ).toBeCloseTo(m.de, 9);
      for (const t of defaultTable.recipes) {
        if (!t.c.every((s) => allowed.has(s))) continue;
        const c = { slots: t.c, ratios: t.r };
        if (Math.min(...t.r) < Math.min(...m.recipe.ratios, 0.15)) continue;
        expect(dE(predictedLinRegular(c, 45), wallOf(r))).toBeGreaterThan(
          m.de - 1e-9,
        );
      }
    }
  });

  it('shows S under 22.5 degrees, M up to 67.5, R from there and always R from below', () => {
    const r = MIXES[0][1];
    const s = topRecipeFor(r)!.recipe;
    const m = midRecipeFor(r)!.recipe;
    expect(recipeKey(s)).not.toBe(recipeKey(r));
    expect(recipeKey(m)).not.toBe(recipeKey(r));
    for (const a of [0, 10, 22.3])
      expect(predictedLin(r, a)).toEqual(predictedLinRegular(s, a));
    for (const a of [22.5, 45, 67.3])
      expect(predictedLin(r, a)).toEqual(predictedLinRegular(m, a));
    for (const a of [67.5, 75, 90])
      expect(predictedLin(r, a)).toEqual(predictedLinRegular(r, a));
    for (const a of [0, 30, 60]) {
      expect(predictedLinUnder(r, a)).not.toEqual(predictedLinUnder(s, a));
      expect(predictedLinUnder(r, a)).not.toEqual(predictedLinUnder(m, a));
    }
    const before = [0, 30, 60].map((a) => predictedLinUnder(r, a));
    setTopColumn(null);
    setMidColumn(null);
    expect([0, 30, 60].map((a) => predictedLinUnder(r, a))).toEqual(before);
    expect(predictedLin(r, 45)).toEqual(predictedLinRegular(r, 45));
    setTopColumn(shippedTopColumn(oldShipped));
    return ensureTopRecipes([]);
  });

  it('a set without a shipped column computes its own values, straight to the wall until then', async () => {
    const estimate = modelFromSet(BUILTIN_SET, {
      kernel: 'engine',
      mcTarget: BAKE_TARGET_DE00,
      seed: ESTIMATE_SEED,
    });
    await Cal.applyCalibration(
      {
        model: estimate,
        table: { ...defaultTable, version: 'another bake' },
        meta: { fittedAt: '2026-12-25' },
      },
      false,
    );
    try {
      const r = MIXES[0][1];
      const flat = predictedLinRegular(r, 0);
      predictedLinRegular(r, 30).forEach((v, c) =>
        expect(v).toBeCloseTo(flat[c] + (wallOf(r)[c] - flat[c]) / 3, 12),
      );
      await ensureSlopes([r]);
      const m = flatTopModel(estimate);
      predictedLinRegular(r, 30).forEach((v, c) =>
        expect(v).toBeCloseTo(slopeColour(m, r, 'top', 30)[c], 12),
      );
      predictedLinUnder(r, 60).forEach((v, c) =>
        expect(v).toBeCloseTo(slopeColour(m, r, 'under', 60)[c], 12),
      );
    } finally {
      resetTable();
      setTopColumn(shippedTopColumn(oldShipped));
      await ensureTopRecipes([]);
    }
  }, 120_000);
});

// ---- what is painted ------------------------------------------------------------------------------------------

const PROC = { layerHeight: 0.2, firstLayerHeight: 0.2, topColourLayers: 5 };
const R = MIXES[0][1];
const num = (x: number) => +x.toFixed(6);
/** The unpainted cube tipped `deg` about x, placed once or more (extra build items of the same object). */
async function cube(...degs: number[]) {
  const zip = await JSZip.loadAsync(fixtureBytes('unpainted_cube.3mf'));
  const t = await zip.file('3D/3dmodel.model')!.async('string');
  const item = /<item [^>]*\/>/.exec(t)![0];
  const items = degs.map((deg, k) => {
    const c = num(Math.cos((deg * Math.PI) / 180));
    const s = num(Math.sin((deg * Math.PI) / 180));
    return item.replace(
      /transform="[^"]*"/,
      `transform="1 0 0 0 ${c} ${s} 0 ${-s} ${c} ${60 + 60 * k} 100 40"`,
    );
  });
  zip.file('3D/3dmodel.model', t.replace(item, items.join('')));
  return zip.generateAsync({ type: 'uint8array' });
}
async function both(...degs: number[]) {
  const bytes = await cube(...degs);
  const m = await load(bytes);
  const mask = asExported(
    topFaceDecision(m.positions, PROC),
    m.repeats,
    () => 'one',
  );
  let rep: TopExportReport | undefined;
  await exportP3C(await load(bytes), [assignmentFor(1, R)], {
    topRecipe: true,
    onTopReport: (r) => (rep = r),
  });
  const painted = mask.filter((v) => v === TOP_PAINT || v === TOP_MID);
  return { m, mask, rep: rep!, painted };
}

describe('painted faces: the preview decides as the export', () => {
  it('a cube tipped to either side of 22.5 and 67.5 degrees', async () => {
    // tipped by t, the old top is at t and one old side at 90 - t: faces painted in [S, M]
    for (const [deg, top, mid] of [
      [0, 1, 0],
      [22, 1, 0],
      [22.5, 0, 1],
      [23, 0, 2],
      [45, 0, 2],
      [67, 0, 2],
      [67.5, 0, 1],
      [68, 1, 0],
    ] as const) {
      const { rep, mask, painted } = await both(deg);
      const n = (v: number) => mask.filter((x) => x === v).length;
      expect([n(TOP_PAINT), n(TOP_MID)], `${deg}`).toEqual([2 * top, 2 * mid]);
      expect(rep.repainted, `${deg}`).toBe(painted.length);
    }
  });

  it('a mesh placed twice with different rotations keeps R, in the preview as in the export', async () => {
    const { m, painted, rep } = await both(0, 30);
    expect(m.repeats).toEqual([
      {
        ranges: [
          [0, 12],
          [12, 24],
        ],
        exts: [1, 1],
        turned: true,
      },
    ]);
    expect(painted).toHaveLength(0);
    expect(rep.repainted).toBe(0);
    expect(rep.shared).toBeGreaterThan(0);
  });

  it('a mesh placed twice the same way is painted in both places', async () => {
    const { m, painted, rep } = await both(30, 30);
    expect(m.repeats![0].turned).toBe(false);
    expect(painted).toHaveLength(8);
    expect(rep.repainted).toBe(8);
  });
});
