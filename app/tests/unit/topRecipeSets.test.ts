// The top recipe on every kind of table (lib/topRecipe.ts) and in the export plan, preview plan and print estimate.
import JSZip from 'jszip';
import { afterEach, describe, expect, it } from 'vitest';
import * as Cal from '../../src/lib/calibration/store';
import { BUILTIN_SET, modelFromSet } from '../../src/lib/filaments';
import { ESTIMATE_SEED } from '../../src/lib/genericOptics';
import { BAKE_TARGET_DE00 } from '../../src/lib/lightmodel/photonBudget';
import {
  assignmentFor,
  defaultTable,
  installedMidColumn,
  installedTopColumn,
  MID_SHORTLIST,
  midRecipeFor,
  recipeKey,
  setMidColumn,
  resetTable,
  setTable,
  setTopColumn,
  topRecipeFor,
  type Table,
} from '../../src/lib/optimizer';
import { estimatePrint, processOf } from '../../src/lib/printEstimate';
import { flatTopColour } from '../../src/lib/flatTopPreview';
import {
  exportP3C,
  topRecipesOf,
  type TopExportReport,
} from '../../src/lib/threemf/export';
import { load } from '../../src/lib/threemf/load';
import { flatTopModel } from '../../src/lib/topColumnBake';
import { topFaceDecision } from '../../src/lib/topFaceRule';
import { ensureTopRecipes } from '../../src/lib/topRecipe';
import type { Recipe } from '../../src/lib/types';
import { fixtureBytes } from '../helpers';

const R: Recipe = { slots: [1, 2, 4], ratios: [0.4, 0.25, 0.35] };
const estimate = modelFromSet(BUILTIN_SET, {
  kernel: 'engine',
  mcTarget: BAKE_TARGET_DE00,
  seed: ESTIMATE_SEED,
});
// a table as a calibration or a custom set's estimate holds it: no top column of its own
const other = (): Table => ({ ...defaultTable, version: 'another bake' });

const exportCube = async () => {
  let report: TopExportReport | undefined;
  const bytes = await exportP3C(
    await load(fixtureBytes('unpainted_cube.3mf')),
    [assignmentFor(1, R)],
    { topRecipe: true, onTopReport: (r) => (report = r) },
  );
  return { bytes, report: report! };
};

afterEach(async () => {
  setTopColumn(null);
  setMidColumn(null);
  await Cal.resetCalibration();
  resetTable();
});

describe('top recipes by table', () => {
  it('a calibrated table: S from its own model, kept when the table is re-baked', async () => {
    await Cal.applyCalibration(
      {
        model: estimate,
        table: other(),
        meta: { fittedAt: '2026-12-25' },
      },
      false,
    );
    expect(topRecipeFor(R)).toBeUndefined();
    await ensureTopRecipes([R]);
    const s = topRecipeFor(R)!;
    expect(s.de).toBeLessThanOrEqual(s.deR);
    const col = installedTopColumn()!;
    expect(col.get(recipeKey(s.recipe))).toEqual(
      flatTopColour(flatTopModel(estimate), s.recipe),
    );
    const m = midRecipeFor(R)!;
    expect(m.de).toBeLessThanOrEqual(m.deR);
    // the screen: the engine ran for the shortlist (and R) only, and M is chosen among those
    expect(installedMidColumn()!.size).toBeLessThanOrEqual(MID_SHORTLIST + 1);
    expect(installedMidColumn()!.has(recipeKey(R))).toBe(true);
    expect(installedMidColumn()!.has(recipeKey(m.recipe))).toBe(true);
    // only the candidates of the recipes asked for are computed
    expect(col.size).toBeLessThan(defaultTable.recipes.length);
    await Cal.applyCalibration(
      {
        model: estimate,
        table: other(),
        meta: { fittedAt: '2026-12-25' },
      },
      false,
    );
    expect(topRecipeFor(R)).toBeUndefined();
    expect(midRecipeFor(R)).toBeUndefined();
    await ensureTopRecipes([R]);
    expect(topRecipeFor(R)).toEqual(s);
    expect(midRecipeFor(R)).toEqual(m);
  }, 120_000);

  it('a table with no model behind it keeps R everywhere and exports', async () => {
    setTable(other());
    await ensureTopRecipes([R]);
    expect(topRecipeFor(R)).toBeUndefined();
    const { report } = await exportCube();
    expect(report).toMatchObject({ recipes: 0, repainted: 0 });
  });
});

describe('topRecipesOf (preview and estimate) follows the export', () => {
  it('gives the S that is painted', async () => {
    await ensureTopRecipes([R]);
    const m = await load(fixtureBytes('unpainted_cube.3mf'));
    const { tops, keepR } = topRecipesOf(m, [assignmentFor(1, R)]);
    expect(recipeKey(tops[1])).toBe(recipeKey(topRecipeFor(R)!.recipe));
    const { mids, keepMidR } = topRecipesOf(m, [assignmentFor(1, R)]);
    expect(recipeKey(mids[1])).toBe(recipeKey(midRecipeFor(R)!.recipe));
    expect(keepMidR.size).toBe(0);
    expect(keepR.size).toBe(0);
    const { bytes, report } = await exportCube();
    expect(report.repainted).toBe(2);
    const zip = await JSZip.loadAsync(bytes);
    const settings = JSON.parse(
      await zip.file('Metadata/project_settings.config')!.async('string'),
    );
    // R and S as mixed slots; the flat cube has no face for M
    expect(settings.filament_colour).toHaveLength(7);
  });

  it('keeps R for a see-through part and for a textured model', async () => {
    await ensureTopRecipes([R]);
    const m = await load(fixtureBytes('unpainted_cube.3mf'));
    const clear = topRecipesOf(m, [assignmentFor(1, R)], [1]);
    expect(clear.tops).toEqual({});
    expect([...clear.keepR]).toEqual([1]);
    const textured = topRecipesOf(
      { raw: { kind: 'textured' }, usedExtruders: [1] },
      [assignmentFor(1, R)],
    );
    expect(textured.tops).toEqual({});
    expect([...textured.keepR]).toEqual([1]);
    let report: TopExportReport | undefined;
    await exportP3C(m, [assignmentFor(1, R)], {
      topRecipe: true,
      seeThroughExtruders: [1],
      onTopReport: (r) => (report = r),
    });
    expect(report).toMatchObject({ recipes: 0, repainted: 0 });
  });

  it('the estimate prints the top layers in S', async () => {
    await ensureTopRecipes([R]);
    const m = await load(fixtureBytes('unpainted_cube.3mf'));
    const proc = processOf({});
    // a top mix with a filament the wall recipe has not: the white one
    const S: Recipe = { slots: [5], ratios: [1] };
    const inp = {
      positions: m.positions,
      states: m.states,
      fallback: 1,
      recipes: { 1: R },
      process: proc,
      topMask: topFaceDecision(m.positions, proc),
    };
    const before = estimatePrint(inp);
    const after = estimatePrint({ ...inp, topRecipes: { 1: S } });
    const grams = (e: typeof before, slot: number) =>
      e.filaments.find((f) => f.slot === slot)?.modelGrams ?? 0;
    expect(grams(before, 5)).toBe(0);
    // 20 x 20 mm, 5 layers of 0.2 mm of PLA: about 0.5 g
    expect(grams(after, 5)).toBeGreaterThan(0.4);
    expect(grams(after, 5)).toBeLessThan(0.6);
    expect(Math.abs(after.modelGrams - before.modelGrams)).toBeLessThan(0.03);
    expect(after.switches.total).toBeGreaterThan(before.switches.total);
    // no repaint when S is R: the estimate is unchanged
    const same = estimatePrint({ ...inp, topRecipes: { 1: R } });
    expect(same.switches.total).toBe(before.switches.total);
    expect(same.seconds).toBeCloseTo(before.seconds, 6);
  });
});
