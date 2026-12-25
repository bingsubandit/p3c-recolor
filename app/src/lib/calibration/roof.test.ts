import { defaultModel } from '../../../tests/fixtures/historical/ownerFit';
import { afterEach, describe, expect, it } from 'vitest';
import { deltaE00, linToLab, srgbToLinear, type RGB } from '../color';
import {
  basePredictedLin,
  defaultTable,
  getRoofWeight,
  getTableEpoch,
  predictedLin,
  predictedLinWith,
  roofShare,
  setRoofWeight,
  subscribeTable,
} from '../optimizer';
import type { Recipe } from '../types';
import {
  measurePhoto,
  nubCenters,
  patchSize,
  type ImageLike,
  type RowMeasurement,
} from './measure';
import { planCalibration } from './print';
import {
  buildRoofObservations,
  fitRoofWeight,
  ROOF_ANGLE,
  type RoofObservation,
} from './roof';
import {
  applyCalibration,
  currentCalibration,
  parseCalibration,
  resetCalibration,
  toFile,
  updateRoofWeight,
} from './store';
import { cloneModel } from '../lightmodel/model';
import { pinOwnerTable } from '../../../tests/helpers/ownerTable';

// historical expectations of the owner's 2026-12-10 table (tests/helpers/ownerTable.ts)
pinOwnerTable();

afterEach(() => setRoofWeight(0));

const ANGLES = [10, 15, 20, 25, 29.9, 30, 35, 45, 50, 60, 75, 89, 90];
const recipes: Recipe[] = [
  { slots: [1], ratios: [1] },
  { slots: [3], ratios: [1] },
  { slots: [2, 5], ratios: [0.5, 0.5] },
  { slots: [1, 3], ratios: [0.5, 0.5] },
];
const dE = (a: RGB, b: RGB) => deltaE00(linToLab(a), linToLab(b));

/** Table value at a true angle by direct linear interpolation of the default table (no roof logic). */
function rawTable(r: Recipe, angle: number): RGB {
  const t = defaultTable.recipes.find(
    (x) =>
      x.c.join() === r.slots.join() &&
      x.r.every((v, i) => Math.abs(v - r.ratios[i]) < 1e-6),
  )!;
  const as = defaultTable.angles_deg; // descending
  let i = 0;
  while (i < as.length - 2 && angle < as[i + 1]) i++;
  const f = (angle - as[i]) / (as[i + 1] - as[i]);
  return [0, 1, 2].map(
    (c) => t.lin[i][c] + (t.lin[i + 1][c] - t.lin[i][c]) * f,
  ) as RGB;
}

describe('roof weight in the optimizer', () => {
  it('defaults to 0: linear in the angle from the flat column to the wall without a model', () => {
    expect(getRoofWeight()).toBe(0);
    for (const r of recipes)
      for (const a of ANGLES) {
        const top = rawTable(r, 10);
        const want = rawTable(r, 90).map(
          (w, c) => top[c] + ((w - top[c]) * a) / 90,
        );
        const p = predictedLin(r, a);
        for (let c = 0; c < 3; c++) expect(p[c]).toBeCloseTo(want[c], 12);
        expect(basePredictedLin(r, a)).toEqual(p);
      }
  });
  it('weight 1 at 45 deg equals the raw table interpolation in the cone model, and no prediction reads it', () => {
    const before = recipes.map((r) => predictedLin(r, 45));
    setRoofWeight(1);
    for (const r of recipes) {
      const raw = rawTable(r, 45);
      const p = predictedLinWith(r, 45, 1);
      for (let c = 0; c < 3; c++) expect(p[c]).toBeCloseTo(raw[c], 12);
      // the raw 45 deg color differs from the wall for coloured recipes
    }
    expect(recipes.map((r) => predictedLin(r, 45))).toEqual(before);
    expect(
      dE(predictedLinWith(recipes[0], 45, 1), predictedLin(recipes[0], 90)),
    ).toBeGreaterThan(1);
    // 90 deg is never affected
    for (const r of recipes)
      expect(predictedLin(r, 90)).toEqual(predictedLinWith(r, 90, 0));
  });
  it('moves monotonically from the wall (90) to the raw model (45) as the weight and slope grow', () => {
    for (let a = 90; a > 45; a -= 5)
      expect(roofShare(a)).toBeLessThanOrEqual(roofShare(a - 5));
    expect(roofShare(90)).toBe(0);
    expect(roofShare(45)).toBe(1);
    expect(roofShare(20)).toBe(1);
    const r = recipes[0];
    const wall = predictedLinWith(r, 90, 0);
    const raw = rawTable(r, 45);
    // along the weight at 45 deg the color travels straight from wall to raw
    let prev = -1;
    for (let w = 0; w <= 1.0001; w += 0.1) {
      const d = dE(predictedLinWith(r, 45, w), wall);
      expect(d).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = d;
    }
    const mid = predictedLinWith(r, 45, 0.5);
    for (let c = 0; c < 3; c++)
      expect(mid[c]).toBeCloseTo((wall[c] + raw[c]) / 2, 12);
    // and the share of the raw color grows as the roof gets flatter (60 deg: 2/3, 75 deg: 1/3)
    const at = (a: number) => {
      const p = predictedLinWith(r, a, 1);
      const rw = rawTable(r, a);
      return (p[0] - wall[0]) / (rw[0] - wall[0]);
    };
    expect(at(75)).toBeCloseTo(1 / 3, 6);
    expect(at(60)).toBeCloseTo(2 / 3, 6);
  });
  it('is continuous at 30 deg; the cone model is the wall moved toward the table', () => {
    setRoofWeight(0.7);
    for (const r of recipes) {
      const a = predictedLin(r, 30);
      const b = predictedLin(r, 29.999);
      for (let c = 0; c < 3; c++) expect(a[c]).toBeCloseTo(b[c], 3);
    }
    expect(predictedLinWith(recipes[0], 10, 0)).toEqual(
      predictedLin(recipes[0], 90),
    );
    predictedLinWith(recipes[0], 10, 1).forEach((v, c) =>
      expect(v).toBeCloseTo(rawTable(recipes[0], 10)[c], 12),
    );
  });
  it('clamps, ignores NaN and notifies subscribers', () => {
    let hits = 0;
    const off = subscribeTable(() => hits++);
    const e0 = getTableEpoch();
    setRoofWeight(2);
    expect(getRoofWeight()).toBe(1);
    setRoofWeight(1); // unchanged: silent
    expect(hits).toBe(1);
    expect(getTableEpoch()).toBe(e0 + 1);
    setRoofWeight(Number.NaN);
    expect(getRoofWeight()).toBe(0);
    off();
  });
});

// ---- fit ---------------------------------------------------------------------------------------------

function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296 - 0.5;
  };
}
const plan = planCalibration();

function synth(trueW: number, noise: number, seed = 1): RoofObservation[] {
  const rnd = rng(seed);
  return plan.nubs
    .filter((n) => n.index !== 0)
    .map((n) => ({
      recipe: n.recipe,
      measuredLin: predictedLinWith(n.recipe, ROOF_ANGLE, trueW).map((v) =>
        Math.max(1e-4, v * (1 + noise * rnd())),
      ) as RGB,
    }));
}

describe('roof weight fit', () => {
  it.each([0, 0.3, 0.6, 1])(
    'recovers weight %s from noisy synthetic cones',
    (w) => {
      const f = fitRoofWeight(synth(w, 0.04));
      expect(Math.abs(f.weight - w)).toBeLessThan(0.08);
      expect(f.n).toBeGreaterThan(20);
      expect(f.fitted).toBeLessThanOrEqual(Math.min(f.wall, f.raw) + 0.3);
    },
  );
  it('reports the three medians and clamps outside [0,1]', () => {
    const exact = fitRoofWeight(synth(0.5, 0));
    expect(exact.weight).toBeCloseTo(0.5, 6);
    expect(exact.fitted).toBeLessThan(1e-6);
    expect(exact.wall).toBeGreaterThan(exact.fitted);
    expect(exact.raw).toBeGreaterThan(exact.fitted);
    // observations darker/brighter than any weight: clamp
    const over = fitRoofWeight(synth(1.8, 0));
    expect(over.weight).toBe(1);
    expect(fitRoofWeight(synth(-0.8, 0)).weight).toBe(0);
    expect(fitRoofWeight([]).weight).toBe(0);
  });
  it('skips the reference nubs', () => {
    const measured = plan.nubs.map((n) => ({
      index: n.index,
      raw: [0, 0, 0] as RGB,
      lin: [0.1, 0.1, 0.1] as RGB,
    }));
    const obs = buildRoofObservations(plan, measured);
    const refs = plan.refs.flatMap((r) => [r.black, r.white]).length;
    expect(obs).toHaveLength(plan.nubs.length - refs);
  });
});

// ---- measurement of a synthetic roof photo --------------------------------------------------------------

const toSrgb = (l: number) =>
  Math.round(
    255 * (l <= 0.0031308 ? 12.92 * l : 1.055 * l ** (1 / 2.4) - 0.055),
  );

describe('roof photo measurement', () => {
  const rowIdx = [0, 1].map((r) =>
    plan.nubs.filter((n) => n.row === r).map((n) => n.index),
  );
  const ends = [
    [
      { x: 40, y: 70 },
      { x: 500, y: 60 },
    ],
    [
      { x: 60, y: 200 },
      { x: 480, y: 215 },
    ],
  ];
  it('uses a smaller patch for cones than for walls', () => {
    const a = { x: 0, y: 0 },
      b = { x: 456, y: 0 };
    const wall = patchSize(a, b, 13);
    const cone = patchSize(a, b, 13, 'cone');
    expect(cone.halfW).toBeLessThan(wall.halfW);
    expect(cone.halfH).toBeLessThan(wall.halfH);
  });
  it('measures cone colours normalized per row by the cone references', () => {
    const w = 560,
      h = 280;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) data.set([30, 30, 30, 255], i * 4);
    const exposure = [0.5, 0.35];
    const trueW = 0.6;
    const centers = [0, 1].map((r) => nubCenters(ends[r][0], ends[r][1], 13));
    centers.forEach((cs, r) =>
      cs.forEach((c, i) => {
        const lin = predictedLinWith(
          plan.nubs[rowIdx[r][i]].recipe,
          ROOF_ANGLE,
          trueW,
        );
        const rgb = lin.map((l) => toSrgb(l * exposure[r]));
        for (let y = Math.round(c.y) - 8; y < Math.round(c.y) + 8; y++)
          for (let x = Math.round(c.x) - 8; x < Math.round(c.x) + 8; x++)
            data.set([...rgb, 255], (y * w + x) * 4);
      }),
    );
    const image: ImageLike = { width: w, height: h, data };
    const res = measurePhoto({
      image,
      kind: 'cone',
      rows: [0, 1].map((r) => ({
        nubIndices: rowIdx[r],
        centers: centers[r],
        refs: { black: plan.refs[r].black, white: plan.refs[r].white },
      })),
    });
    const nubs = res.flatMap((r) => (r as RowMeasurement).nubs);
    expect((res[0] as RowMeasurement).method).toBe('kw');
    expect(nubs).toHaveLength(26);
    const obs = buildRoofObservations(plan, nubs);
    const f = fitRoofWeight(obs);
    // the reference cones change with the roof weight too; the fit re-maps for that (roof.ts remap)
    expect(Math.abs(f.weight - trueW)).toBeLessThan(0.08); // 8-bit quantization of dark nubs
    // sanity: srgb helper round trip
    expect(srgbToLinear(toSrgb(0.5) / 255)).toBeCloseTo(0.5, 2);
  });
});

// ---- store ---------------------------------------------------------------------------------------------

describe('roof weight persistence', () => {
  it('round trips through export/import, applies to the optimizer and resets to 0', async () => {
    const cal = {
      model: cloneModel(defaultModel),
      table: defaultTable,
      meta: { fittedAt: 'now', roof: { n: 24, wall: 5, raw: 4, fitted: 2 } },
      roofWeight: 0.37,
    };
    const back = parseCalibration(JSON.stringify(toFile(cal)));
    expect(back.roofWeight).toBeCloseTo(0.37);
    expect(back.meta.roof?.fitted).toBe(2);
    await applyCalibration(back, false);
    expect(getRoofWeight()).toBeCloseTo(0.37);
    // legacy files (no roofWeight) and bad values mean 0 / clamp
    const legacy = JSON.parse(
      JSON.stringify(toFile({ ...cal, roofWeight: 0 })),
    );
    expect(legacy.roofWeight).toBeUndefined();
    expect(parseCalibration(JSON.stringify(legacy)).roofWeight).toBe(0);
    legacy.roofWeight = 7;
    expect(parseCalibration(JSON.stringify(legacy)).roofWeight).toBe(1);
    await applyCalibration(
      parseCalibration(JSON.stringify(toFile({ ...cal, roofWeight: 0 }))),
      false,
    );
    expect(getRoofWeight()).toBe(0);
    await updateRoofWeight(0.5);
    expect(getRoofWeight()).toBe(0.5);
    expect(currentCalibration()?.roofWeight).toBe(0.5);
    await resetCalibration();
    expect(getRoofWeight()).toBe(0);
    expect(currentCalibration()).toBeNull();
  });
});
