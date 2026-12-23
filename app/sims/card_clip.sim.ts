// The registered test of releasing an out-of-range solid channel: project/research/card-clip-prereg-2026-12.md.
//
// CLIP_TASK=scan   R0 R1 PART=k/n  which runs are affected (from the readings alone, no fit): scan_<k>.json
// CLIP_TASK=run    R0 R1 PART=k/n  the arms of the runs R0..R1-1, one clip_<i>.json each; no result in the log
// CLIP_TASK=stage1 SIM_IN          prints the sd of the paired difference over the first 60 affected runs and the
//                                  derived sample size, and the run range of stage 2, and nothing else
// CLIP_TASK=merge  SIM_IN          applies the registered rules, writes card_clip.json into SIM_OUT
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it } from 'vitest';
import { mulberry32, summarize } from '../src/lib/benchmark/calibratedArm';
import { CARD_MIXES, hash53 } from '../src/lib/calibration/card';
import { canonicalDesign } from '../src/lib/calibration/cardCanon';
import {
  coverageOf,
  PHOTO_SD_DE00,
  MU_PRIOR_SD,
  sensitivityRows,
} from '../src/lib/calibration/cardCoverage';
import { fUpper } from '../src/lib/calibration/guards';
import { FIT_ROUNDS } from '../src/lib/calibration/inputs';
import { scaledReading } from '../src/lib/calibration/measure';
import { deltaE00, labToLin, linToLab, type RGB } from '../src/lib/color';
import {
  BUILTIN_SET,
  modelFromSet,
  TARGET_FLOOR,
  WHITE_LEVEL,
  type FilamentSet,
} from '../src/lib/filaments';
import { ESTIMATE_SEED } from '../src/lib/genericOptics';
import {
  fitAll,
  solveMonotone,
  type Observation,
} from '../src/lib/lightmodel/calibrate';
import {
  engineChannel,
  engineModel,
  engineObs,
  engineRgb,
} from '../src/lib/lightmodel/engine';
import { cloneModel, type Model } from '../src/lib/lightmodel/model';
import { recipeKey } from '../src/lib/optimizer';
import type { Recipe } from '../src/lib/types';

const OUT = resolve(process.env.SIM_OUT ?? '/tmp/card-clip');
const SEED_BASE = 7_000_000;
const TRUTH_SEED = 20261228;
const SCORE_SEED = 20261229;
const BOOT_SEED = 20261230;
const TRUTH_PHOTONS = 60000;
const SCORE_PHOTONS = 30000;
const BOOT_N = 10000;
const MARGIN = 0.15;
const STAGE1_N = 60;
const CAP = 600;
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
    const shape = SHAPES[CLASSES[i % 5][s]](u, width);
    return BANDS.map((x) => floor + (WHITE_R - floor) * shape(x));
  });
  spectra.push(
    BANDS.map(() => BLACK_R),
    BANDS.map(() => WHITE_R),
  );
  const set: FilamentSet = {
    id: `clip-${i}`,
    name: 'clip',
    filaments: BUILTIN_SET.filaments.map((f, s) => ({
      slot: f.slot,
      name: s < 3 ? CLASSES[i % 5][s] : f.name,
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
  /** unclipped linear RGB of a wall of the truth */
  const truth = (r: Recipe): RGB => {
    const slots = r.slots.map((s) => s - 1);
    const t = engineModel(est);
    return toRgb(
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
  };
  return { seed, set, est, alb, truth };
}
type Setup = ReturnType<typeof setup>;

const pure = (s: number): Recipe => ({ slots: [s], ratios: [1] });
const zero = (r: Recipe) => r.slots.map((s) => s - 1);

/** the reading of a solid or a mixture: the truth, one photo's noise, the decoder's clip at 0 */
function reading(x: Setup, r: Recipe, lin: RGB): RGB {
  const z = normals(`${x.seed}|photo|${recipeKey(r)}`);
  const lab = linToLab(lin).map(
    (v) => v + (PHOTO_SD_DE00 / Math.sqrt(3)) * z(),
  ) as RGB;
  return labToLin(lab).map((v) => Math.max(0, v)) as RGB;
}

/**
 * The K/W scale of the app, for a set: the card's K and W strips are read exactly (the truth walls of the black and
 * white filament) and every reading is mapped so that they become the model's own bases. DRAFT, awaiting the lead: the
 * truth's white wall does not reach the base, so this is not the identity (see the pre-registration, open question).
 */
function scaleOf(x: Setup) {
  const anchors = {
    black: x.truth(pure(K)),
    white: x.truth(pure(W)),
    blackBase: x.est.measuredBase![K - 1],
    whiteBase: x.est.measuredBase![W - 1],
  };
  const { black, white, blackBase, whiteBase } = anchors;
  return {
    /** the observation of a decoded (clipped) reading, through the product's own scale, floor and flag */
    observation: (r: Recipe, v: RGB): Observation => {
      const { lin, outOfRange } = scaledReading(v, 'kw', anchors);
      return {
        slots: zero(r),
        ratios: [...r.ratios],
        angle: 90,
        measuredLin: lin,
        ...(outOfRange ? { outOfRange } : {}),
      };
    },
    /** a true colour on the same scale, neither clipped nor floored */
    colour: (v: RGB) =>
      v.map(
        (q, c) =>
          ((q - black[c]) / (white[c] - black[c])) *
            (whiteBase[c] - blackBase[c]) +
          blackBase[c],
      ) as RGB,
  };
}
type Scale = ReturnType<typeof scaleOf>;

const solidObservations = (x: Setup, k: Scale) =>
  [1, 2, 3].map((s) =>
    k.observation(pure(s), reading(x, pure(s), x.truth(pure(s)))),
  );
const isAffected = (solids: Observation[]) => solids.some((o) => o.outOfRange);

/** every pair at 25 % and 60 % and every triple at 40/30/30 (lowest slot 40 %) that is not on the card */
function targetsOf(card: Recipe[]): Recipe[] {
  const seen = new Set(card.map(recipeKey));
  const out: Recipe[] = [];
  for (let a = 1; a <= 5; a++)
    for (let b = a + 1; b <= 5; b++) {
      for (const q of [0.25, 0.6])
        out.push({ slots: [a, b], ratios: [q, 1 - q] });
      for (let c = b + 1; c <= 5; c++)
        out.push({ slots: [a, b, c], ratios: [0.4, 0.3, 0.3] });
    }
  return out.filter((r) => !seen.has(recipeKey(r)));
}

const rms = (v: number[]) =>
  v.length ? Math.sqrt(v.reduce((s, q) => s + q * q, 0) / v.length) : null;
/** the channel bands of the descriptive albedo comparison: B 400-480, G 500-580, R 600-700 nm */
const CHANNEL_BANDS = [
  [600, 700],
  [500, 580],
  [400, 480],
];
const bandMean = (v: number[], c: number) => {
  const q = v.filter(
    (_, b) =>
      BANDS[b] >= CHANNEL_BANDS[c][0] && BANDS[b] <= CHANNEL_BANDS[c][1],
  );
  return q.reduce((s, a) => s + a, 0) / q.length;
};

interface Arm {
  rms: number;
  /** rms over the targets that contain a filament with a released channel, and over the others */
  withReleased: number | null;
  withoutReleased: number | null;
  /** dE00 of the solid cell of every released filament against its true colour */
  solid: number[];
  seconds: number;
}
interface Run {
  run: number;
  cls: number;
  affected: boolean;
  failed?: string;
  free?: number[];
  released?: [number, number][];
  current?: Arm;
  releasedArm?: Arm;
  lmCurrent?: Arm;
  lmReleased?: Arm;
  floor002?: Arm;
  identical?: boolean;
  albedo?: { slot: number; channel: number; fitted: number; truth: number }[];
}

function run(i: number): Run {
  const x = setup(i);
  const { est, truth, set } = x;
  const design = canonicalDesign(
    { filaments: set.filaments, dark: K, white: W },
    CARD_MIXES,
  );
  const recipes = [...design.cells.map((c) => c.recipe), pure(K), pure(W)];
  const scale = scaleOf(x);
  const obs = recipes.map((r) =>
    scale.observation(
      r,
      r.slots.length === 1 && r.slots[0] >= K
        ? truth(r)
        : reading(x, r, truth(r)),
    ),
  );
  const affected = isAffected(solidObservations(x, scale));
  const free = coverageOf(sensitivityRows(est, recipes), {
    recipes,
    cells: recipes.length - 2,
    stage: 'accepted',
    materials: set.filaments.map((f) => ({ slot: f.slot!, name: f.name })),
    refs: { black: K, white: W },
  }).calibrated;
  /** (filament, channel) the released arm frees from the exact inversion */
  const released = obs.flatMap((o) =>
    o.slots.length === 1 && free.includes(o.slots[0])
      ? (o.outOfRange ?? []).map((c) => [o.slots[0], c] as [number, number])
      : [],
  );
  const freed = new Set(released.map(([f]) => f));
  const targets = targetsOf(recipes).map((r) => ({
    r,
    lab: linToLab(scale.colour(truth(r))),
  }));
  const solidTruth = new Map(
    [...freed].map((f) =>
      [f, linToLab(scale.colour(truth(pure(f + 1))))] as const,
    ),
  );
  const predicted = (m: Model, r: Recipe) => {
    const em = engineModel(m);
    return linToLab(
      engineRgb(em, engineObs(em, zero(r), r.ratios), SCORE_PHOTONS, SCORE_SEED)
        .value,
    );
  };
  const arm = (
    o: Observation[],
    search: 'coord' | 'lm',
    releaseOutOfRange: boolean,
  ) => {
    const t0 = Date.now();
    const m = fitAll(cloneModel(est), o, {
      rounds: FIT_ROUNDS,
      free,
      search,
      ...(releaseOutOfRange ? { releaseOutOfRange } : {}),
    }).model;
    const seconds = (Date.now() - t0) / 1000;
    const de = targets.map(({ r, lab }) => ({
      has: zero(r).some((s) => freed.has(s)),
      de: deltaE00(predicted(m, r), lab),
    }));
    const all = rms(de.map((d) => d.de))!;
    const result: Arm = {
      rms: all,
      withReleased: rms(de.filter((d) => d.has).map((d) => d.de)),
      withoutReleased: rms(de.filter((d) => !d.has).map((d) => d.de)),
      solid: [...solidTruth].map(([f, lab]) =>
        deltaE00(predicted(m, pure(f + 1)), lab),
      ),
      seconds,
    };
    if (!Number.isFinite(all)) throw new Error(`non-finite ${search}`);
    return { m, result };
  };
  const current = arm(obs, 'coord', false);
  const rel = arm(obs, 'coord', true);
  const out: Run = {
    run: i,
    cls: i % 5,
    affected,
    free,
    released,
    current: current.result,
    releasedArm: rel.result,
    identical: JSON.stringify(current.m) === JSON.stringify(rel.m),
  };
  if (affected) {
    out.lmCurrent = arm(obs, 'lm', false).result;
    out.lmReleased = arm(obs, 'lm', true).result;
    const floored = obs.map((o) =>
      o.slots.length === 1 && o.slots[0] < 3
        ? {
            ...o,
            measuredLin: o.measuredLin.map((v) =>
              Math.max(TARGET_FLOOR, v),
            ) as RGB,
          }
        : o,
    );
    out.floor002 = arm(floored, 'coord', false).result;
    out.albedo = released.map(([f, c]) => ({
      slot: f + 1,
      channel: c,
      fitted: rel.m.filaments[f].alb[c],
      truth: bandMean(x.alb[f], c),
    }));
  }
  return out;
}

// ---- the registered analysis ---------------------------------------------------------------------------------------
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const sd = (v: number[]) => {
  const m = mean(v);
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
};
/** Student t quantile, p > 0.5: t^2 is F(1, df) at twice the upper tail */
const tq = (p: number, df: number) => Math.sqrt(fUpper(1, df, 2 * (1 - p)));
function sampleSize(s: number) {
  let n = STAGE1_N;
  while (
    n < CAP &&
    n < (((tq(0.95, n - 1) + tq(0.8, n - 1)) * s) / MARGIN) ** 2
  )
    n++;
  return n;
}

const files = (prefix: string) =>
  readdirSync(process.env.SIM_IN!)
    .filter((f) => f.startsWith(prefix) && f.endsWith('.json'))
    .map(
      (f) =>
        JSON.parse(
          readFileSync(resolve(process.env.SIM_IN!, f), 'utf8'),
        ) as unknown,
    );

/** the affected run indices of the scan, ascending; the scanned range must start at 0 and have no hole */
function scanned(): number[] {
  const all = (files('scan_') as { run: number; affected: boolean }[][])
    .flat()
    .sort((a, b) => a.run - b.run);
  const by = new Map(all.map((q) => [q.run, q.affected]));
  const out: number[] = [];
  for (let i = 0; by.has(i); i++) if (by.get(i)) out.push(i);
  return out;
}

/** the runs 0 to the n-th affected one, every one present, in index order */
function collected(affectedAt: number[], n: number): Run[] {
  const by = new Map((files('clip_') as Run[]).map((r) => [r.run, r]));
  const last = affectedAt[n - 1];
  if (last === undefined) throw new Error('scan too short');
  const missing: number[] = [];
  const out: Run[] = [];
  for (let i = 0; i <= last; i++) {
    const r = by.get(i);
    if (!r) missing.push(i);
    else out.push(r);
  }
  if (missing.length) throw new Error(`missing runs ${missing.join(' ')}`);
  const bad = out.filter(
    (r) => !r.failed && r.affected !== affectedAt.includes(r.run),
  );
  if (bad.length) throw new Error('a run disagrees with the scan');
  return out;
}

const diff = (r: Run) => r.releasedArm!.rms - r.current!.rms;

function stage1() {
  const at = scanned();
  const runs = collected(at, STAGE1_N).filter((r) => r.affected && !r.failed);
  const s = sd(runs.map(diff));
  const n = sampleSize(s);
  console.log(`sd of the paired difference ${s}`);
  console.log(`derived sample size ${n}`);
  // the run range of stage 2 follows from the scan alone
  if (at[n - 1] === undefined) console.log('scan too short for n');
  else console.log(`stage 2 runs ${at[STAGE1_N - 1] + 1} to ${at[n - 1]}`);
  writeFileSync(`${OUT}/stage1.json`, JSON.stringify({ s, n }));
}

/** mean, and the one-sided 95 % bounds of the mean */
function bounds(d: number[]) {
  const m = mean(d);
  const h = (tq(0.95, d.length - 1) * sd(d)) / Math.sqrt(d.length);
  return { n: d.length, mean: m, sd: sd(d), lower: m - h, upper: m + h };
}
const p90 = (v: number[]) => summarize(v).p90;

function merge() {
  const at = scanned();
  const s1 = files('stage1') as { s: number; n: number }[];
  const n = s1[0].n;
  const runs = collected(at, n);
  const failed = runs.filter((r) => r.failed).map((r) => [r.run, r.failed]);
  const ok = runs.filter((r) => !r.failed);
  const aff = ok.filter((r) => r.affected);
  const d = aff.map(diff);
  const cur = aff.map((r) => r.current!.rms);
  const rel = aff.map((r) => r.releasedArm!.rms);
  const u = mulberry32(BOOT_SEED);
  const boot = Array.from({ length: BOOT_N }, () => {
    const idx = aff.map(() => Math.floor(u() * aff.length));
    return p90(idx.map((k) => rel[k])) - p90(idx.map((k) => cur[k]));
  }).sort((a, b) => a - b);
  const pos = (BOOT_N - 1) * 0.95;
  const bootUpper =
    boot[Math.floor(pos)] +
    (boot[Math.ceil(pos)] - boot[Math.floor(pos)]) * (pos - Math.floor(pos));
  const classes = [0, 1, 2, 3, 4].map((c) => {
    const inClass = ok.filter((r) => r.cls === c);
    const a = inClass.filter((r) => r.affected);
    return {
      cls: c,
      colours: CLASSES[c],
      runs: inClass.length,
      affected: a.length,
      share: a.length / inClass.length,
      ...(a.length >= 20
        ? { d: bounds(a.map(diff)), tested: true }
        : { tested: false }),
    };
  });
  const unaffected = ok.filter((r) => !r.affected);
  const different = unaffected.filter((r) => !r.identical).map((r) => r.run);
  const primary = bounds(d);
  const rules = {
    primary: { ...primary, pass: primary.upper < 0 },
    tail: {
      p90Current: p90(cur),
      p90Released: p90(rel),
      upper: bootUpper,
      margin: MARGIN,
      pass: bootUpper <= MARGIN,
    },
    classes: {
      classes,
      pass: classes.every((c) => !('d' in c) || c.d!.lower <= 0),
    },
    unaffected: {
      runs: unaffected.length,
      different,
      pass: different.length === 0,
    },
  };
  const pass = failed.length === 0 && Object.values(rules).every((r) => r.pass);
  const avg = (v: (number | null | undefined)[]) => {
    const q = v.filter((a): a is number => a !== null && a !== undefined);
    return q.length ? mean(q) : null;
  };
  const armStats = (pick: (r: Run) => Arm) => ({
    rms: summarize(aff.map((r) => pick(r).rms)),
    withReleased: avg(aff.map((r) => pick(r).withReleased)),
    withoutReleased: avg(
      aff.filter((r) => r.released!.length).map((r) => pick(r).withoutReleased),
    ),
    solid: avg(aff.flatMap((r) => pick(r).solid)),
    seconds: summarize(aff.map((r) => pick(r).seconds)),
  });
  const albedo = aff.flatMap((r) => r.albedo!);
  const reported = {
    affected: aff.length,
    affectedWithRelease: aff.filter((r) => r.released!.length).length,
    arms: {
      current: armStats((r) => r.current!),
      released: armStats((r) => r.releasedArm!),
      lmCurrent: armStats((r) => r.lmCurrent!),
      lmReleased: armStats((r) => r.lmReleased!),
      floor002: armStats((r) => r.floor002!),
    },
    lm: bounds(aff.map((r) => r.lmReleased!.rms - r.lmCurrent!.rms)),
    floor002MinusCurrent: bounds(
      aff.map((r) => r.floor002!.rms - r.current!.rms),
    ),
    releasedMinusFloor002: bounds(
      aff.map((r) => r.releasedArm!.rms - r.floor002!.rms),
    ),
    albedo: {
      n: albedo.length,
      fitted: avg(albedo.map((a) => a.fitted)),
      truth: avg(albedo.map((a) => a.truth)),
      meanAbsError: avg(albedo.map((a) => Math.abs(a.fitted - a.truth))),
    },
  };
  const result = {
    n,
    stage1Sd: s1[0].s,
    runs: runs.length,
    failed,
    pass,
    rules,
    reported,
    perRun: ok.map((r) => [
      r.run,
      r.affected ? 1 : 0,
      Number(r.current!.rms.toFixed(3)),
      Number(r.releasedArm!.rms.toFixed(3)),
    ]),
  };
  const { perRun: _p, ...head } = result;
  console.log(JSON.stringify(head, null, 1));
  writeFileSync(`${OUT}/card_clip.json`, JSON.stringify(result));
}

it('card clip', async () => {
  mkdirSync(OUT, { recursive: true });
  const task = process.env.CLIP_TASK;
  if (task === 'stage1') return stage1();
  if (task === 'merge') return merge();
  if (task !== 'run' && task !== 'scan') throw new Error(`CLIP_TASK ${task}`);
  const [k, n] = (process.env.PART ?? '0/1').split('/').map(Number);
  const r0 = Number(process.env.R0);
  const r1 = Number(process.env.R1);
  const scan: { run: number; affected: boolean }[] = [];
  for (let i = r0 + k; i < r1; i += n) {
    const t0 = Date.now();
    if (task === 'scan') {
      const x = setup(i);
      scan.push({
        run: i,
        affected: isAffected(solidObservations(x, scaleOf(x))),
      });
      writeFileSync(`${OUT}/scan_${r0}_${k}.json`, JSON.stringify(scan));
      continue;
    }
    let r: Run;
    try {
      r = run(i);
    } catch (e) {
      r = { run: i, cls: i % 5, affected: false, failed: String(e) };
    }
    writeFileSync(`${OUT}/clip_${i}.json`, JSON.stringify(r));
    console.log(
      `run ${i} ${r.failed ? 'FAILED' : 'done'} ${((Date.now() - t0) / 1000).toFixed(0)} s`,
    );
  }
});
