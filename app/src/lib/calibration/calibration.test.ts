import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { deltaE00, linToLab, srgbToLinear, type RGB } from '../color';
import { fitAll } from '../lightmodel/calibrate';
import { cloneModel, predict } from '../lightmodel/model';
import { mergeTables, type RecipeTable } from '../lightmodel/bake';
import { bakeRecipes } from '../lightmodel/bakeCore';
import {
  defaultTable,
  hasRecipe,
  isDefaultTable,
  optimizeColor,
  predictedLin,
  recipeKey,
  resetTable,
  setTable,
  getTableEpoch,
  subscribeTable,
  TABLE_VERSION,
  type Table,
} from '../optimizer';
import { summarizeFit } from './fit';
import {
  nubCenters,
  measureShot,
  normalizeLin,
  samplePatch,
  type ImageLike,
  type RowShot,
} from './measure';
import { buildObservations } from './observations';
import {
  buildCalibrationPrint,
  calibrationLegendMarkdown,
  planCalibration,
} from './print';
import {
  defaultModel,
  parseCalibration,
  toFile,
  modelToJson,
  applyCalibration,
  resetCalibration,
  currentTable,
} from './store';
import { modelFromJson } from '../lightmodel/model';

const dE = (a: RGB, b: RGB) => deltaE00(linToLab(a), linToLab(b));

describe('calibration print plan', () => {
  const plan = planCalibration();
  it('has 26 nubs in two rows with K first and W last', () => {
    expect(plan.nubs).toHaveLength(26);
    expect(plan.rows).toBe(2);
    expect(plan.nubs[0].recipe.slots).toEqual([4]);
    expect(plan.nubs[12].recipe.slots).toEqual([5]);
    expect(plan.nubs[13].recipe.slots).toEqual([4]);
    expect(plan.nubs[25].recipe.slots).toEqual([5]);
  });
  it('only uses recipes that exist in the table, ratios sum to 1', () => {
    for (const n of plan.nubs) {
      expect(hasRecipe(n.recipe)).toBe(true);
      expect(n.recipe.ratios.reduce((a, b) => a + b)).toBeCloseTo(1, 9);
    }
  });
  it('covers every filament solo, white mixes, low-dose black and the three pairs', () => {
    const keys = new Set(plan.nubs.map((n) => n.key));
    for (const s of [1, 2, 3, 4, 5])
      expect(keys.has(recipeKey({ slots: [s], ratios: [1] }))).toBe(true);
    for (const c of [1, 2, 3])
      for (const w of [0.25, 0.5, 0.75])
        expect(keys.has(recipeKey({ slots: [c, 5], ratios: [1 - w, w] }))).toBe(
          true,
        );
    for (const k of [0.05, 0.1, 0.2])
      expect(keys.has(recipeKey({ slots: [4, 5], ratios: [k, 1 - k] }))).toBe(
        true,
      );
    const pairs = plan.nubs.filter((n) => n.role === 'pair');
    expect(pairs.map((p) => p.recipe.slots.join())).toEqual([
      '1,2',
      '1,2',
      '1,3',
      '1,3',
      '2,3',
      '2,3',
    ]);
    // interior recipes are distinct
    const inner = plan.nubs.filter((n) => n.role !== 'ref');
    expect(new Set(inner.map((n) => n.key)).size).toBe(inner.length);
  });
  it('fits the bed and numbers every nub in the legend', () => {
    expect(plan.width).toBeLessThan(256);
    const md = calibrationLegendMarkdown(plan);
    for (let i = 1; i <= 26; i++) expect(md).toContain(`| ${i} |`);
  });
  it('builds a P3C 3mf with the expected filament slots', async () => {
    const { bytes, plan: p } = await buildCalibrationPrint(plan);
    const zip = await JSZip.loadAsync(bytes);
    const names = Object.keys(zip.files);
    expect(names.some((n) => n.endsWith('slice_info.config'))).toBe(true);
    expect(names.some((n) => n.includes('filament_settings_1.config'))).toBe(
      true,
    );
    const settings = JSON.parse(
      await zip.file('Metadata/project_settings.config')!.async('string'),
    );
    const mixedSlots = new Set(
      p.nubs.filter((n) => n.recipe.slots.length > 1).map((n) => n.slot),
    );
    expect(mixedSlots.size).toBe(19);
    expect(Math.min(...mixedSlots)).toBe(6);
    expect(settings.filament_colour).toHaveLength(5 + mixedSlots.size);
    const comps: string[] = settings.filament_mixed_components;
    const first = p.nubs.find((n) => n.slot === 6)!;
    expect(comps[5]).toBe(first.recipe.slots.join(','));
  });
});

// ---- measurement -------------------------------------------------------------------------------------

function makeImage(
  w: number,
  h: number,
  rects: {
    x: number;
    y: number;
    w: number;
    h: number;
    rgb: [number, number, number];
  }[],
  bg: [number, number, number],
): ImageLike {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([...bg, 255], i * 4);
  for (const r of rects)
    for (let y = r.y; y < r.y + r.h; y++)
      for (let x = r.x; x < r.x + r.w; x++)
        data.set([...r.rgb, 255], (y * w + x) * 4);
  return { width: w, height: h, data };
}

describe('measurement', () => {
  it('samples the median patch and converts to linear', () => {
    const img = makeImage(
      40,
      40,
      [{ x: 10, y: 10, w: 20, h: 20, rgb: [128, 64, 200] }],
      [255, 255, 255],
    );
    // a few outlier pixels (specular highlights) must not move the median
    for (const [x, y] of [
      [20, 20],
      [21, 20],
      [20, 21],
    ])
      (img.data as Uint8ClampedArray).set([255, 255, 255], (y * 40 + x) * 4);
    const lin = samplePatch(img, 20, 20, 5);
    expect(lin[0]).toBeCloseTo(srgbToLinear(128 / 255), 6);
    expect(lin[2]).toBeCloseTo(srgbToLinear(200 / 255), 6);
  });
  it('interpolates nub centers', () => {
    const c = nubCenters({ x: 0, y: 10 }, { x: 120, y: 10 }, 13);
    expect(c).toHaveLength(13);
    expect(c[6].x).toBeCloseTo(60);
    expect(c[12]).toEqual({ x: 120, y: 10 });
  });
  it('normalizes by paper, white nub and the K+W anchor', () => {
    const a = {
      paper: [0.8, 0.8, 0.8] as RGB,
      white: [0.6, 0.6, 0.6] as RGB,
      black: [0.02, 0.02, 0.02] as RGB,
      whiteBase: [0.85, 0.85, 0.85] as RGB,
      blackBase: [0.02, 0.02, 0.02] as RGB,
    };
    expect(normalizeLin([0.36, 0.36, 0.36], 'paper', a)[0]).toBeCloseTo(
      (0.36 / (0.8 * 0.9)) * 0.85,
      9,
    );
    expect(normalizeLin([0.3, 0.3, 0.3], 'white', a)[0]).toBeCloseTo(0.425, 9);
    expect(normalizeLin(a.white, 'kw', a)[0]).toBeCloseTo(0.85, 9);
    expect(normalizeLin(a.black, 'kw', a)[0]).toBeCloseTo(0.02, 9);
    expect(normalizeLin([0.31, 0.31, 0.31], 'kw', a)[0]).toBeCloseTo(0.435, 9);
    expect(() => normalizeLin([0, 0, 0], 'paper', {})).toThrow();
  });
  it('measures a synthetic photo of a row and builds observations', () => {
    const plan = planCalibration();
    const idx = Array.from({ length: 13 }, (_, i) => i);
    // paint each nub with the model-predicted color at an unknown exposure (x0.5) and a color cast, plus paper
    const exposure = 0.55;
    const toSrgb = (l: number) =>
      Math.round(
        255 * (l <= 0.0031308 ? 12.92 * l : 1.055 * l ** (1 / 2.4) - 0.055),
      );
    const rects = idx.map((i) => {
      const lin = predictedLin(plan.nubs[i].recipe, 90);
      return {
        x: 20 + i * 30,
        y: 60,
        w: 20,
        h: 20,
        rgb: lin.map((l) => toSrgb(l * exposure)) as [number, number, number],
      };
    });
    const paperLin = (0.85 / 0.9) * exposure; // paper*0.9 == white nub reading at this exposure
    const paperRgb = toSrgb(paperLin);
    const img = makeImage(
      420,
      120,
      [
        ...rects,
        { x: 20, y: 5, w: 40, h: 30, rgb: [paperRgb, paperRgb, paperRgb] },
      ],
      [30, 30, 30],
    );
    const centers = nubCenters(
      { x: 30, y: 70 },
      { x: 30 + 12 * 30, y: 70 },
      13,
    );
    const shot: RowShot = {
      image: img,
      nubIndices: idx,
      centers,
      paper: { x: 40, y: 20 },
    };
    for (const mode of ['paper', 'white', 'kw'] as const) {
      const m = measureShot(shot, mode, { black: 0, white: 12 });
      expect(m).toHaveLength(13);
      const des = m
        .map((x) => dE(x.lin, predictedLin(plan.nubs[x.index].recipe, 90)))
        .sort((a, b) => a - b);
      expect(des[6]).toBeLessThan(1.5); // median: 8-bit quantization only
      expect(des[12]).toBeLessThan(8); // darkest nubs quantize coarsely
    }
    const obs = buildObservations(
      plan,
      measureShot(shot, 'white', { black: 0, white: 12 }),
    );
    expect(obs).toHaveLength(13);
    expect(obs[0].slots).toEqual([3]);
    expect(obs[1].slots).toEqual([0]);
    expect(obs.every((o) => o.angle === 90)).toBe(true);
    const mix = obs.find((o) => o.slots.length === 2)!;
    expect(mix.ratios.reduce((a, b) => a + b)).toBeCloseTo(1);
  });
});

// ---- optimizer table swap ---------------------------------------------------------------------------

describe('optimizer setTable', () => {
  it('round-trips the default table with identical results', () => {
    const before = ['#3366CC', '#CC9944', '#808080', '#1F2A55'].map((h) =>
      optimizeColor(h),
    );
    const lin0 = predictedLin({ slots: [1, 3], ratios: [0.5, 0.5] }, 60);
    let hits = 0;
    const off = subscribeTable(() => hits++);
    const e0 = getTableEpoch();
    const copy = JSON.parse(JSON.stringify(defaultTable)) as Table;
    setTable(copy);
    expect(isDefaultTable()).toBe(false);
    expect(getTableEpoch()).toBe(e0 + 1);
    expect(hits).toBe(1);
    const after = ['#3366CC', '#CC9944', '#808080', '#1F2A55'].map((h) =>
      optimizeColor(h),
    );
    expect(after).toEqual(before);
    expect(predictedLin({ slots: [1, 3], ratios: [0.5, 0.5] }, 60)).toEqual(
      lin0,
    );
    resetTable();
    expect(isDefaultTable()).toBe(true);
    expect(TABLE_VERSION).toBe(defaultTable.version.trim());
    off();
  });
  it('uses a modified table and rejects malformed ones', () => {
    const t = JSON.parse(JSON.stringify(defaultTable)) as Table;
    t.version = 'test';
    const r = t.recipes.find((x) => x.c.length === 1 && x.c[0] === 1)!;
    r.lin = r.lin.map(() => [0.5, 0.5, 0.5]);
    setTable(t);
    expect(TABLE_VERSION).toBe('test');
    expect(predictedLin({ slots: [1], ratios: [1] }, 90)).toEqual([
      0.5, 0.5, 0.5,
    ]);
    expect(() =>
      setTable({ version: 'x', recipes: [] } as unknown as Table),
    ).toThrow();
    expect(TABLE_VERSION).toBe('test');
    resetTable();
    expect(predictedLin({ slots: [1], ratios: [1] }, 90)).not.toEqual([
      0.5, 0.5, 0.5,
    ]);
  });
});

describe('calibration store', () => {
  it('file round trip and apply/reset', async () => {
    const t = JSON.parse(JSON.stringify(defaultTable)) as Table;
    t.version = 'stored';
    const m = cloneModel(defaultModel);
    m.filaments[2].mut[0] *= 1.5;
    await applyCalibration(
      { model: m, table: t, meta: { fittedAt: 'now', before: 5, after: 2 } },
      false,
    );
    expect(TABLE_VERSION).toBe('stored');
    expect(currentTable().version).toBe('stored');
    const text = JSON.stringify(
      toFile({ model: m, table: t, meta: { fittedAt: 'now' } }),
    );
    const back = parseCalibration(text);
    expect(back.model.filaments[2].mut[0]).toBeCloseTo(m.filaments[2].mut[0]);
    expect(modelToJson(modelFromJson(modelToJson(m)))).toEqual(modelToJson(m));
    expect(() => parseCalibration('{"kind":"x"}')).toThrow(/calibration/);
    expect(() => parseCalibration('nope')).toThrow();
    await resetCalibration();
    expect(isDefaultTable()).toBe(true);
  });
});

// ---- end to end on synthetic observations ------------------------------------------------------------

describe('fit from synthetic calibration observations', () => {
  it('recovers a perturbed yellow from the plan nubs that involve only Y and W', () => {
    const plan = planCalibration();
    const truth = cloneModel(defaultModel);
    truth.filaments[2].mut = truth.filaments[2].mut.map(
      (x, i) => x * [2.5, 0.4, 0.4][i],
    ) as RGB;
    const nubs = plan.nubs.filter(
      (n, i, all) =>
        n.recipe.slots.every((s) => s === 3 || s === 5) &&
        all.findIndex((m) => m.key === n.key) === i,
    );
    expect(nubs).toHaveLength(5); // Y, Y+W x3, W
    const measured = nubs.map((n, i) => ({
      index: n.index,
      raw: [0, 0, 0] as RGB,
      lin: predict(
        truth,
        n.recipe.slots.map((s) => s - 1),
        n.recipe.ratios,
        90,
        20000,
        100 + i,
      ) as RGB,
    }));
    const obs = buildObservations(plan, measured);
    const t0 = Date.now();
    const res = fitAll(defaultModel, obs, {
      photons: 2000,
      rounds: 2,
      invertIters: 12,
      finalPhotons: 4000,
    });
    const secs = (Date.now() - t0) / 1000;
    const s = summarizeFit(obs, res);
    console.log(
      'fitAll',
      secs.toFixed(1),
      's; median dE',
      s.before.toFixed(2),
      '->',
      s.after.toFixed(2),
    );
    expect(s.after).toBeLessThan(s.before);
    expect(s.perFilament.map((f) => f.filament)).toEqual([2, 4]);
    // held-out recipe (not in the print): fitted model is closer to the truth than the starting model
    const held = { slots: [2, 4], ratios: [0.6, 0.4] };
    const ref = predict(truth, held.slots, held.ratios, 90, 20000, 5) as RGB;
    const e0 = dE(
      predict(defaultModel, held.slots, held.ratios, 90, 20000, 5) as RGB,
      ref,
    );
    const e1 = dE(
      predict(res.model, held.slots, held.ratios, 90, 20000, 5) as RGB,
      ref,
    );
    console.log('held-out', e0.toFixed(2), '->', e1.toFixed(2));
    expect(e0).toBeGreaterThan(2);
    expect(e1).toBeLessThan(e0);
    // a (partial) bake from the fitted model merges into the table and can be swapped in
    const baked = bakeRecipes(
      res.model,
      [{ comps: [1, 2], ratios: [0.4, 0.6] }],
      { photons: 500, angles: [90, 60, 30, 10] },
    );
    const merged = mergeTables(defaultTable as unknown as RecipeTable, baked);
    expect(merged).toHaveLength(defaultTable.recipes.length);
    setTable({ ...defaultTable, version: 'fit', recipes: merged } as Table);
    expect(TABLE_VERSION).toBe('fit');
    resetTable();
  }, 60000);
});
