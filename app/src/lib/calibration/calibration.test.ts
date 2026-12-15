import { defaultModel } from '../../../tests/fixtures/historical/ownerFit';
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
  CLIP_LIN,
  chooseNorm,
  nubCenters,
  measurePhoto,
  measureRow,
  measureShot,
  normalizeLin,
  patchSize,
  samplePatch,
  type ImageLike,
  type RowMeasurement,
  type RowShot,
} from './measure';
import { STRIP } from '../strip';
import { buildObservations } from './observations';
import {
  buildCalibrationPrint,
  calibrationLegendMarkdown,
  planCalibration,
} from './print';
import {
  parseCalibration,
  toFile,
  modelToJson,
  applyCalibration,
  resetCalibration,
  currentTable,
} from './store';
import { modelFromJson } from '../lightmodel/model';
import { pinOwnerTable } from '../../../tests/helpers/ownerTable';

// historical expectations of the owner's 2026-12-10 table (tests/helpers/ownerTable.ts)
pinOwnerTable();

const dE = (a: RGB, b: RGB) => deltaE00(linToLab(a), linToLab(b));

describe('calibration print plan', () => {
  const plan = planCalibration();
  it('has 26 nubs in two rows with K first and W last', () => {
    expect(plan.nubs).toHaveLength(26);
    expect(plan.rows).toBe(2);
    expect(plan.rowLens).toEqual([13, 13]);
    expect(plan.refs).toEqual([
      { black: 0, white: 12 },
      { black: 13, white: 25 },
    ]);
    expect(plan.baseSlot).toBe(4);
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
  it('covers every filament solo and exactly the 22 simulation-chosen interiors', () => {
    const want = [
      '1@1.0000',
      '2@1.0000',
      '3@1.0000',
      '4+5@0.1500/0.8500',
      '4+5@0.1000/0.9000',
      '4+5@0.0500/0.9500',
      '4+5@0.5000/0.5000',
      '1+3+5@0.2500/0.2500/0.5000',
      '1+2@0.2500/0.7500',
      '2+5@0.6000/0.4000',
      '2+3+5@0.4000/0.1000/0.5000',
      '1+5@0.6000/0.4000',
      '3+5@0.8000/0.2000',
      '1+2+3@0.2500/0.2500/0.5000',
      '1+2+3@0.2000/0.6000/0.2000',
      '1+2+3@0.5000/0.2500/0.2500',
      '1+5@0.2000/0.8000',
      '2+3@0.9000/0.1000',
      '3+5@0.7000/0.3000',
      '2+3+5@0.4000/0.4000/0.2000',
      '1+3@0.9000/0.1000',
      '2+5@0.7000/0.3000',
    ];
    const inner = plan.nubs.filter((n) => n.role !== 'ref');
    expect(inner.map((n) => n.key)).toEqual(want);
    for (const s of [4, 5])
      expect(
        plan.nubs.some((n) => n.key === recipeKey({ slots: [s], ratios: [1] })),
      ).toBe(true);
    // interior recipes are distinct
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

describe('filament-set aware plan', () => {
  const slotsOf = (p: ReturnType<typeof planCalibration>) =>
    new Set(p.nubs.flatMap((n) => n.recipe.slots));
  it('without black: no K nubs or K reference, W reference kept, darkest base', () => {
    const p = planCalibration([1, 2, 3, 5]);
    expect(slotsOf(p).has(4)).toBe(false);
    expect(p.refs.every((r) => r.black === undefined)).toBe(true);
    expect(p.refs.map((r) => r.white)).toEqual([
      p.rowLens[0] - 1,
      p.rowLens[0] + p.rowLens[1] - 1,
    ]);
    expect(p.nubs[p.refs[0].white!].recipe.slots).toEqual([5]);
    expect(p.baseSlot).not.toBe(5);
    expect([1, 2, 3]).toContain(p.baseSlot);
    for (const n of p.nubs) expect(hasRecipe(n.recipe)).toBe(true);
    // the 22-recipe C, M, Y + white list + 2 white references
    expect(p.nubs).toHaveLength(22 + 2);
  });
  it('CMY+W uses its own 22-recipe interior', () => {
    const p = planCalibration([1, 2, 3, 5]);
    const keys = p.nubs.filter((n) => n.role !== 'ref').map((n) => n.key);
    expect(new Set(keys).size).toBe(22);
    expect(keys).toContain('1+3+5@0.1000/0.4000/0.5000');
    expect(keys).toContain('3+5@0.4000/0.6000');
  });
  it('CMYKW without a black reference drops the K+W nubs', () => {
    const p = planCalibration(undefined, { blackRef: false });
    expect(p.nubs.some((n) => n.recipe.slots.includes(4))).toBe(false);
    expect(p.nubs.filter((n) => n.role !== 'ref')).toHaveLength(18);
  });
  it('without white: no W mixes or W reference, K reference kept', () => {
    const p = planCalibration([1, 2, 3, 4]);
    expect(slotsOf(p).has(5)).toBe(false);
    expect(p.refs.every((r) => r.white === undefined)).toBe(true);
    expect(p.refs.map((r) => r.black)).toEqual([0, p.rowLens[0]]);
    expect(p.baseSlot).toBe(4);
    expect(p.nubs).toHaveLength(3 + 6 + 2);
    for (const n of p.nubs) expect(hasRecipe(n.recipe)).toBe(true);
  });
  it('without black and white: colours only, no references', () => {
    const p = planCalibration([1, 2, 3]);
    expect(p.nubs).toHaveLength(9);
    expect(p.refs).toEqual([{}, {}]);
    expect(p.nubs.every((n) => n.role !== 'ref')).toBe(true);
  });
  it('quick start: one row of solo colours between the references', () => {
    const p = planCalibration(undefined, { quick: true });
    expect(p.rowLens).toEqual([5]);
    expect(p.nubs.map((n) => n.label)).toEqual([
      'Black 100%',
      'Cyan 100%',
      'Magenta 100%',
      'Yellow 100%',
      'White 100%',
    ]);
    expect(p.refs).toEqual([{ black: 0, white: 4 }]);
    expect(planCalibration([1, 2, 3, 5], { quick: true }).rowLens).toEqual([4]);
  });
  it('custom interior without a black reference (filament test plates)', () => {
    const p = planCalibration(undefined, {
      interior: [
        { slots: [4], ratios: [1] },
        { slots: [1, 4], ratios: [0.9, 0.1] },
        { slots: [2, 4], ratios: [0.9, 0.1] },
      ],
      blackRef: false,
    });
    expect(
      p.refs.every((r) => r.black === undefined && r.white !== undefined),
    ).toBe(true);
    expect(p.nubs.map((n) => n.label)).toEqual([
      'Black 100%',
      'Cyan 90% · Black 10%',
      'White 100%',
      'Magenta 90% · Black 10%',
      'White 100%',
    ]);
    expect(p.endMarkers).toBe(true);
  });
  it('defaults to all five, ignores duplicates and rejects an unusable set', () => {
    expect(planCalibration([5, 4, 3, 2, 1, 1]).nubs).toHaveLength(26);
    expect(() => planCalibration([])).toThrow();
    expect(() => planCalibration([4])).toThrow();
  });
  it('builds a 3mf for a reduced set', async () => {
    const { bytes } = await buildCalibrationPrint(
      planCalibration([1, 2, 3, 5]),
    );
    expect(
      (await JSZip.loadAsync(bytes)).file('3D/3dmodel.model'),
    ).toBeTruthy();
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

type Rect = Parameters<typeof makeImage>[2][number];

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
  // ---- one photo with two rows ------------------------------------------------------------------
  const toSrgb = (l: number) =>
    Math.round(
      255 * (l <= 0.0031308 ? 12.92 * l : 1.055 * l ** (1 / 2.4) - 0.055),
    );
  const plan = planCalibration();
  const rowIdx = [0, 1].map((r) =>
    plan.nubs.filter((n) => n.row === r).map((n) => n.index),
  );
  // rows at different heights and slopes, different spacing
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
  const centersOf = (r: number) => nubCenters(ends[r][0], ends[r][1], 13);
  function makePhoto(
    exposure: [number, number],
    opts: { paper?: boolean; edit?: (rects: Rect[][]) => void } = {},
  ) {
    const rects: Rect[][] = [0, 1].map((r) =>
      centersOf(r).map((c, i) => {
        const lin = predictedLin(plan.nubs[rowIdx[r][i]].recipe, 90);
        return {
          x: Math.round(c.x) - 12,
          y: Math.round(c.y) - 15,
          w: 24,
          h: 30,
          rgb: lin.map((l) => toSrgb(l * exposure[r])) as [
            number,
            number,
            number,
          ],
        };
      }),
    );
    opts.edit?.(rects);
    const paperRgb = toSrgb((0.85 / 0.9) * exposure[0]);
    const flat = rects.flat();
    if (opts.paper)
      flat.push({
        x: 250,
        y: 120,
        w: 40,
        h: 30,
        rgb: [paperRgb, paperRgb, paperRgb],
      });
    const image = makeImage(560, 280, flat, [30, 30, 30]);
    const photo = {
      image,
      paper: opts.paper ? { x: 270, y: 135 } : undefined,
      rows: [0, 1].map((r) => ({
        nubIndices: rowIdx[r],
        centers: centersOf(r),
        refs: { black: plan.refs[r].black, white: plan.refs[r].white },
      })),
    };
    return photo;
  }
  const medianDe = (m: { index: number; lin: RGB }[]): [number, number] => {
    const d = m
      .map((x) => dE(x.lin, predictedLin(plan.nubs[x.index].recipe, 90)))
      .sort((a, b) => a - b);
    return [d[Math.floor(d.length / 2)], d[d.length - 1]];
  };

  it('measures both rows of one photo, each with its own K+W reference', () => {
    // lighting differs per row: exposures 0.55 and 0.4
    const photo = makePhoto([0.55, 0.4]);
    const res = measurePhoto(photo);
    expect(res).toHaveLength(2);
    for (const r of res) {
      expect(typeof r).toBe('object');
      const row = r as Exclude<typeof r, string | null>;
      expect(row.method).toBe('kw');
      expect(row.reasons).toEqual([]);
      expect(row.nubs).toHaveLength(13);
      const [med, max] = medianDe(row.nubs);
      expect(med).toBeLessThan(1.6); // 8-bit quantization only
      expect(max).toBeLessThan(10); // darkest nubs quantize coarsely
    }
    const all = res.flatMap((r) => (r as RowMeasurement).nubs);
    const obs = buildObservations(plan, all);
    expect(obs).toHaveLength(26);
    expect(obs[0].slots).toEqual([3]);
    expect(obs[1].slots).toEqual([0]);
    expect(obs.every((o) => o.angle === 90)).toBe(true);
    expect(obs[13].slots).toEqual([3]); // row 2 starts with its own K
    const mix = obs.find((o) => o.slots.length === 2)!;
    expect(mix.ratios.reduce((a, b) => a + b)).toBeCloseTo(1);
  });
  it('samples a narrow center column of the wall and ignores a highlight stripe', () => {
    const { halfW, halfH } = patchSize(
      { x: 0, y: 0 },
      { x: 12 * 38, y: 0 },
      13,
    );
    const dia = (38 * STRIP.nubDiameter) / STRIP.pitch;
    expect(halfW * 2).toBeCloseTo(0.4 * dia, 6);
    expect(halfH * 2).toBeCloseTo(
      0.6 * ((38 * STRIP.wallHeight) / STRIP.pitch),
      6,
    );
    // a 2 px wide bright stripe through the middle of a nub does not move the median
    const photo = makePhoto([0.5, 0.5], {
      edit: (rects) => {
        const r = rects[0][5];
        rects[0].push({ ...r, x: r.x + 11, w: 2, rgb: [255, 255, 255] });
      },
    });
    const row = measurePhoto(photo)[0] as RowMeasurement;
    const bad = row.nubs.find((n) => n.index === 5)!;
    expect(dE(bad.lin, predictedLin(plan.nubs[5].recipe, 90))).toBeLessThan(2);
  });
  it('falls back to paper when W is clipped, marked missing, or not brighter than K', () => {
    const clip = (rects: Rect[][]) => (rects[1][12].rgb = [255, 250, 252]);
    const dark = (rects: Rect[][]) => (rects[0][12].rgb = [...rects[0][0].rgb]);
    const cases: [string, ReturnType<typeof makePhoto>, string][] = [
      [
        'clipped',
        makePhoto([0.5, 0.5], { paper: true, edit: clip }),
        'clipped',
      ],
      [
        'not brighter',
        makePhoto([0.5, 0.5], { paper: true, edit: dark }),
        'not clearly brighter',
      ],
    ];
    for (const [, photo, why] of cases) {
      const res = measurePhoto(photo) as Exclude<
        ReturnType<typeof measureRow>,
        never
      >[];
      const bad = res.find((r) => r.method === 'paper')!;
      expect(bad).toBeTruthy();
      expect(bad.reasons.join()).toContain(why);
      expect(res.some((r) => r.method === 'kw')).toBe(true); // the other row stays two-point
      expect(medianDe(bad.nubs)[0]).toBeLessThan(3);
    }
    const missing = makePhoto([0.5, 0.5], { paper: true });
    missing.rows[0].refs = {
      ...missing.rows[0].refs,
      missing: { white: true },
    } as never;
    const res = measurePhoto(missing) as {
      method: string;
      reasons: string[];
    }[];
    expect(res[0].method).toBe('paper');
    expect(res[0].reasons).toContain('white reference marked missing');
    expect(res[1].method).toBe('kw');
  });
  it('without paper falls back to one-point with the usable reference, else reports an error', () => {
    const photo = makePhoto([0.5, 0.5]);
    photo.rows[0].refs = {
      ...photo.rows[0].refs,
      missing: { black: true },
    } as never;
    photo.rows[1].refs = {
      ...photo.rows[1].refs,
      missing: { white: true },
    } as never;
    const [a, b] = measurePhoto(photo) as {
      method: string;
      nubs: { index: number; lin: RGB }[];
    }[];
    expect(a.method).toBe('white');
    expect(medianDe(a.nubs)[0]).toBeLessThan(3);
    expect(b.method).toBe('black');
    const none = makePhoto([0.5, 0.5]);
    none.rows[0].refs = { missing: { black: true, white: true } } as never;
    const [e, ok] = measurePhoto(none);
    expect(typeof e).toBe('string');
    expect(e as string).toMatch(/No usable reference/);
    expect(typeof ok).toBe('object');
    // a row without clicks is not measured yet
    none.rows[1].centers = [];
    expect(measurePhoto(none)[1]).toBeNull();
  });
  it('chooseNorm picks per row and covers every branch', () => {
    const W: RGB = [0.5, 0.5, 0.5],
      K: RGB = [0.02, 0.02, 0.02],
      P: RGB = [0.6, 0.6, 0.6];
    expect(chooseNorm({ white: W, black: K }).method).toBe('kw');
    expect(chooseNorm({ white: W, black: K, paper: P }).method).toBe('kw');
    expect(chooseNorm({ white: [CLIP_LIN, 0.5, 0.5], black: K }).method).toBe(
      'black',
    );
    expect(
      chooseNorm({ white: [0.97, 0.97, 0.97], black: K, paper: P }).method,
    ).toBe('paper');
    expect(
      chooseNorm({ white: [0.04, 0.04, 0.04], black: K, paper: P }).method,
    ).toBe('paper');
    expect(chooseNorm({ white: W }).method).toBe('white');
    expect(chooseNorm({ white: W, paper: P }).method).toBe('paper');
    expect(chooseNorm({ black: K }).method).toBe('black');
    expect(chooseNorm({ black: [0.4, 0.4, 0.4], white: W }).method).toBe(
      'white',
    );
    expect(chooseNorm({ paper: P }).method).toBe('paper');
    expect(chooseNorm({}).method).toBeNull();
    expect(
      chooseNorm({ white: W, black: K, missing: { black: true } }).method,
    ).toBe('white');
  });
  it('measureShot keeps explicit modes and the black offset mode', () => {
    const photo = makePhoto([0.5, 0.5], { paper: true });
    const shot: RowShot = {
      image: photo.image,
      nubIndices: rowIdx[0],
      centers: photo.rows[0].centers,
      paper: photo.paper,
    };
    for (const mode of ['paper', 'white', 'kw'] as const) {
      const m = measureShot(shot, mode, plan.refs[0]);
      expect(medianDe(m)[0]).toBeLessThan(2);
    }
    const blk = normalizeLin([0.1, 0.1, 0.1], 'black', {
      black: [0.02, 0.02, 0.02],
      blackBase: [0.03, 0.03, 0.03],
    });
    expect(blk[0]).toBeCloseTo(0.11, 9);
    expect(() => normalizeLin([0, 0, 0], 'black', {})).toThrow();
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
    expect(nubs).toHaveLength(4); // Y, Y+W x2 (80/20, 70/30), W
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
  }, 180000); // the fit takes ~25 s locally and about 2.5x that on the CI runner; Y is more translucent now, so walks are longer
});

// ---- calibrate new filaments only ----------------------------------------------------------------

describe('new-filaments plate', () => {
  it('holds only recipes with the new filament (plus the row references)', () => {
    const plan = planCalibration(undefined, { only: [3] }); // new yellow
    const interior = plan.nubs.filter((n) => n.role !== 'ref');
    expect(interior.length).toBeGreaterThan(0);
    for (const n of interior) expect(n.recipe.slots).toContain(3);
    const keys = interior.map((n) => n.key);
    expect(new Set(keys).size).toBe(keys.length);
    // solo, white ramp 25/50/75, black doses 5/10/20/50, 50/50 and 80/20 with calibrated C and M
    expect(interior).toHaveLength(1 + 3 + 4 + 2 * 2);
    // every row keeps its black and white references
    expect(
      plan.refs.every((r) => r.black !== undefined && r.white !== undefined),
    ).toBe(true);
    expect(plan.bands).toBeTruthy();
  });
  it('is much smaller than the full plate; a new black needs 10 interior nubs', () => {
    const full = planCalibration();
    const k = planCalibration(undefined, { only: [4] });
    const interiorK = k.nubs.filter((n) => n.role !== 'ref');
    expect(interiorK.map((n) => n.label).length).toBe(4 + 3 * 2); // K+W doses, pairs with C, M, Y
    expect(k.nubs.length).toBeLessThan(full.nubs.length);
    console.log(
      'new black plate nubs',
      k.nubs.length,
      'full',
      full.nubs.length,
    );
  });

  it('fitting with the other filaments fixed recovers a perturbed yellow', () => {
    const plan = planCalibration(undefined, { only: [3] });
    const truth = cloneModel(defaultModel);
    truth.filaments[2].mut = truth.filaments[2].mut.map(
      (x, i) => x * [2.5, 0.4, 0.4][i],
    ) as RGB;
    const measured = plan.nubs.map((n, i) => ({
      index: n.index,
      raw: [0, 0, 0] as RGB,
      lin: predict(
        truth,
        n.recipe.slots.map((s) => s - 1),
        n.recipe.ratios,
        90,
        6000,
        100 + i,
      ) as RGB,
    }));
    const obs = buildObservations(plan, measured);
    const start = cloneModel(defaultModel);
    const res = fitAll(start, obs, {
      photons: 1200,
      rounds: 2,
      invertIters: 10,
      finalPhotons: 2400,
      free: [2],
    });
    // fixed filaments and shared terms are untouched
    for (const f of [0, 1, 3, 4])
      expect(res.model.filaments[f]).toEqual(defaultModel.filaments[f]);
    expect(res.model.rback).toBe(defaultModel.rback);
    expect(res.model.depth).toBe(defaultModel.depth);
    // yellow moved toward the truth in its red channel
    const dist = (m: typeof truth) =>
      Math.abs(Math.log(m.filaments[2].mut[0] / truth.filaments[2].mut[0]));
    expect(dist(res.model)).toBeLessThan(dist(defaultModel));
    const s = summarizeFit(obs, res);
    expect(s.after).toBeLessThan(s.before);
  }, 120_000);
});
