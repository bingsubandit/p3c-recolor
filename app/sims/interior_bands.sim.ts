// Scratch research, not landed (agent interior, Dec 27 2026).
// TASK=bands R0 R1: how much does the fit lose by using three broad channels? (methods-audit-2026-12.md 2.3 item 5)
//   Truth 1 spectral (16 bands, ASSUMED logistic-edge spectra, the generator of sim-card-clip at 79e6b529), truth 2 the same
//   filaments collapsed to three channels. Same card, no reading noise, search lmmap; the difference is the price of the channels.
// TASK=clip SET SEED: job 1's lmmap calibration refitted with the clipped blue of solid yellow set to other values. The value is
//   chosen on the card's own mixtures only; the job 1 cells are opened development data.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it } from 'vitest';
import { calibratedStart } from '../src/lib/benchmark/arms';
import { calibratedArmDef, calibratedFitOptions, CAPTURE_SETS, fitObservations, JOB1_FIT_SEEDS, mulberry32, readingsOf } from '../src/lib/benchmark/calibratedArm';
import { CARD_MIXES, hash53, planCard } from '../src/lib/calibration/card';
import { canonicalDesign } from '../src/lib/calibration/cardCanon';
import { MU_PRIOR_SD } from '../src/lib/calibration/cardCoverage';
import { FIT_ROUNDS } from '../src/lib/calibration/inputs';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import { BUILTIN_SET, modelFromSet, WHITE_LEVEL, type FilamentSet } from '../src/lib/filaments';
import { ESTIMATE_SEED } from '../src/lib/genericOptics';
import { fitAll, solveMonotone, type Observation } from '../src/lib/lightmodel/calibrate';
import { engineChannel, engineModel, engineObs, engineRgb } from '../src/lib/lightmodel/engine';
import { cloneModel, type Model } from '../src/lib/lightmodel/model';
import { recipeKey } from '../src/lib/optimizer';
import type { Recipe } from '../src/lib/types';

const ROOT = resolve(__dirname, '../..');
const OUT = resolve(process.env.SIM_OUT ?? '/tmp/bands');
const SEED_BASE = 8_400_000;
const TRUTH_SEED = 20270201;
const SCORE_SEED = 20270202;
const TRUTH_PHOTONS = Number(process.env.TP ?? 40000);
const SCORE_PHOTONS = 40000;
const U_MAX = 11.5;
const WHITE_R = 0.85;
const BLACK_R = 0.02;
const K = 4;
const W = 5;
// ---- spectra and colour ------------------------------------------------------------------------------------------
const BANDS = Array.from({ length: 16 }, (_, b) => 400 + 20 * b);
/** D65 at BANDS */
const D65 = [
  82.75, 93.43, 104.86, 117.81, 115.92, 109.35, 104.79, 104.41, 100.0, 95.79,
  90.01, 87.7, 83.7, 80.21, 78.28, 71.61,
];
const TO_RGB = [
  [3.2404542, -1.5371385, -0.4985314],
  [-0.969266, 1.8760108, 0.041556],
  [0.0556434, -0.2040259, 1.0572252],
];
const WHITE_XYZ = [0.95047, 1.0, 1.08883];
const lobe = (x: number, a: number, m: number, s1: number, s2: number) => {
  const t = (x - m) / (x < m ? s1 : s2);
  return a * Math.exp(-0.5 * t * t);
};
/** CIE 1931 2 degree, multi-lobe fit (Wyman, Sloan and Shirley 2013), as in gamut_scope.py */
const CMF = BANDS.map((x) => [
  lobe(x, 1.056, 599.8, 37.9, 31.0) +
    lobe(x, 0.362, 442.0, 16.0, 26.7) +
    lobe(x, -0.065, 501.1, 20.4, 26.2),
  lobe(x, 0.821, 568.8, 46.9, 40.5) + lobe(x, 0.286, 530.9, 16.3, 31.1),
  lobe(x, 1.217, 437.0, 11.8, 36.0) + lobe(x, 0.681, 459.0, 26.0, 13.8),
]);
/** white-normalised linear sRGB of a reflectance per band, unclipped */
function toRgb(refl: number[]): RGB {
  const xyz = [0, 1, 2].map((k) => {
    let n = 0;
    let v = 0;
    BANDS.forEach((_, b) => {
      n += D65[b] * CMF[b][k];
      v += refl[b] * D65[b] * CMF[b][k];
    });
    return (WHITE_XYZ[k] * v) / n;
  });
  return TO_RGB.map((row) => row.reduce((s, m, k) => s + m * xyz[k], 0)) as RGB;
}

const uniforms = (key: string) =>
  mulberry32(parseInt(hash53(key).slice(-8), 16) >>> 0);
/** standard normals of a named stream (Box-Muller) */
function normals(key: string) {
  const u = uniforms(key);
  return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}
const between = (u: () => number, a: number, b: number) => a + (b - a) * u();

const edge = (x: number, at: number, w: number) =>
  1 / (1 + Math.exp(-(x - at) / w));
type Shape = (u: () => number, w: number) => (x: number) => number;
const longPass =
  (a: number, b: number): Shape =>
  (u, w) => {
    const at = between(u, a, b);
    return (x) => edge(x, at, w);
  };
const shortPass =
  (a: number, b: number): Shape =>
  (u, w) => {
    const f = longPass(a, b)(u, w);
    return (x) => 1 - f(x);
  };
const bandPass =
  (lo: [number, number], hi: [number, number]): Shape =>
  (u, w) => {
    const a = between(u, ...lo);
    const b = between(u, ...hi);
    return (x) => edge(x, a, w) * (1 - edge(x, b, w));
  };
const bandStop =
  (lo: [number, number], hi: [number, number]): Shape =>
  (u, w) => {
    const f = bandPass(lo, hi)(u, w);
    return (x) => 1 - f(x);
  };
const SHAPES = {
  yellow: longPass(490, 520),
  orange: longPass(540, 570),
  red: longPass(590, 610),
  cyan: shortPass(560, 590),
  blue: shortPass(490, 520),
  green: bandPass([480, 500], [570, 580]),
  magenta: bandStop([490, 500], [580, 600]),
};
type Colour = keyof typeof SHAPES;
/** set class (run mod 5): the colours of slots 1 to 3 */
const CLASSES: [Colour, Colour, Colour][] = [
  ['cyan', 'magenta', 'yellow'],
  ['cyan', 'magenta', 'orange'],
  ['cyan', 'red', 'yellow'],
  ['blue', 'magenta', 'yellow'],
  ['green', 'magenta', 'yellow'],
];

/** the published hex of a solid: its colour relative to white, clipped to sRGB (the app reads hex x WHITE_LEVEL) */
const hexOf = (refl: number[]) =>
  '#' +
  toRgb(refl)
    .map((v) => {
      const x = Math.min(1, Math.max(0, v / WHITE_LEVEL));
      const e = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
      return Math.round(255 * e)
        .toString(16)
        .padStart(2, '0');
    })
    .join('');

// ---- one run -------------------------------------------------------------------------------------------------------
function setup(i: number) {
  const seed = SEED_BASE + i;
  const spectra = [0, 1, 2].map((s) => {
    const u = uniforms(`${seed}|spectrum|${s}`);
    const floor = between(u, 0, 0.05);
    const width = between(u, 5, 20);
    const shape = SHAPES[CLASSES[0][s]](u, width);
    return BANDS.map((x) => floor + (WHITE_R - floor) * shape(x));
  });
  spectra.push(
    BANDS.map(() => BLACK_R),
    BANDS.map(() => WHITE_R),
  );
  const set: FilamentSet = {
    id: `bands-${i}`,
    name: 'clip',
    filaments: BUILTIN_SET.filaments.map((f, s) => ({
      slot: f.slot,
      name: s < 3 ? CLASSES[0][s] : f.name,
      hex: hexOf(spectra[s]),
      td: s < 3 ? 3 : s === 3 ? 0.6 : f.td,
    })),
  };
  const est = modelFromSet(set, { seed: ESTIMATE_SEED });
  // truth optics per filament and band: mu_t from a three-knot normal curve, albedo inverted from the solid spectrum
  const mut = est.filaments.map((f, s) => {
    const z = normals(`${seed}|mu|${s}`);
    const knots = [z(), z(), z()];
    return BANDS.map((x) => {
      const t = Math.min(2, Math.max(0, (x - 450) / 100));
      const k = Math.min(1, Math.floor(t));
      const v = knots[k] + (knots[k + 1] - knots[k]) * (t - k);
      return f.mut[0] * Math.exp(MU_PRIOR_SD * v);
    });
  });
  const em = engineModel(est);
  const alb = spectra.map((spec, s) =>
    BANDS.map((_, b) => {
      em.filaments[s].mut[0] = mut[s][b];
      const o = engineObs(em, [s], [1]);
      const x = solveMonotone(
        (u) => {
          em.filaments[s].alb[0] = 1 - Math.exp(-u);
          return (
            engineChannel(em, o, 0, TRUTH_PHOTONS, TRUTH_SEED).value - spec[b]
          );
        },
        3,
        0,
        U_MAX,
        () => 1e-4,
        30,
      );
      return 1 - Math.exp(-x);
    }),
  );
  const walls = new Map<string, RGB>();
  /** unclipped linear RGB of a wall of the truth */
  const truth = (r: Recipe): RGB => {
    const known = walls.get(recipeKey(r));
    if (known) return known;
    const slots = r.slots.map((s) => s - 1);
    const t = engineModel(est);
    const wall = toRgb(
      BANDS.map((_, b) => {
        for (const s of slots) {
          t.filaments[s].mut[0] = mut[s][b];
          t.filaments[s].alb[0] = alb[s][b];
        }
        return engineChannel(
          t,
          engineObs(t, slots, r.ratios),
          0,
          TRUTH_PHOTONS,
          TRUTH_SEED,
        ).value;
      }),
    );
    walls.set(recipeKey(r), wall);
    return wall;
  };
  return { seed, set, est, alb, mut, truth };
}

const pure = (s: number): Recipe => ({ slots: [s], ratios: [1] });
const zero = (r: Recipe) => r.slots.map((s) => s - 1);
const fl = (v: number[]) => v.map((q) => Math.max(1e-5, q)) as RGB;
const predicted = (m: Model, r: Recipe): RGB => { const em = engineModel(m); return engineRgb(em, engineObs(em, zero(r), r.ratios), SCORE_PHOTONS, SCORE_SEED).value; };
interface CellRow { slots: number[]; ratios: number[]; measuredLab: RGB }
const jobCells = JSON.parse(readFileSync(resolve(ROOT, 'data/benchmark/production/eval-2b/score-backing-assumed/cells.json'), 'utf8')) as CellRow[];
const jobRecipes: Recipe[] = [...new Map(jobCells.map((c) => [recipeKey(c), { slots: c.slots, ratios: c.ratios }])).values()];
const err = (p: RGB, t: RGB) => { const a = linToLab(fl(p)); return { de: deltaE00(a, t), dL: a[0] - t[0], dC: Math.hypot(a[1], a[2]) - Math.hypot(t[1], t[2]) }; };
const TRY = [0.0025, 0.005, 0.01, 0.02, 0.04, 0.08];

function bands(i: number) {
  const x = setup(i);
  const { est, truth } = x;
  const design = canonicalDesign({ filaments: x.set.filaments, dark: K, white: W }, CARD_MIXES);
  const recipes = [...design.cells.map((c) => c.recipe), pure(K), pure(W)];
  const onCard = new Set(recipes.map(recipeKey));
  const targets = jobRecipes.filter((r) => !onCard.has(recipeKey(r)));
  // truth 2: the same mu_t averaged over each channel's band (positive part of its response), albedo from the solid's three-channel colour
  const resp = [0, 1, 2].map((c) => BANDS.map((_, b) => Math.max(0, D65[b] * TO_RGB[c].reduce((s, m, k) => s + (m * CMF[b][k] * WHITE_XYZ[k]), 0))));
  const rgbModel = engineModel(est);
  est.filaments.forEach((_, s) => { const t = fl(truth(pure(s + 1)).map((v) => Math.max(0.0005, v))); [0, 1, 2].forEach((c) => {
    rgbModel.filaments[s].mut[c] = x.mut[s].reduce((q, m, b) => q + m * resp[c][b], 0) / resp[c].reduce((q, v) => q + v, 0);
    const o = engineObs(rgbModel, [s], [1]);
    const u = solveMonotone((v) => { rgbModel.filaments[s].alb[c] = 1 - Math.exp(-v); return engineChannel(rgbModel, o, c as 0, TRUTH_PHOTONS, TRUTH_SEED).value - t[c]; }, 3, 0, U_MAX, () => 1e-4, 30);
    rgbModel.filaments[s].alb[c] = 1 - Math.exp(-u); }); });
  const truth3 = (r: Recipe): RGB => engineRgb(rgbModel, engineObs(rgbModel, zero(r), r.ratios), TRUTH_PHOTONS, TRUTH_SEED).value;
  const base = est.measuredBase!;
  const out: unknown[] = [];
  const world = (name: string, tr: (r: Recipe) => RGB) => {
    const k = tr(pure(K)), w = tr(pure(W));
    const sc = (v: RGB) => v.map((q, c) => ((q - k[c]) / (w[c] - k[c])) * (base[W - 1][c] - base[K - 1][c]) + base[K - 1][c]) as RGB;
    const obs: Observation[] = recipes.map((r) => ({ slots: zero(r), ratios: [...r.ratios], angle: 90, measuredLin: fl(sc(tr(r).map((v) => Math.max(0, v)) as RGB)) }));
    const clipped = obs.flatMap((o, j) => (o.slots.length === 1 && o.slots[0] < 3 ? [0, 1, 2].filter((c) => o.measuredLin[c] <= 1e-5).map((c) => [j, c] as const) : []));
    const fit = (o: Observation[]) => fitAll(cloneModel(est), o, { rounds: FIT_ROUNDS, free: [0, 1, 2], search: 'lmmap', priorSigma: Math.LN2 }).model;
    const cardCost = (m: Model) => { const v = obs.flatMap((o, j) => (o.slots.length > 1 ? [err(predicted(m, recipes[j]), linToLab(o.measuredLin)).de] : [])); return v.reduce((s, q) => s + q, 0) / v.length; };
    const save = (arm: string, m: Model) => out.push({ run: i, world: name, arm, clipped, card: cardCost(m), cells: targets.map((r) => ({ r, ...err(predicted(m, r), linToLab(fl(sc(tr(r))))) })) });
    const m0 = fit(obs);
    save('today', m0);
    save('estimate', est);
    if (clipped.length) {
      let best: { cost: number; m: Model } = { cost: cardCost(m0), m: m0 };
      for (const v of TRY) { const m = fit(obs.map((o, j) => { const q = clipped.filter(([a]) => a === j).map(([, c]) => c); return q.length ? { ...o, measuredLin: o.measuredLin.map((z, c) => (q.includes(c) ? v : z)) as RGB } : o; })); const cost = cardCost(m); if (cost < best.cost) best = { cost, m }; }
      save('released', best.m);
    }
  };
  world('spectral', truth);
  world('three', truth3);
  writeFileSync(`${OUT}/bands_${i}.json`, JSON.stringify({ i, out, spectra: x.set.filaments.map((f) => f.hex) }));
  console.log('run', i, 'written');
}

function clip(setId: string, seedIx: number) {
  const targets = JSON.parse(readFileSync(resolve(ROOT, 'data/benchmark/production/targets/dec13/targets-v4.json'), 'utf8')) as Parameters<typeof readingsOf>[0];
  const readings = readingsOf(targets, CAPTURE_SETS.find((s) => s.id === setId)!.photos);
  const start = calibratedStart(BUILTIN_SET);
  const obs = fitObservations(readings, planCard(), start.bases);
  const solo = obs.findIndex((o) => o.slots.length === 1 && o.slots[0] === 2);
  const mixes = obs.filter((o) => o.slots.length > 1);
  const out: unknown[] = [];
  const save = (value: number | null, m: Model) => { const c = mixes.map((o) => ({ s: o.slots, r: o.ratios, ...err(predicted(m, { slots: o.slots.map((q) => q + 1), ratios: o.ratios }), linToLab(o.measuredLin)) })); out.push({ setId, seed: JOB1_FIT_SEEDS[seedIx], value, solids: obs.filter((o) => o.slots.length === 1).map((o) => o.measuredLin), card: c, yellow: { mut: m.filaments[2].mut, alb: m.filaments[2].alb }, cells: jobCells.map((x) => ({ r: { slots: x.slots, ratios: x.ratios }, pred: predicted(m, x), ...err(predicted(m, x), x.measuredLab) })) }); };
  for (const v of [null, ...TRY]) {
    const o = obs.map((q, j) => (j === solo && v !== null ? { ...q, measuredLin: [q.measuredLin[0], q.measuredLin[1], v] as RGB } : q));
    save(v, fitAll(cloneModel(start.model), o, calibratedFitOptions(calibratedArmDef('lmmap'), start.fitOptions([0, 1, 2], null), JOB1_FIT_SEEDS[seedIx])).model);
  }
  writeFileSync(`${OUT}/clip_${setId}_${seedIx}.json`, JSON.stringify(out));
}

it('interior bands', () => {
  mkdirSync(OUT, { recursive: true });
  if (process.env.TASK === 'clip') for (const s of (process.env.SEEDS ?? '0').split('_')) clip(process.env.SET!, Number(s));
  else for (let i = Number(process.env.R0); i < Number(process.env.R1); i++) bands(i);
});
