// Fit guard: is a calibration fit stalled, and can the app tell? project/research/fit-guard-2026-12.md.
//
// GATE_MODE=card  SET=<capture set>  DIAGNOSIS ONLY on the opened Dec 13 card (development data): the dialog's path
//   (clean start, dialog bases, coverage gate, `coord` with 2 rounds) with SEEDS fit seeds, against the same search
//   repeated until its misfit stops falling and against `lm`. Nothing is selected and no accuracy is claimed.
//   The benchmark's calibrated arm leaves out the K and W references; the dialog fits them too (cardCells.ts), so they
//   are added here at their base values, as measureCard returns them. Writes card-<SET>.json into SIM_OUT.
// GATE_MODE=cardguard  SET=<capture set>  SIM_IN=<those files>  the guard on those fits (descriptive)
// GATE_MODE=gate  R0=<first run> R1=<one past last>  the pre-registered runs, guard_<i>.json into SIM_OUT
// GATE_MODE=merge SHARDS=<dir>  applies the pre-registered rules, writes fit_guard.json into SIM_OUT
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it } from 'vitest';
import {
  CAPTURE_SETS,
  fitObservations,
  mulberry32,
  readingsOf,
  type RecipeList,
} from '../src/lib/benchmark/calibratedArm';
import {
  calibratedStart,
  resetOptimizerState,
} from '../src/lib/benchmark/arms';
import { FROZEN_FILES_V2, loadFrozen } from '../src/lib/benchmark/frozen';
import type { TargetTable } from '../src/lib/benchmark/targets';
import { CARD_MIXES, hash53, planCard } from '../src/lib/calibration/card';
import { canonicalDesign } from '../src/lib/calibration/cardCanon';
import {
  coverageOf,
  MU_PRIOR_SD,
  PHOTO_SD_DE00,
  sensitivityRows,
  SIGMA_MODEL_PRIOR,
} from '../src/lib/calibration/cardCoverage';
import {
  chi2Upper,
  fUpper,
  GUARD_ALPHA,
  invert,
  lnGamma,
} from '../src/lib/calibration/guards';
import {
  cleanEstimate,
  readingSes,
  runCoverage,
} from '../src/lib/calibration/cardCoverageRun';
import { cleanStartModel, FIT_ROUNDS } from '../src/lib/calibration/inputs';
import { toModelScale } from '../src/lib/calibration/measure';
import { deltaE00, labToLin, linToLab, type RGB } from '../src/lib/color';
import { invertFilamentEngine } from '../src/lib/lightmodel/engineInvert';
import {
  BUILTIN_SET,
  modelFromSet,
  type FilamentSet,
} from '../src/lib/filaments';
import { ESTIMATE_SEED } from '../src/lib/genericOptics';
import {
  fitAll,
  type FitOptions,
  type Observation,
} from '../src/lib/lightmodel/calibrate';
import {
  engineModel,
  engineObs,
  engineRgb,
} from '../src/lib/lightmodel/engine';
import { mcSdDE00 } from '../src/lib/lightmodel/photonBudget';
import { recipeKey } from '../src/lib/optimizer';
import type { Recipe } from '../src/lib/types';
import {
  cloneModel,
  modelFromJson,
  type Model,
  type ModelJson,
} from '../src/lib/lightmodel/model';

const ROOT = resolve(__dirname, '../..');
const OUT = resolve(process.env.SIM_OUT ?? '/tmp/fit-guard');
/** photons and seed of the confirmation misfit: never the draws a fit has seen (fit seeds are 11 + 101 s) */
const CONFIRM_PHOTONS = 60000;
const CONFIRM_SEED = 770011;
/** a safety cap of the repeated search; a run that reaches it says so */
const MAX_REPEATS = 15;

const engineLin = (
  m: Model,
  slots: number[],
  ratios: number[],
  n: number,
  seed: number,
) => {
  const em = engineModel(m);
  return engineRgb(em, engineObs(em, slots, ratios), n, seed).value as RGB;
};

/** dE00 of every mixture cell between the model (fresh photons) and its reading; solid cells are met by construction */
const misfit = (m: Model, obs: Observation[]) =>
  obs.flatMap((o, i) =>
    o.slots.length < 2
      ? []
      : [
          deltaE00(
            linToLab(
              engineLin(
                m,
                o.slots,
                o.ratios,
                CONFIRM_PHOTONS,
                CONFIRM_SEED + 7 * i,
              ),
            ),
            linToLab(o.measuredLin),
          ),
        ],
  );
const POWER = 0.8;
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);

/** the default search again from where it stopped, until the confirmation misfit no longer falls; the best is kept */
function repeatCoord(first: Model, obs: Observation[], opts: FitOptions) {
  let best = first;
  let bestV = sum(misfit(first, obs));
  const trace = [bestV];
  while (trace.length <= MAX_REPEATS) {
    const m = fitAll(best, obs, opts).model;
    const v = sum(misfit(m, obs));
    trace.push(v);
    if (v >= bestV) return { model: best, trace, capped: false };
    best = m;
    bestV = v;
  }
  return { model: best, trace, capped: true };
}

// ---- the guard ---------------------------------------------------------------------------------------------------
type Mat = number[][];
const tr = (A: Mat): Mat => A[0].map((_, j) => A.map((r) => r[j]));
const mm = (A: Mat, B: Mat): Mat =>
  A.map((r) => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0)));
/** lower Cholesky factor */
function chol(A: Mat): Mat {
  const L = A.map((r) => r.map(() => 0));
  for (let i = 0; i < A.length; i++)
    for (let j = 0; j <= i; j++) {
      let s = A[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      L[i][j] = i === j ? Math.sqrt(s) : s / L[j][j];
    }
  return L;
}
/** L^-1 b */
const solveL = (L: Mat, b: number[]) => {
  const x: number[] = [];
  b.forEach((v, i) => {
    let s = v;
    for (let k = 0; k < i; k++) s -= L[i][k] * x[k];
    x.push(s / L[i][i]);
  });
  return x;
};
const dot = (a: number[], b: number[]) =>
  a.reduce((s, v, i) => s + v * b[i], 0);

export interface Guard {
  /** residual degrees of freedom, 3 per mixture cell minus the rank of the Jacobian, and that rank */
  nu: number;
  p: number;
  /** squared length of the whitened residual inside and outside the space the free optics can reach */
  q1: number;
  q2: number;
  /** misfit test: q2 against chi-square(nu); stationarity test: (q1 / p) / (q2 / nu) against F(p, nu) */
  misfit: boolean;
  offset: boolean;
}

/**
 * The guard at a fitted model (the derivation is in the pre-registration). `se`: standard error of each reading in
 * reflectance; `refs`: the 0-based K and W reference filaments, whose reading is the scale itself.
 */
export function guard(
  m: Model,
  obs: Observation[],
  se: (RGB | undefined)[],
  free: number[],
  refs: number[],
): Guard {
  const recipes: Recipe[] = obs.map((o) => ({
    slots: o.slots.map((s) => s + 1),
    ratios: [...o.ratios],
  }));
  const solo = (f: number): Recipe => ({ slots: [f + 1], ratios: [1] });
  const nF = m.filaments.length;
  const rows = sensitivityRows(m, [
    ...recipes,
    ...m.filaments.map((_, f) => solo(f)),
  ]);
  const em = engineModel(m);
  const mixes = obs
    .map((o, i) => ({ o, i }))
    .filter((x) => x.o.slots.length > 1);
  const n = 3 * mixes.length;
  const r: number[] = [];
  const V: Mat = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const Jf: Mat = Array.from({ length: n }, () =>
    new Array<number>(3 * nF).fill(0),
  );
  const Jp: Mat = Jf.map((q) => [...q]);
  const readVar = (jac: Mat, s: RGB | undefined) =>
    s
      ? jac.reduce(
          (a, q) => a + q.reduce((b, v, c) => b + (v * s[c]) ** 2, 0),
          0,
        )
      : 0;
  mixes.forEach(({ o, i }, k) => {
    const row = rows.get(recipeKey(recipes[i]))!;
    const jac = row.jac!;
    const p = engineRgb(
      em,
      engineObs(em, o.slots, o.ratios),
      CONFIRM_PHOTONS,
      CONFIRM_SEED + 7 * i,
    );
    const a = linToLab(p.value);
    const b = linToLab(o.measuredLin);
    const d = a.map((v, c) => v - b[c]);
    const len = Math.hypot(...d);
    const w = len > 1e-9 ? deltaE00(a, b) / len : 1;
    const s2 =
      PHOTO_SD_DE00 ** 2 +
      SIGMA_MODEL_PRIOR.sigma ** 2 +
      mcSdDE00(p.value, p.variance) ** 2 +
      readVar(jac, se[i]);
    for (let c = 0; c < 3; c++) {
      r.push(w * d[c]);
      V[3 * k + c][3 * k + c] += s2 / 3;
      row.slots.forEach((f, q) => {
        for (let ch = 0; ch < 3; ch++) {
          Jf[3 * k + c][3 * f + ch] += jac[c][ch] * row.g[ch][q];
          const dR = rows.get(recipeKey(solo(f)))!.dRdu![ch];
          if (Math.abs(dR) > 1e-12)
            Jp[3 * k + c][3 * f + ch] += (jac[c][ch] * row.sU![ch][q]) / dR;
        }
      });
    }
  });
  // the solid cells: their reading error reaches every mixture of the filament through its albedo
  for (let f = 0; f < nF; f++) {
    const at = obs.flatMap((o, i) =>
      o.slots.length === 1 && o.slots[0] === f ? [i] : [],
    );
    if (!at.length || refs.includes(f)) continue;
    const jac = rows.get(recipeKey(solo(f)))!.jac!;
    const inv = invert(jac);
    if (!inv) continue;
    const s2 = PHOTO_SD_DE00 ** 2 + readVar(jac, se[at[0]]);
    const P = mm(
      Jp.map((q) => q.slice(3 * f, 3 * f + 3)),
      inv,
    );
    mm(P, tr(P)).forEach((q, i) =>
      q.forEach((v, j) => (V[i][j] += (v * s2) / 3)),
    );
  }
  // a filament the fit left at its estimate carries the estimate's own error
  for (let f = 0; f < nF; f++) {
    if (free.includes(f)) continue;
    const P = Jf.map((q) => q.slice(3 * f, 3 * f + 3));
    mm(P, tr(P)).forEach((q, i) =>
      q.forEach((v, j) => (V[i][j] += v * MU_PRIOR_SD ** 2)),
    );
  }
  const L = chol(V);
  const e = solveL(L, r);
  // orthonormal basis of the reachable space (Gram-Schmidt twice); a column that adds nothing beyond rounding is dropped
  const basis: number[][] = [];
  for (const f of free)
    for (let ch = 0; ch < 3; ch++) {
      let v = solveL(
        L,
        Jf.map((q) => q[3 * f + ch]),
      );
      const n0 = Math.sqrt(dot(v, v));
      for (let pass = 0; pass < 2; pass++)
        for (const b of basis) {
          const t = dot(v, b);
          v = v.map((x, i) => x - t * b[i]);
        }
      const n1 = Math.sqrt(dot(v, v));
      if (basis.length < n && n1 > n * Number.EPSILON * n0)
        basis.push(v.map((x) => x / n1));
    }
  const p = basis.length;
  const nu = n - p;
  const q1 = basis.reduce((s, b) => s + dot(e, b) ** 2, 0);
  const q2 = Math.max(0, dot(e, e) - q1);
  // two tests share GUARD_ALPHA (Bonferroni)
  const alpha = GUARD_ALPHA / 2;
  return {
    nu,
    p,
    q1,
    q2,
    misfit: nu > 0 && q2 > chi2Upper(nu, alpha),
    offset: nu > 0 && p > 0 && q1 / p / (q2 / nu) > fUpper(p, nu, alpha),
  };
}

async function card() {
  const cs = CAPTURE_SETS.find((s) => s.id === process.env.SET);
  if (!cs) throw new Error(`unknown capture set ${process.env.SET}`);
  const nSeeds = Number(process.env.SEEDS ?? 8);
  const targets = JSON.parse(
    loadFrozen(ROOT, FROZEN_FILES_V2).targetsJson,
  ) as TargetTable;
  const list = JSON.parse(
    readFileSync(
      resolve(ROOT, 'data/benchmark/production/calibrated/recipes-v1.json'),
      'utf8',
    ),
  ) as RecipeList;
  resetOptimizerState();
  const start = calibratedStart(BUILTIN_SET);
  const plan = planCard();
  const readings = readingsOf(targets, cs.photos);
  const refs = [plan.refs.black!, plan.refs.white!];
  const obsWith = (bases: typeof start.bases): Observation[] => [
    ...fitObservations(readings, plan, bases),
    ...refs.map((i, k) => ({
      slots: plan.nubs[i].recipe.slots.map((s) => s - 1),
      ratios: [1],
      angle: 90,
      measuredLin: toModelScale(k ? [1, 1, 1] : [0, 0, 0], 'kw', bases) as RGB,
    })),
  ];
  const obs = obsWith(start.bases);
  const accepted = new Set([...readings.map((r) => r.index), ...refs]);
  const ses = readingSes(
    readings.map((r) => ({
      index: r.index,
      relSe: r.relSe,
      whiteBase: start.bases.whiteBase,
      blackBase: start.bases.blackBase,
    })),
  );
  const free = (
    await runCoverage(
      await cleanEstimate(BUILTIN_SET),
      plan,
      accepted,
      ['limited', 'accepted'],
      undefined,
      { relSe: ses },
    )
  ).accepted!.calibrated;
  const from = await cleanStartModel(start.model, BUILTIN_SET, free);
  const recipes = [...list.card, ...list.sample];
  const predict = (m: Model) =>
    recipes.map((x) =>
      engineLin(
        m,
        x.c.map((v) => v - 1),
        x.r,
        20000,
        7,
      ),
    );
  const seOf = new Map(ses);
  const seList = [
    ...readings.map((r) => seOf.get(r.index)),
    undefined,
    undefined,
  ];
  if (process.env.GATE_MODE === 'cardguard') {
    // the fits of an earlier GATE_MODE=card run (SIM_IN): the albedo follows from mu_t and the solid reading
    const prev = JSON.parse(
      readFileSync(resolve(process.env.SIM_IN!, `card-${cs.id}.json`), 'utf8'),
    ) as { estimate: { mut: RGB[] }; fits: Record<string, { mut: RGB[] }>[] };
    const refit = (mut: RGB[]) => {
      const m = cloneModel(from);
      for (const f of free) {
        m.filaments[f].mut = [...mut[f]] as RGB;
        const solo = obs.find((o) => o.slots.length === 1 && o.slots[0] === f)!;
        m.filaments[f].alb = invertFilamentEngine(m, f, solo.measuredLin, {
          seed: 5,
          mcTarget: 0.3,
        } as never).alb;
      }
      return m;
    };
    const g = (mut: RGB[]) => guard(refit(mut), obs, seList, free, [3, 4]);
    writeFileSync(
      `${OUT}/cardguard-${cs.id}.json`,
      JSON.stringify({
        set: cs.id,
        fits: prev.fits.map((x) => ({
          coord: g(x.coord.mut),
          repeated: g(x.repeated.mut),
          lm: g(x.lm.mut),
        })),
      }),
    );
    return;
  }
  const describe = (m: Model) => ({
    misfit: misfit(m, obs),
    mut: m.filaments.map((f) => f.mut),
    lin: predict(m),
  });
  const owner = modelFromJson(
    (
      JSON.parse(
        readFileSync(
          resolve(ROOT, 'project/calibrations/owner-p3c-2026-12-10.json'),
          'utf8',
        ),
      ) as { model: ModelJson }
    ).model,
  );
  const ownerObs = obsWith({
    whiteBase: owner.measuredBase?.[4],
    blackBase: owner.measuredBase?.[3],
  });
  const out = {
    set: cs.id,
    free,
    cells: readings.length,
    estimate: describe(from),
    ownerMisfit: misfit(owner, ownerObs),
    fits: [] as unknown[],
  };
  for (let s = 0; s < nSeeds; s++) {
    const seed = 11 + 101 * s;
    const opts = { ...start.fitOptions(free), seed };
    const t0 = Date.now();
    const one = fitAll(from, obs, opts).model;
    const t1 = Date.now();
    const rep = repeatCoord(one, obs, opts);
    const t2 = Date.now();
    const lm = fitAll(from, obs, { ...opts, search: 'lm' }).model;
    out.fits.push({
      seed,
      coord: describe(one),
      repeated: {
        ...describe(rep.model),
        trace: rep.trace,
        capped: rep.capped,
      },
      lm: describe(lm),
      seconds: [t1 - t0, t2 - t1, Date.now() - t2].map((x) => x / 1000),
    });
    writeFileSync(`${OUT}/card-${cs.id}.json`, JSON.stringify(out));
    console.log(`${cs.id} seed ${seed} done, ${(Date.now() - t0) / 1000} s`);
  }
}

// ---- the pre-registered test -------------------------------------------------------------------------------------
const N_RUNS = 600;
/** runs that also get the descriptive arms */
const N_FAULT = 100;
const SEED_BASE = 6_000_000;
const TRUTH_SEED = 20261224;
const SCORE_SEED = 20261225;

type F = [name: string, hex: string, td: number];
// invented hex and TD, the tables of the focus card gate (focus_card_gate.sim.ts)
const COLOURS: Record<number, F[]> = {
  1: [
    ['Sky', '#1090c8', 3],
    ['DeepBlue', '#1040a0', 2],
    ['Teal', '#008878', 3],
    ['GlassCyan', '#30a8d8', 12],
  ],
  2: [
    ['Red', '#d02020', 3],
    ['Purple', '#703090', 2.5],
    ['Pink', '#e86090', 5],
    ['GlassRed', '#d83040', 12],
  ],
  3: [
    ['Lemon', '#f0e030', 4],
    ['Orange', '#f07010', 3.5],
    ['Green', '#30a040', 3],
    ['GlassYellow', '#e8d030', 12],
  ],
  4: [
    ['Coal', '#161616', 0.6],
    ['Jet', '#101010', 0.4],
    ['Graphite', '#282828', 1.2],
  ],
};
const K = 4;
const W = 5;

/** run i: the built-in CMYKW with slot i mod 5 replaced (0: none), by entry floor(i / 5) of that slot's list */
function setOf(i: number): FilamentSet {
  const slot = i % 5;
  const list = COLOURS[slot];
  const pick = list?.[Math.floor(i / 5) % list.length];
  return {
    id: `guard-${i}`,
    name: 'guard',
    filaments: BUILTIN_SET.filaments.map((f) =>
      pick && f.slot === slot
        ? { slot, name: pick[0], hex: pick[1], td: pick[2] }
        : { ...f, optics: undefined },
    ),
  };
}

/** standard normals of a stream named by a string (mulberry32 seeded by hash53, Box-Muller) */
function normals(key: string) {
  const u = mulberry32(parseInt(hash53(key).slice(-8), 16) >>> 0);
  return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}
/** `lab` moved by an isotropic Gaussian offset whose norm has rms `sd` */
const jitter = (lab: RGB, sd: number, z: () => number) =>
  lab.map((x) => x + (sd / Math.sqrt(3)) * z()) as RGB;
const zero = (r: Recipe) => r.slots.map((s) => s - 1);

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

function gateRun(i: number) {
  const seed = SEED_BASE + i;
  const set = setOf(i);
  const est = modelFromSet(set, { seed: ESTIMATE_SEED });
  const truth = cloneModel(est);
  set.filaments.forEach((_, f) => {
    const z = normals(`${seed}|filament|${f}`);
    truth.filaments[f].mut = est.filaments[f].mut.map(
      (v) => v * Math.exp(MU_PRIOR_SD * z()),
    ) as RGB;
    truth.filaments[f].alb = invertFilamentEngine(
      truth,
      f,
      est.measuredBase![f],
      { seed: 5, mcTarget: 0.3 } as never,
    ).alb;
  });
  /** the real colour of a mixture: the simulated truth plus that mixture's own model error */
  const real = (r: Recipe): RGB => {
    const lab = linToLab(
      engineLin(truth, zero(r), r.ratios, CONFIRM_PHOTONS, TRUTH_SEED),
    );
    return r.slots.length < 2
      ? lab
      : jitter(
          lab,
          SIGMA_MODEL_PRIOR.sigma,
          normals(`${seed}|model|${recipeKey(r)}`),
        );
  };
  const pure = (s: number): Recipe => ({ slots: [s], ratios: [1] });
  const design = canonicalDesign(
    { filaments: set.filaments, dark: K, white: W },
    CARD_MIXES,
  );
  const recipes = [...design.cells.map((x) => x.recipe), pure(K), pure(W)];
  const obs: Observation[] = recipes.map((r) => {
    const ref = r.slots.length === 1 && r.slots[0] >= K;
    const lab = ref
      ? real(r)
      : jitter(
          real(r),
          PHOTO_SD_DE00,
          normals(`${seed}|photo|${recipeKey(r)}`),
        );
    return {
      slots: zero(r),
      ratios: [...r.ratios],
      angle: 90,
      measuredLin: labToLin(lab).map((x) => Math.max(1e-4, x)) as RGB,
    };
  });
  const free = coverageOf(sensitivityRows(est, recipes), {
    recipes,
    cells: recipes.length - 2,
    stage: 'accepted',
    materials: set.filaments.map((f) => ({ slot: f.slot, name: f.name })),
    refs: { black: K, white: W },
  }).calibrated;
  const tg = targetsOf(recipes).map((r) => ({ r, lab: real(r) }));
  const rms = (m: Model) =>
    Math.sqrt(
      sum(
        tg.map(
          ({ r, lab }) =>
            deltaE00(
              linToLab(engineLin(m, zero(r), r.ratios, 30000, SCORE_SEED)),
              lab,
            ) ** 2,
        ),
      ) / tg.length,
    );
  const noSe = obs.map(() => undefined);
  const judge = (m: Model, o: Observation[]) => ({
    misfit: sum(misfit(m, o)),
    rss: sum(misfit(m, o).map((x) => x * x)),
    guard: guard(m, o, noSe, free, [K - 1, W - 1]),
  });
  const fit = (
    from: Model,
    o: Observation[],
    search: 'coord' | 'lm' = 'coord',
  ) => fitAll(cloneModel(from), o, { rounds: FIT_ROUNDS, free, search }).model;
  // filaments the gate leaves alone keep the estimate in every arm, the reference point included
  const fromTruth = cloneModel(truth);
  for (let f = 0; f < 5; f++)
    if (!free.includes(f)) fromTruth.filaments[f] = { ...est.filaments[f] };
  const user = fit(est, obs);
  // converged by construction: Levenberg-Marquardt started at the true optics, the app's own planned photons
  const converged = fit(fromTruth, obs, 'lm');
  const out: Record<string, unknown> = {
    run: i,
    seed,
    free,
    estimate: { rms: rms(est), misfit: sum(misfit(est, obs)) },
    user: { rms: rms(user), ...judge(user, obs) },
    converged: { rms: rms(converged), ...judge(converged, obs) },
  };
  if (i < N_FAULT) {
    // descriptive: the default search started at the true optics
    out.coordFromTruth = judge(fit(fromTruth, obs), obs);
    // descriptive: two mixture cells read for one another; the wrong filament loaded in one colour slot
    const mixes = obs.flatMap((o, k) => (o.slots.length > 1 ? [k] : []));
    const a = mixes[i % mixes.length];
    const b = mixes[(i + 1) % mixes.length];
    const swapped = obs.map((o, k) =>
      k === a
        ? { ...o, measuredLin: obs[b].measuredLin }
        : k === b
          ? { ...o, measuredLin: obs[a].measuredLin }
          : o,
    );
    out.cellFault = judge(fit(fromTruth, swapped, 'lm'), swapped);
    const slot = i % 3;
    const other = (slot + 1) % 3;
    const wrong = cloneModel(truth);
    wrong.filaments[slot] = { ...truth.filaments[other] };
    const wrongObs = obs.map((o, k) => {
      if (!o.slots.includes(slot)) return o;
      const lab = linToLab(
        engineLin(wrong, o.slots, o.ratios, CONFIRM_PHOTONS, TRUTH_SEED),
      );
      const z = normals(`${seed}|wrong|${k}`);
      return {
        ...o,
        measuredLin: labToLin(
          jitter(
            lab,
            Math.hypot(
              PHOTO_SD_DE00,
              o.slots.length > 1 ? SIGMA_MODEL_PRIOR.sigma : 0,
            ),
            z,
          ),
        ).map((x) => Math.max(1e-4, x)) as RGB,
      };
    });
    const startWrong = cloneModel(wrong);
    for (let f = 0; f < 5; f++)
      if (!free.includes(f)) startWrong.filaments[f] = { ...est.filaments[f] };
    out.wrongFilament = judge(fit(startWrong, wrongObs, 'lm'), wrongObs);
  }
  return out;
}

const binCdf = (k: number, n: number, p: number) => {
  let t = 0;
  for (let j = 0; j <= k; j++)
    t += Math.exp(
      lnGamma(n + 1) -
        lnGamma(j + 1) -
        lnGamma(n - j + 1) +
        j * Math.log(p) +
        (n - j) * Math.log(1 - p),
    );
  return t;
};
/** root of a function that decreases in p */
const bisect = (f: (p: number) => number) => {
  let lo = 1e-12;
  let hi = 1 - 1e-12;
  for (let i = 0; i < 100; i++) {
    const p = (lo + hi) / 2;
    if (f(p) > 0) lo = p;
    else hi = p;
  }
  return (lo + hi) / 2;
};
/** exact one-sided 95 % bounds of a rate (Clopper and Pearson 1934) */
const upperRate = (x: number, n: number) =>
  x >= n ? 1 : bisect((p) => binCdf(x, n, p) - GUARD_ALPHA);
const lowerRate = (x: number, n: number) =>
  x <= 0 ? 0 : bisect((p) => GUARD_ALPHA - (1 - binCdf(x - 1, n, p)));

interface Judged {
  rms: number;
  misfit: number;
  rss: number;
  guard: Guard;
}
interface GateRun {
  run: number;
  estimate: { rms: number };
  user: Judged;
  converged: Judged;
  coordFromTruth?: Judged;
  cellFault?: Judged;
  wrongFilament?: Judged;
  failed?: string;
}

function merge() {
  const dir = process.env.SHARDS!;
  const all = readdirSync(dir)
    .filter((f) => /^guard_\d+\.json$/.test(f))
    .map((f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as GateRun)
    .sort((a, b) => a.run - b.run);
  const runs = all.filter((r) => !r.failed);
  const fires = (j: Judged) => j.guard.misfit || j.guard.offset;
  const rate = (js: Judged[]) => {
    const x = js.filter(fires).length;
    const n = js.length;
    return {
      n,
      fired: x,
      byMisfit: js.filter((j) => j.guard.misfit).length,
      byOffset: js.filter((j) => j.guard.offset).length,
      lower: n ? lowerRate(x, n) : null,
      upper: n ? upperRate(x, n) : null,
    };
  };
  const harmful = runs
    .filter((r) => r.user.rms > r.estimate.rms)
    .map((r) => r.user);
  const stalled = runs
    .filter((r) => r.user.rss > r.converged.rss)
    .map((r) => r.user);
  const falseAlarm = rate(runs.map((r) => r.converged));
  const catchHarm = rate(harmful);
  const complete = all.length === N_RUNS && runs.length === N_RUNS;
  const result = {
    complete,
    runs: all.length,
    failed: all.filter((r) => r.failed).map((r) => [r.run, r.failed]),
    falseAlarm,
    catchHarm,
    passFalseAlarm:
      complete && falseAlarm.upper !== null && falseAlarm.upper <= GUARD_ALPHA,
    passCatch: complete && catchHarm.lower !== null && catchHarm.lower >= POWER,
    stalled: rate(stalled),
    allUserFits: rate(runs.map((r) => r.user)),
    coordFromTruth: rate(runs.flatMap((r) => r.coordFromTruth ?? [])),
    quietButHarmful: harmful.filter((j) => !fires(j)).length,
    cellFault: rate(runs.flatMap((r) => r.cellFault ?? [])),
    wrongFilament: rate(runs.flatMap((r) => r.wrongFilament ?? [])),
    // [run, estimate rms, then rms, misfit, q1, p, q2, nu of the user's fit and of the converged one]
    perRun: runs.map((r) =>
      [
        r.run,
        r.estimate.rms,
        ...[r.user, r.converged].flatMap((j) => [
          j.rms,
          j.misfit,
          j.guard.q1,
          j.guard.p,
          j.guard.q2,
          j.guard.nu,
        ]),
      ].map((v) => Number(v.toFixed(2))),
    ),
  };
  const { perRun: _p, ...head } = result;
  console.log(JSON.stringify(head, null, 1));
  writeFileSync(`${OUT}/fit_guard.json`, JSON.stringify(result));
}

it('fit guard', async () => {
  mkdirSync(OUT, { recursive: true });
  const mode = process.env.GATE_MODE ?? 'card';
  if (mode === 'card' || mode === 'cardguard') await card();
  else if (mode === 'merge') merge();
  else if (mode === 'gate') {
    for (let i = Number(process.env.R0); i < Number(process.env.R1); i++) {
      const t0 = Date.now();
      let r: Record<string, unknown>;
      try {
        r = gateRun(i);
      } catch (e) {
        r = { run: i, failed: String(e) };
      }
      writeFileSync(`${OUT}/guard_${i}.json`, JSON.stringify(r));
      // no result in the log
      console.log(
        `run ${i} ${r.failed ? 'FAILED' : 'done'} ${((Date.now() - t0) / 1000).toFixed(0)} s`,
      );
    }
  } else throw new Error(`GATE_MODE ${mode}`);
});
