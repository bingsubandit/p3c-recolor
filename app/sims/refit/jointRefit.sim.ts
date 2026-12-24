import { it } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { deltaE00, linToLab, type Lab, type RGB } from '../../src/lib/color';
import { solveMonotone } from '../../src/lib/lightmodel/calibrate';
import { levenbergMarquardt } from '../../src/lib/lightmodel/leastSquares';
import {
  fitTarget,
  mcSdDE00,
  photonsFor,
} from '../../src/lib/lightmodel/photonBudget';
import { runKernel } from '../../src/lib/lightmodel/v2/kernel';
import { buildKernelInput } from '../../src/lib/lightmodel/v2/predict';
import { NO_BLACK } from '../../src/lib/lightmodel/v2/materials';
import type {
  Backing,
  ModelV2,
  ObsGeometry,
  RecipeRef,
} from '../../src/lib/lightmodel/v2/types';
import {
  PAPER_R,
  PLATE_LAYER,
} from '../../src/lib/calibration/v3/observations';
import { WEDGE_FAR, WEDGE_NEAR } from '../../src/lib/calibration/v3/wedge';
import shipped from '../../tests/fixtures/historical/model_cone.json' with { type: 'json' };
import {
  BUILTIN_HEXES,
  BUILTIN_TDS,
  uncalibratedModel,
} from '../../scripts/benchLib';
import { loadData, wallGeom, solo } from '../likeForLikeLib';

// Joint wall + top-down wedge refit of the built-in optics (model_cone.json) through the engine kernel. Provenance and
// pre-registration: project/research/refit-2026-12/README.md. The data, the free parameters (mu_t of 5 filaments x 3
// channels and the back reflector Rb, albedo inverted per channel so each pure 1.2 mm wall matches its measured colour)
// and the objective (mean wall dE76 + 1.0 x mean wedge-tile dE76, 32 walls and 60 tiles of wedge photo 1) are those of
// project/research/joint-fit/scripts/fit.py. What changes: the forward model is the engine kernel (reciprocal
// estimator, exact boundaries) with the K|W window of the wedge; the search is the app's Levenberg-Marquardt (`lm`
// with 2 rounds of 4 iterations = "lmfast", calibrate.ts) or its coordinate search, with the same photon planning.
// ENV: SEARCH=lm|coord|eval, START=prior|cold|shipped, LMITERS (default 4), LMROUNDS (default 2).
const ROOT = new URL('../../../', import.meta.url).pathname;
const OUT =
  process.env.SIM_OUT ?? '/tmp/claude-0/s/258095967343/scratchpad/refit_out';
mkdirSync(OUT, { recursive: true });
const SEARCH = process.env.SEARCH ?? 'lm';
const START = process.env.START ?? 'prior';
const LM_ITERS = Number(process.env.LMITERS ?? 4);
const LM_ROUNDS = Number(process.env.LMROUNDS ?? 2);
const FIT_SEED = 11;
const PILOT = 2000;
const U_MAX = 11.5;
const FD_STEP = 0.1;
const MU_BOX = 32;
const K = 3,
  W = 4,
  NF = 5;
const TH = [0.2, 0.4, 0.6, 0.8, 1.2, 1.6];
const ROWS = [0, 1, 2, 4, 3]; // Cyan, Magenta, Yellow, White, Black (wedge photo 1 rows)
const SBASE = 1.2;

type Lin = [number, number, number];
const lab = (v: ArrayLike<number>): Lab =>
  linToLab([
    Math.max(v[0], 1e-6),
    Math.max(v[1], 1e-6),
    Math.max(v[2], 1e-6),
  ] as RGB);
const dLab = (a: Lab, b: Lab): Lab => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const de76 = (a: Lab, b: Lab) => Math.hypot(...dLab(a, b));

const data = loadData(ROOT);
if (data.items.length !== 32) throw new Error('expected 32 wall swatches');

// ---- observations ------------------------------------------------------------------------------------------------
const half = (h: 'K' | 'W'): Backing => ({
  kind: 'solid',
  material: h === 'K' ? K : W,
  thickness: SBASE,
  then: { kind: 'lambert', r: PAPER_R },
});
/** Wedge tile t over the K or W half of the K|W base, sampled 1.7 to 4.0 mm from the edge (the app's wedge window). */
const tileGeom = (h: 'K' | 'W', t: number): ObsGeometry => ({
  mode: 'top',
  theta: 0,
  psi: 0,
  depth: t,
  layer: PLATE_LAYER,
  backing: half(h),
  window: {
    x0: h === 'K' ? -WEDGE_FAR : WEDGE_NEAR,
    x1: h === 'K' ? -WEDGE_NEAR : WEDGE_FAR,
    xEdge: 0,
    left: half('K'),
    right: half('W'),
  },
});
interface Obs {
  kind: 'wall' | 'tile' | 'bare';
  recipe: RecipeRef;
  geom: ObsGeometry;
  deps: number[];
  usesRb: boolean;
  /** wall: measured linear colour */
  meas?: Lin;
  /** tile: row filament, thickness, side, raw measured (over W, over K of the row) */
  f?: number;
  t?: number;
  side?: 'W' | 'K';
}
const obs: Obs[] = [];
data.items.forEach((x) => {
  const recipe = { comps: x.comps, ratios: x.ratios };
  obs.push({
    kind: 'wall',
    recipe,
    geom: wallGeom(recipe, x.depth, x.core, 'mirror'),
    deps: [...new Set([...x.comps, ...(x.core >= 0 ? [x.core] : [])])],
    usesRb: x.core < 0,
    meas: x.meas as Lin,
  });
});
const nWall = obs.length;
const iBareK = obs.length;
obs.push({
  kind: 'bare',
  recipe: solo(K),
  geom: tileGeom('K', 0),
  deps: [K, W],
  usesRb: false,
  side: 'K',
});
const iBareW = obs.length;
obs.push({
  kind: 'bare',
  recipe: solo(W),
  geom: tileGeom('W', 0),
  deps: [K, W],
  usesRb: false,
  side: 'W',
});
for (const f of ROWS)
  for (const t of TH)
    for (const side of ['W', 'K'] as const)
      obs.push({
        kind: 'tile',
        recipe: solo(f),
        geom: tileGeom(side, t),
        deps: [...new Set([f, K, W])],
        usesRb: false,
        f,
        t,
        side,
      });
const tileIdx = obs
  .map((o, i) => (o.kind === 'tile' ? i : -1))
  .filter((i) => i >= 0);
const nTile = tileIdx.length;
const pureGeom = Array.from({ length: NF }, (_, f) =>
  wallGeom(solo(f), 1.2, -1, 'mirror'),
);

// ---- model state -------------------------------------------------------------------------------------------------
const keys: [number, number][] = [];
for (let f = 0; f < NF; f++) for (let c = 0; c < 3; c++) keys.push([f, c]);
const nK = keys.length; // 15; x[15] = ln(1 - Rb)
const RB_LO = Math.log(0.02),
  RB_HI = Math.log(0.98);

const m: ModelV2 = {
  family: 'v2',
  filaments: Array.from({ length: NF }, () => ({
    mut: [1, 1, 1] as RGB,
    alb: [0.9, 0.9, 0.9] as RGB,
    g: 0,
  })),
  ri: 0.6,
  interior: { kind: 'mirror', rback: 0.9 },
  layer: PLATE_LAYER,
  depth: 1.2,
  blackModel: 'physical',
  black: NO_BLACK,
  deposit: 0,
} as ModelV2;
const mut: number[][] = Array.from({ length: NF }, () => [1, 1, 1]);
const alb: number[][] = Array.from({ length: NF }, () => [0.9, 0.9, 0.9]);
let rb = 0.9;
let steps = 0;
let seedOff = 0;
const nObs = obs.map(() => PILOT);
const nPure = Array.from({ length: NF }, () => PILOT);

const sync = (c: number) => {
  for (let f = 0; f < NF; f++) {
    m.filaments[f].mut[c] = mut[f][c];
    m.filaments[f].alb[c] = alb[f][c];
  }
  (m.interior as { rback: number }).rback = rb;
};
const run = (
  rec: RecipeRef,
  geom: ObsGeometry,
  c: number,
  n: number,
  seed: number,
) => {
  sync(c);
  const out = runKernel(buildKernelInput(m, rec, geom, c, n, seed).input);
  steps += out.steps;
  return { value: out.value, variance: out.variance ?? 0 };
};

// ---- albedo inversion (cached) -----------------------------------------------------------------------------------
const invCache = new Map<string, number>();
const invert = (f: number, c: number, n: number, guess: number): number => {
  const key = `${f}|${c}|${mut[f][c]}|${rb}|${n}`;
  const hit = invCache.get(key);
  if (hit !== undefined) return hit;
  const tgt = data.base[f][c];
  let se = 0;
  const g = (x: number) => {
    alb[f][c] = 1 - Math.exp(-x);
    const r = run(solo(f), pureGeom[f], c, n, FIT_SEED + 1000);
    se = Math.sqrt(r.variance);
    return r.value - tgt;
  };
  const x = solveMonotone(
    g,
    -Math.log(1 - Math.min(0.99999, Math.max(0.001, guess))),
    0,
    U_MAX,
    () => se / 4,
    14,
  );
  const a = 1 - Math.exp(-x);
  invCache.set(key, a);
  return a;
};
let finalPure = false;
const setX = (x: number[]) => {
  rb = 1 - Math.exp(x[nK]);
  keys.forEach(([f, c], k) => (mut[f][c] = Math.exp(x[k])));
  keys.forEach(([f, c]) => {
    alb[f][c] = invert(f, c, finalPure ? nPure[f] * 4 : nPure[f], alb[f][c]);
  });
};
const getX = () => [
  ...keys.map(([f, c]) => Math.log(mut[f][c])),
  Math.log(1 - rb),
];

// ---- predictions (cached per observation and channel) ------------------------------------------------------------
const cache = new Map<string, { value: number; variance: number }>();
const predCh = (
  i: number,
  c: number,
  n = nObs[i],
  seed = FIT_SEED + seedOff + i * 7,
) => {
  const o = obs[i];
  const sig =
    o.deps.map((f) => `${mut[f][c]},${alb[f][c]}`).join(';') +
    (o.usesRb ? `;${rb}` : '');
  const key = `${i}|${c}|${n}|${seed}|${sig}`;
  let v = cache.get(key);
  if (!v) {
    v = run(o.recipe, o.geom, c, n, seed);
    cache.set(key, v);
  }
  return v;
};
interface Pred {
  lin: Lin[];
  vari: Lin[];
  /** measured colour of every observation (walls: as is; tiles: two-point normalised with the model's own bare halves) */
  meas: Lin[];
}
const predAll = (
  n?: (i: number) => number,
  seed?: (i: number) => number,
): Pred => {
  const lin: Lin[] = [],
    vari: Lin[] = [];
  obs.forEach((_, i) => {
    const l: number[] = [],
      v: number[] = [];
    for (let c = 0; c < 3; c++) {
      const r = predCh(i, c, n?.(i), seed?.(i));
      l.push(r.value);
      v.push(r.variance);
    }
    lin.push(l as Lin);
    vari.push(v as Lin);
  });
  const Kp = lin[iBareK],
    Wp = lin[iBareW];
  const meas: Lin[] = obs.map((o) => {
    if (o.kind !== 'tile') return (o.meas ?? [0, 0, 0]) as Lin;
    const w = data.wedge[o.f!];
    const raw = w.tiles[o.t!][o.side === 'W' ? 0 : 1];
    return [0, 1, 2].map(
      (c) =>
        Kp[c] + ((raw[c] - w.vK[c]) / (w.vW[c] - w.vK[c])) * (Wp[c] - Kp[c]),
    ) as Lin;
  });
  return { lin, vari, meas };
};
const errs = (p: Pred) => {
  const wall: number[] = [],
    tile: number[] = [],
    wall00: number[] = [],
    tile00: number[] = [];
  obs.forEach((o, i) => {
    if (o.kind === 'bare') return;
    const a = lab(p.lin[i]),
      b = lab(p.meas[i]);
    (o.kind === 'wall' ? wall : tile).push(de76(a, b));
    (o.kind === 'wall' ? wall00 : tile00).push(deltaE00(a, b));
  });
  return { wall, tile, wall00, tile00 };
};
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const q = (v: number[], x: number) =>
  [...v].sort((a, b) => a - b)[
    Math.min(v.length - 1, Math.floor(x * v.length))
  ];
/** the original objective: mean wall dE76 + 1.0 x mean tile dE76 */
const J76 = (p: Pred) => {
  const e = errs(p);
  return mean(e.wall) + mean(e.tile);
};
/** LM residual: Lab differences scaled so that |r|^2 = mean wall dE76^2 + mean tile dE76^2 */
const residual = (p: Pred): number[] => {
  const r: number[] = [];
  obs.forEach((o, i) => {
    if (o.kind === 'bare') return;
    const w = Math.sqrt(1 / (o.kind === 'wall' ? nWall : nTile));
    const d = dLab(lab(p.lin[i]), lab(p.meas[i]));
    r.push(w * d[0], w * d[1], w * d[2]);
  });
  return r;
};
const stats = (p: Pred) => {
  const e = errs(p);
  const s = (a: number[]) => ({
    n: a.length,
    mean: mean(a),
    median: q(a, 0.5),
    p90: q(a, 0.9),
  });
  return {
    J76: mean(e.wall) + mean(e.tile),
    wall76: s(e.wall),
    tile76: s(e.tile),
    wall00: s(e.wall00),
    tile00: s(e.tile00),
  };
};

// ---- photon plan (calibrate.ts): pilot, then n = N0 (sd / tau)^2 per observation and per pure wall ------------------
const involves = Array.from(
  { length: NF },
  (_, f) => obs.filter((o) => o.deps.includes(f)).length,
);
const sorted = [...involves].sort((a, b) => a - b);
const mcTarget = Number(
  process.env.MCTARGET ?? fitTarget(sorted[sorted.length >> 1]),
);
const replan = (tau: number) => {
  const p = predAll();
  obs.forEach((_, i) => {
    nObs[i] = photonsFor(mcSdDE00(p.lin[i], p.vari[i]), nObs[i], tau);
  });
  for (let f = 0; f < NF; f++) {
    const v: number[] = [],
      vv: number[] = [];
    for (let c = 0; c < 3; c++) {
      const r = run(solo(f), pureGeom[f], c, nPure[f], FIT_SEED + 1000);
      v.push(r.value);
      vv.push(r.variance);
    }
    nPure[f] = photonsFor(mcSdDE00(v, vv), nPure[f], tau);
  }
};

it('joint refit', () => {
  const t0 = Date.now();
  const log: unknown[] = [];
  // ---- start ----
  if (START === 'shipped') {
    (shipped.mut as number[][]).forEach((r, f) =>
      r.forEach((v, c) => (mut[f][c] = v)),
    );
    (shipped.albedo as number[][]).forEach((r, f) =>
      r.forEach((v, c) => (alb[f][c] = v)),
    );
    rb = shipped.rback;
  } else if (START === 'cold') {
    for (let f = 0; f < NF; f++) for (let c = 0; c < 3; c++) mut[f][c] = 10;
    rb = 0.5;
  } else {
    const p0 = uncalibratedModel(BUILTIN_HEXES, {
      td: BUILTIN_TDS,
      photons: 3000,
      iters: 14,
      seed: 7,
    });
    p0.filaments.forEach((fl, f) => fl.mut.forEach((v, c) => (mut[f][c] = v)));
    p0.filaments.forEach((fl, f) => fl.alb.forEach((v, c) => (alb[f][c] = v)));
    rb = p0.rback;
  }
  const start = {
    mut: mut.map((r) => [...r]),
    alb: alb.map((r) => [...r]),
    rb,
  };
  const nRounds = SEARCH === 'coord' ? 3 : LM_ROUNDS;
  const tauOf = (r: number) => mcTarget * 2 ** (nRounds - 1 - r);
  if (START !== 'shipped') setX(getX());
  let pr = predAll();
  if (SEARCH !== 'eval') {
    replan(tauOf(0));
    setX(getX());
    pr = predAll();
  }
  const J0 = J76(pr);
  log.push({ event: 'start', J: J0, mcTarget, involves });
  if (SEARCH === 'lm') {
    const lo = getX().map((v, k) => (k < nK ? v - Math.log(MU_BOX) : RB_LO));
    const hi = getX().map((v, k) => (k < nK ? v + Math.log(MU_BOX) : RB_HI));
    let x = getX();
    for (let r = 0; r < nRounds; r++) {
      if (r > 0) replan(tauOf(r));
      const res = levenbergMarquardt(x.slice(), {
        lo,
        hi,
        maxIter: LM_ITERS,
        fdStep: FD_STEP,
        residual: (xx) => {
          setX(xx);
          return residual(predAll());
        },
        onIter: (iter, cost) => log.push({ event: 'lm', round: r, iter, cost }),
      });
      x = res.x;
      setX(x);
      log.push({
        event: 'lm-round',
        round: r,
        cost: res.cost,
        iterations: res.iterations,
        evals: res.evals,
        J: J76(predAll()),
      });
    }
  } else if (SEARCH === 'coord') {
    const STEPS = [
      [0.3, 0.6, 1.6, 3.0],
      [0.75, 0.9, 1.12, 1.35],
      [0.92, 0.97, 1.03, 1.08],
    ];
    setX(getX());
    let best = J76(predAll());
    for (let r = 0; r < STEPS.length; r++) {
      if (r > 0) {
        replan(tauOf(r));
        setX(getX());
        best = J76(predAll());
      }
      for (let k = 0; k <= nK; k++) {
        for (const fct of STEPS[r]) {
          const x0 = getX();
          const x1 = x0.slice();
          if (k < nK) x1[k] = x0[k] + Math.log(fct);
          else {
            // Rb: toward 1 for a factor above 1 (the original's rule), clipped to [0.02, 0.98]
            const r0 = 1 - Math.exp(x0[nK]);
            const r1 = fct < 1 ? r0 * fct : 1 - (1 - r0) / fct;
            x1[nK] = Math.log(1 - Math.min(0.98, Math.max(0.02, r1)));
          }
          setX(x1);
          const v = J76(predAll());
          if (v < best) best = v;
          else setX(x0);
        }
      }
      log.push({ event: 'coord-round', round: r, J: best });
    }
  }
  // ---- final polish: re-invert the albedo at 4x the pure photons, then score on the fit photons ----
  if (SEARCH !== 'eval') {
    finalPure = true;
    setX(getX());
    finalPure = false;
  }
  const fitSeconds = (Date.now() - t0) / 1000;
  const pf = predAll();
  const atFit = stats(pf);
  // fresh seed, fixed 100000 photons everywhere, same albedo (no re-inversion): the noise-free-ish value of the objective
  const hold = { x: getX(), alb: alb.map((r) => [...r]) };
  const pfresh = predAll(
    () => 100000,
    (i) => 7919 + i * 13,
  );
  const fresh = stats(pfresh);
  // the same optics with the albedo re-inverted by the engine to the pure walls (for the shipped start)
  let reinv: unknown;
  if (START === 'shipped') {
    finalPure = true;
    setX(hold.x);
    finalPure = false;
    reinv = {
      alb: alb.map((r) => [...r]),
      fresh: stats(
        predAll(
          () => 100000,
          (i) => 7919 + i * 13,
        ),
      ),
    };
  }
  const out = {
    search: SEARCH,
    start: START,
    lmIters: LM_ITERS,
    lmRounds: LM_ROUNDS,
    mcTarget,
    startParams: start,
    mut: mut.map((r) => [...r]),
    albedo: hold.alb,
    rback: rb,
    atFitPhotons: atFit,
    fresh100k: fresh,
    reinvertedShipped: reinv,
    photons: { obs: nObs, pure: nPure },
    steps,
    fitSeconds,
    log,
  };
  writeFileSync(
    `${OUT}/refit_${SEARCH}_${START}${LM_ITERS !== 4 ? `_it${LM_ITERS}` : ''}.json`,
    JSON.stringify(out),
  );
  console.log(
    JSON.stringify({
      search: SEARCH,
      start: START,
      J0,
      atFit: atFit.J76,
      fresh: fresh.J76,
      rback: rb,
      fitSeconds,
      steps,
    }),
  );
}, 21600000);
