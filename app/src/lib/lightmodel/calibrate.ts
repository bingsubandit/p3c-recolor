import { deltaE00, linToLab, SCALE_FLOOR, type RGB } from '../color';
import { cloneModel, type FilamentOptics, type Model } from './model';
import { CONVENTIONS, snapshotFromModel } from './material';
import {
  isUnsupported,
  liveOptics,
  prepare,
  type Prepared,
  type PredictRequest,
} from './predictApi';
import {
  fitTarget,
  mcSdDE00,
  PHOTO_NOISE_DE00,
  photonsFor,
} from './photonBudget';
import {
  cmaes,
  evidenceGamma,
  levenbergMarquardt,
  solveSpd,
} from './leastSquares';

/** slots are 0-based filament indices (0=C .. 4=W); measuredLin is white-normalised linear RGB. */
export interface Observation {
  slots: number[];
  ratios: number[];
  angle: number;
  measuredLin: RGB;
  /** channels whose reading is at or below 0 before the floor (calibration/measure.ts `outOfRange`) */
  outOfRange?: number[];
}

export interface FitOptions {
  /**
   * Fixed photons for every evaluation (tests, `?calphotons`). Absent: each observation gets the photons its own
   * Monte Carlo noise needs to reach `mcTarget` (photonBudget.ts), re-planned at the start of every round.
   */
  photons?: number;
  /** dE00 sd of one observation's prediction that the planned photons aim for (default `fitTarget` of the observations per filament) */
  mcTarget?: number;
  /** coordinate-search rounds; each uses progressively finer multiplicative steps */
  rounds?: number;
  stepSets?: number[][];
  seed?: number;
  /** photons for the final albedo re-inversion and re-scoring (default 3x fixed photons; planned when photons is absent) */
  finalPhotons?: number;
  /** bisection iterations for albedo inversion */
  invertIters?: number;
  /**
   * 0-based filaments allowed to change (fitAll); the others keep their optics. Observations that
   * involve a fixed filament still constrain the free ones. Default: every filament in the observations.
   */
  free?: number[];
  /**
   * (0-based filament, channel) pairs allowed to change (fitAll; the coverage rule 's5' frees pair by pair, D-c of the
   * coverage criterion). Overrides `free`: the fitted filaments are those with a pair listed, and every other channel of
   * them is pinned at its current mu_t (its albedo is still inverted from the pure observation, as for any pinned pair).
   * Absent: whole filaments (`free`).
   */
  freePairs?: [number, number][];
  /**
   * Search method (leastSquares.ts; selection rule in project/research/fit-search-selection-2026-12.md).
   * Default `coord`: per-coordinate multiplicative steps. `lm`: Levenberg-Marquardt in log mu_t with sample size growth.
   * `multistart`: `coord` from three starts, confirmed at 4x photons. `cmaes`: CMA-ES on log mu_t.
   * `lmmap`: `lm` with a Gaussian prior on log mu_t centred on the starting estimate (MAP, Tikhonov rows); see `priorSigma`.
   */
  search?: FitSearch;
  /** LM rounds (sample size growth: the photon target halves each round, default 2) and iterations per round (default 4) */
  lmRounds?: number;
  lmIters?: number;
  /**
   * `lmmap`: sd of the prior on ln mu_t around the starting estimate theta0 (prior rows (theta - theta0) / sigma_p
   * appended to the dE00 residuals). Default ln 2 (`PRIOR_SIGMA`).
   */
  priorSigma?: number;
  /**
   * `lmeb`: precision alpha_c of the Gaussian prior on ln mu_t, one per channel (project/research/lmeb-predeclaration-2026-12.md).
   * Default `LMEB_ALPHA` (the empirical-Bayes estimate on the Prusa fitting set; absent until committed).
   */
  alpha?: readonly number[];
  /**
   * Descriptive diagnostic only (never default): the engine kernel draws at an anchor, the accepted point at the start
   * of each LM round, and reweights to the live optics; the effective sample size is reported in `ess`.
   */
  anchored?: boolean;
  /**
   * Off by default (project/research/card-clip-prereg-2026-12.md). For a channel that a fitted filament's solid
   * reading has out of range, the albedo is not inverted from that reading: it starts at the starting model's and is one
   * more coordinate of the search, after the filament's extinctions, in u = -ln(1 - albedo). `coord` and `lm` only.
   * `references`: the 0-based filaments of the card's black and white strips. They are never released: their strips
   * define the reading scale, so one that reads 0 is a bad reference, not a colour out of range.
   */
  releaseOutOfRange?: { references: readonly number[] };
  /** keep albedo fixed instead of re-inverting from the pure observation */
  fixedAlbedo?: boolean;
  /**
   * Diagnostic only (`lm` search, no prior): report the Laplace quantities of the accepted point (`FitResult.laplace`).
   * Costs one extra Jacobian; the fit itself is unchanged.
   */
  laplace?: boolean;
  /**
   * (`lm` only) Iterations of the last LM round (default `lmIters`); with `lmTolSeeds` it is the safety cap.
   */
  lmLastIters?: number;
  /**
   * (`lm` only) stop the last LM round when the linear model's predicted decrease of the objective (1/2 |r|^2,
   * dE00 units) is below the Monte Carlo sd of that objective. The sd is measured before the last round at the accepted
   * point as the spread over this many evaluations with other photon seeds (observations and albedo inversions), and
   * again at the end (reported in `LaplaceInfo.noise`).
   */
  lmTolSeeds?: number;
  /** centre (ln mu_t per filament, all channels) of the box [centre / B, centre x B]; default the starting optics */
  boxCentre?: number[];
  /** parameters held at a given ln mu_t (their albedo follows the pure cell) and left out of the search */
  pin?: { f: number; c: number; theta: number }[];
  onProgress?: (fraction: number, objective: number) => void;
}

export type FitSearch =
  'coord' | 'lm' | 'lmmap' | 'lmeb' | 'multistart' | 'cmaes';

/** The search a fit uses when `search` is not set (read by the production scorecard for its manifest). */
export const defaultFitSearch = (): FitSearch => DEFAULT_SEARCH;

/**
 * Read-only view of the fit's search settings and priors for the prediction-config manifest
 * (predictionConfig.ts). Reads the constants below; changes nothing.
 */
export const fitSearchSettings = () => ({
  defaultSearch: DEFAULT_SEARCH,
  coordSteps: DEFAULT_STEPS,
  lmRounds: LM_ROUNDS,
  lmIters: LM_ITERS,
  lmFdStep: FD_STEP,
  muBox: MU_BOX,
  multistartScales: START_SCALES,
  cmaSigma0: CMA_SIGMA0,
  cmaEvals: CMA_EVALS,
  pilotPhotons: PILOT_PHOTONS,
  albedoUMax: U_MAX,
  priorSigma: PRIOR_SIGMA,
  lmebAlpha: LMEB_ALPHA ?? null,
  lmebAlphaInit: LMEB_ALPHA_INIT,
  lmebBeta0: LMEB_BETA0,
  lmebOuter: LMEB_OUTER,
});

export interface FitResult {
  /** new optics of the fitted filament (fitFilament only) */
  optics?: FilamentOptics;
  model: Model;
  before: number[];
  after: number[];
  /** kernel steps spent by the engine (a machine independent cost measure) */
  steps?: number;
  /** observation-level noise target the photons were planned for (absent with fixed photons) */
  mcTarget?: number;
  /** `lmeb`: the evidence quantities at the final MAP (see `Evidence`) */
  evidence?: Evidence;
  /** `lm` with `laplace`: the Gauss-Newton information at the accepted point (see `LaplaceInfo`) */
  laplace?: LaplaceInfo;
  /** anchored runs: effective sample size share of the likelihood ratios over the last round's evaluations */
  ess?: { min: number; median: number; minAll: number };
}

/**
 * Gauss-Newton information of an unpenalised `lm` fit at its accepted point. The Jacobian J is
 * that of the dE00-scaled Lab residuals in ln mu_t (forward differences of `FD_STEP` under common random numbers).
 * With the misfit-as-noise scale s^2 = rss / nu, Var(theta_k) = s^2 invDiag[k] (Seber and Wild 1989, ch. 2).
 */
export interface LaplaceInfo {
  /** parameter k is the pair [filament, channel] */
  keys: [number, number][];
  /** ln mu_t of every parameter at the accepted point */
  theta: number[];
  /** [(J'J)^-1]_kk; NaN when J'J is not positive definite */
  invDiag: number[];
  /** a parameter that sits on a bound of the box mu_t0 x [1/B, B] (its estimate is not interior) */
  atBound: boolean[];
  /** residual sum of squares (dE00^2), and its share per observation index */
  rss: number;
  rows: { obs: number; sq: number }[];
  /** residual degrees of freedom: 3 per non-pure observation in scope minus the parameters (pure cells are exact) */
  nu: number;
  nEff: number;
  p: number;
  /** per Levenberg-Marquardt round: iterations used and the cap; used < cap means a tolerance stop */
  rounds: {
    iterations: number;
    maxIter: number;
    /** tolerance (step, gain or predicted decrease), stall (no descent step found) or cap */
    stop: 'tolerance' | 'stall' | 'cap';
  }[];
  /** `lmTolSeeds`: objective noise sd before the last round and at the end, the predicted-decrease tolerance used, seeds */
  noise?: { pre: number; post: number; tol: number; seeds: number };
}

/**
 * Evidence quantities of an `lmeb` fit at its final MAP (MacKay 1992). Per channel c: `gamma[c]` = P_c - alpha_c
 * sum_{k in c} [A^-1]_kk (effective number of parameters determined by the data), `shift2[c]` = sum_f (theta_fc -
 * theta0_fc)^2, `params[c]` = P_c. `beta` is the updated noise precision (1/dE00^2 per residual component).
 */
export interface Evidence {
  alpha: number[];
  beta: number;
  gamma: number[];
  shift2: number[];
  params: number[];
  nEff: number;
  rss: number;
}

/**
 * Default search: still the coordinate search. Levenberg-Marquardt (2 rounds of at most 4 iterations, `lmfast` of
 * project/research/fit-search-selection-2026-12.md) won the Q4 selection but made the Prusa holdout worse, so it is
 * not the default; `search: 'lm'` selects it.
 */
const DEFAULT_SEARCH: FitSearch = 'coord';
const LM_ROUNDS = 2;
const LM_ITERS = 4;
/**
 * sigma_p of the `lmmap` prior on ln mu_t: ln 2, a factor 2 being the spread of TD-based extinction estimates
 * (coverage write-up D-a, a stated assumption). To be replaced by an empirical-Bayes estimate (Morris 1983; Efron 2010)
 * when one exists; it is not tuned. The residuals are in dE00, so the data rows have unit weight per dE00 and the prior
 * rows are in units of this sd, as pre-declared in project/research/lmmap-predeclaration-2026-12.md.
 */
const PRIOR_SIGMA = Math.LN2;
/**
 * alpha_c of `lmeb` (precision of the prior on ln mu_t per channel): the empirical-Bayes estimate of run A on the Prusa
 * fitting set. Undefined until run A is committed; `opts.alpha` always overrides it.
 */
export const LMEB_ALPHA: readonly number[] | undefined = undefined;
/** initial alpha_c of the evidence iteration: the lmmap prior (sigma_p = ln 2) */
export const LMEB_ALPHA_INIT = 1 / PRIOR_SIGMA ** 2;
/** starting noise precision of an `lmeb` fit: three Lab components per observation, photo noise PHOTO_NOISE_DE00 in total */
const LMEB_BETA0 = 3 / PHOTO_NOISE_DE00 ** 2;
/** outer iterations of the evidence estimate of alpha_c (declared: five) */
export const LMEB_OUTER = 5;
/** box of the bounded searches: mu_t0 x [1/B, B] (five octaves around the prior; TD-based estimates are within about 10x) */
const MU_BOX = 32;
/** forward-difference step of the LM Jacobian in log mu_t (reflectance is smooth in log mu_t over about this scale) */
const FD_STEP = 0.1;
/** multistart: start scales of mu_t (a factor 2 is the spread of TD-based extinction estimates) */
const START_SCALES = [1, 2, 0.5];
/** CMA-ES: initial sd in log mu_t (a factor 1.65), objective evaluations */
const CMA_SIGMA0 = 0.5;
const CMA_EVALS = 400;

const DEFAULT_STEPS = [
  [0.3, 0.6, 1.6, 3.0],
  [0.75, 0.9, 1.12, 1.35],
  [0.92, 0.97, 1.03, 1.08],
];
/** photons of the pilot run that measures each observation's noise */
const PILOT_PHOTONS = 2000;
/** the albedo is solved in u = -ln(1 - albedo), where the reflectance stays smooth up to albedo 1 */
const U_MAX = 11.5;

/**
 * Root of a monotone increasing function that is smooth because its seed is fixed: bracket from `x0` by doubling
 * steps, then Illinois (regula falsi that halves the retained end's value: superlinear, no derivative). `tol(x)` is the
 * absolute tolerance on f at x; stops at `maxEval` evaluations and returns the best point seen.
 */
export function solveMonotone(
  f: (x: number) => number,
  x0: number,
  lo: number,
  hi: number,
  tol: () => number,
  maxEval: number,
): number {
  let n = 0;
  const ev = (x: number) => {
    n++;
    return f(x);
  };
  const x = Math.min(hi, Math.max(lo, x0));
  const fx = ev(x);
  if (Math.abs(fx) <= tol()) return x;
  let best = x;
  let bf = Math.abs(fx);
  const note = (p: number, fp: number) => {
    if (Math.abs(fp) < bf) {
      best = p;
      bf = Math.abs(fp);
    }
  };
  const dir = fx < 0 ? 1 : -1;
  let step = 0.25;
  let a = x;
  let fa = fx;
  let b = x;
  let fb = fx;
  while (n < maxEval && fa * fb > 0) {
    b = Math.min(hi, Math.max(lo, a + dir * step));
    if (b === a) return best;
    fb = ev(b);
    note(b, fb);
    if (Math.abs(fb) <= tol()) return b;
    if (fa * fb > 0) {
      a = b;
      fa = fb;
      step *= 2;
    }
  }
  if (fa * fb > 0) return best;
  let side = 0;
  while (n < maxEval) {
    const c = (a * fb - b * fa) / (fb - fa);
    const fc = ev(c);
    note(c, fc);
    if (Math.abs(fc) <= tol()) return c;
    if (fc * fb > 0) {
      b = c;
      fb = fc;
      if (side === -1) fa /= 2;
      side = -1;
    } else {
      a = c;
      fa = fc;
      if (side === 1) fb /= 2;
      side = 1;
    }
  }
  return best;
}

function fitCore(
  model0: Model,
  targets: number[],
  obs: Observation[],
  opts: FitOptions,
): FitResult {
  const fixedN = opts.photons;
  const seed = opts.seed ?? 11;
  const iters = opts.invertIters ?? 14;
  const model = cloneModel(model0);
  const nF = model.filaments.length;
  // 1A M3: every forward call goes through predictApi.prepare. The fit edits its optics in place, so it works on the
  // private copy `live` of the snapshot's optics (the snapshot itself stays immutable).
  const snap = snapshotFromModel(model, {
    kind: 'historical',
    inputs: { hex: '', td: null, tdAssumed: false },
  });
  const live = liveOptics(snap);
  const ch = live.channels;
  const prepared = (
    slots: readonly number[],
    ratios: readonly number[],
    angle: number,
    engine: boolean,
  ): Prepared => {
    const req: Omit<PredictRequest, 'seed' | 'budget'> = {
      materials: snap,
      recipe: { comps: slots, ratios, order: 'slot-ascending-bottom' },
      geometry: {
        surface: 'wall',
        angleDeg: engine ? 90 : angle,
        process: {
          version: snap.process.version,
          layerMm: snap.process.layerMm,
          depthMm: snap.process.depthMm,
        },
      },
      boundary: { backing: 'hollow', interfaces: CONVENTIONS.interface },
      observable: { kind: 'linear-rgb-reflectance' },
      // slope observations stay on the v1 kernel until the slope kernel is re-based
      route: engine ? 'engine-kernel' : 'v1-mc',
    };
    const p = prepare(req, live);
    if (isUnsupported(p)) throw new Error(`fit: unsupported (${p.reason})`);
    return p;
  };
  // the observation a filament's albedo is inverted from (prefer 90 deg)
  const solidOf = (f: number): Observation | undefined => {
    const pure = obs.filter((o) => o.slots.length === 1 && o.slots[0] === f);
    return pure.find((o) => o.angle >= 89.9) ?? pure[0];
  };
  const released = new Set<string>(
    opts.releaseOutOfRange
      ? targets
          .filter((f) => !opts.releaseOutOfRange!.references.includes(f))
          .flatMap((f) =>
            (solidOf(f)?.outOfRange ?? []).map((c) => `${f}:${c}`),
          )
      : [],
  );
  // a released solid cell is compared with its floored reading (a combination of photos may have averaged above it)
  const labs = obs.map((o) =>
    linToLab(
      o.slots.length === 1 && o.outOfRange
        ? (o.measuredLin.map((v, c) =>
            released.has(`${o.slots[0]}:${c}`) && o.outOfRange!.includes(c)
              ? SCALE_FLOOR
              : v,
          ) as RGB)
        : o.measuredLin,
    ),
  );
  const pred = obs.map(() => [0, 0, 0]);
  const vari = obs.map(() => [0, 0, 0]);
  const involves = Array.from({ length: nF }, (_, f) =>
    obs.map((o, i) => (o.slots.includes(f) ? i : -1)).filter((i) => i >= 0),
  );

  // the engine view of the optics follows the channel arrays (setEng)
  const eo: (Prepared | undefined)[] = obs.map((o) =>
    o.angle >= 89.9 ? prepared(o.slots, o.ratios, 90, true) : undefined,
  );
  const sloped: (Prepared | undefined)[] = obs.map((o) =>
    o.angle >= 89.9 ? undefined : prepared(o.slots, o.ratios, o.angle, false),
  );
  const pureObs = Array.from({ length: nF }, (_, f) =>
    prepared([f], [1], 90, true),
  );
  const setEng = (slots: readonly number[], c: number) => {
    for (const f of slots) live.setEngine(f, c, ch[c].mut[f], ch[c].alb[f]);
  };
  let steps = 0;
  // anchored runs: ESS share of every observation evaluation of the current round
  let essRound: number[] = [];
  let essMinAll = 1;
  // added to every observation seed; multistart's confirmation scores the finalists on fresh photons
  let seedOff = 0;
  // noise probe: extra offset of the albedo inversion seeds
  let invSeedOff = 0;

  // pure-filament observation or measuredBase as albedo inversion target
  const pureTarget = (f: number): readonly number[] | undefined =>
    solidOf(f)?.measuredLin ?? model.measuredBase?.[f];
  /** the albedo of (f, c) follows from the solid reading at the current mu_t */
  const inverts = (f: number, c: number) =>
    !opts.fixedAlbedo && !released.has(`${f}:${c}`);

  // photons per observation and per pure filament, re-planned each round from the noise measured so far
  const nObs = obs.map(() => fixedN ?? PILOT_PHOTONS);
  const nPure = Array.from({ length: nF }, () => fixedN ?? PILOT_PHOTONS);
  const evalObsP = (i: number, c: number, n: number) => {
    if (eo[i]) {
      setEng(obs[i].slots, c);
      const r = eo[i]!.channel(c as 0 | 1 | 2, n, seed + seedOff + i * 7);
      if (r.ess !== undefined) essRound.push(r.ess);
      pred[i][c] = r.value;
      vari[i][c] = r.variance;
      steps += r.steps;
    } else {
      pred[i][c] = sloped[i]!.channel(
        c as 0 | 1 | 2,
        n,
        seed + seedOff + i * 7,
      ).value;
    }
  };
  const evalObs = (i: number, c: number) => evalObsP(i, c, nObs[i]);
  const de = (i: number) => deltaE00(linToLab(pred[i] as RGB), labs[i]);
  const scope = [...new Set(targets.flatMap((f) => involves[f]))];
  const objective = () => scope.reduce((s, i) => s + de(i), 0);
  const deltas = () => obs.map((_, i) => de(i));

  // albedo of filament f, channel c, whose pure wall reproduces `tgt` at the current mu_t (fixed-seed inversion)
  const invertCh = (
    f: number,
    c: number,
    tgt: number,
    n: number,
    guess: number,
  ): number => {
    let se = 0;
    const g = (x: number) => {
      live.setEngine(f, c, ch[c].mut[f], 1 - Math.exp(-x));
      const r = pureObs[f].channel(
        c as 0 | 1 | 2,
        n,
        seed + 1000 + c + invSeedOff,
      );
      steps += r.steps;
      se = Math.sqrt(r.variance);
      return r.value - tgt;
    };
    // tolerance: a quarter of the Monte Carlo standard error of the pure wall
    const x = solveMonotone(
      g,
      -Math.log(1 - Math.min(0.99999, Math.max(0.001, guess))),
      0,
      U_MAX,
      () => se / 4,
      iters,
    );
    return 1 - Math.exp(-x);
  };

  // photons for the noise target tau, from the variances measured at the current photons
  const replan = (tau: number) => {
    if (fixedN !== undefined) return;
    for (const i of scope)
      if (eo[i]) nObs[i] = photonsFor(mcSdDE00(pred[i], vari[i]), nObs[i], tau);
    for (const f of targets) {
      const v = [0, 0, 0];
      const vv = [0, 0, 0];
      for (let c = 0; c < 3; c++) {
        setEng([f], c);
        const r = pureObs[f].channel(c as 0 | 1 | 2, nPure[f], seed + 1000 + c);
        steps += r.steps;
        v[c] = r.value;
        vv[c] = r.variance;
      }
      nPure[f] = photonsFor(mcSdDE00(v, vv), nPure[f], tau);
    }
  };
  const evalAll = () => {
    for (let i = 0; i < obs.length; i++)
      for (let c = 0; c < 3; c++) evalObs(i, c);
  };

  // the target follows from the observations per fitted filament (leverage, photonBudget.ts)
  const perFilament = targets
    .map((f) => involves[f].length)
    .sort((a, b) => a - b);
  const mcTarget =
    opts.mcTarget ?? fitTarget(perFilament[perFilament.length >> 1] ?? 1);
  const search = opts.search ?? DEFAULT_SEARCH;
  const stepSets = opts.stepSets ?? DEFAULT_STEPS.slice(0, opts.rounds ?? 3);
  // progressive precision: round r aims at mcTarget x 2^(rounds - 1 - r) (coarse steps change the objective far more
  // than the noise); the last round is at the target
  const nRounds =
    search === 'lm' || search === 'lmmap' || search === 'lmeb'
      ? (opts.lmRounds ?? LM_ROUNDS)
      : stepSets.length;
  const tauOf = (r: number) => mcTarget * 2 ** (nRounds - 1 - r);
  const pinned = new Map<string, number>(
    (opts.pin ?? []).map((q) => [`${q.f}:${q.c}`, q.theta]),
  );
  for (const q of opts.pin ?? []) {
    ch[q.c].mut[q.f] = Math.exp(q.theta);
    const tgt = pureTarget(q.f);
    if (inverts(q.f, q.c) && tgt)
      ch[q.c].alb[q.f] = invertCh(
        q.f,
        q.c,
        tgt[q.c],
        nPure[q.f],
        ch[q.c].alb[q.f],
      );
  }
  evalAll();
  replan(tauOf(0));
  evalAll();
  const before = deltas();
  let best = objective();

  const keys = targets
    .flatMap((f) => [0, 1, 2].map((c) => [f, c] as const))
    .filter(([f, c]) => !pinned.has(`${f}:${c}`));
  // released albedos are coordinates too: each follows its filament's extinctions
  const albKeys = keys.filter(([f, c]) => released.has(`${f}:${c}`));
  const coords = targets.flatMap((f) =>
    [keys, albKeys].flatMap((list, alb) =>
      list.filter((k) => k[0] === f).map(([, c]) => ({ f, c, alb: alb === 1 })),
    ),
  );
  const totalSteps = coords.length * stepSets.reduce((n, s) => n + s.length, 0);
  if (
    released.size &&
    ((opts.search && opts.search !== 'coord' && opts.search !== 'lm') ||
      opts.laplace)
  )
    throw new Error('releaseOutOfRange: coord and lm only, no laplace');

  // coordinate search: multiplicative steps per (filament, channel), keep what lowers the summed dE00
  const coordSearch = (onFrac: (fr: number) => void): void => {
    let stepNo = 0;
    for (let r = 0; r < stepSets.length; r++) {
      if (r > 0) {
        replan(tauOf(r));
        evalAll();
        best = objective();
      }
      for (const { f, c, alb } of coords) {
        const aff = involves[f];
        let m0 = ch[c].mut[f];
        let a0 = ch[c].alb[f];
        const tgt = pureTarget(f);
        for (const fct of stepSets[r]) {
          if (alb)
            ch[c].alb[f] =
              1 - Math.exp(-Math.min(U_MAX, -Math.log(1 - a0) * fct));
          else {
            ch[c].mut[f] = m0 * fct;
            ch[c].alb[f] =
              !inverts(f, c) || !tgt
                ? a0
                : invertCh(f, c, tgt[c], nPure[f], a0);
          }
          const old = aff.map((i) => [pred[i][c], vari[i][c]]);
          aff.forEach((i) => evalObs(i, c));
          const v = objective();
          if (v < best) {
            best = v;
            m0 = ch[c].mut[f];
            a0 = ch[c].alb[f];
          } else {
            aff.forEach((i, k) => {
              [pred[i][c], vari[i][c]] = old[k];
            });
            ch[c].mut[f] = m0;
            ch[c].alb[f] = a0;
          }
        }
        stepNo += stepSets[r].length;
        onFrac(Math.min(1, stepNo / totalSteps));
        opts.onProgress?.(Math.min(1, stepNo / totalSteps), best);
      }
    }
  };

  // parametrised searches (lm, cmaes) work on x = log mu_t of every (filament, channel) key, then (lm) u of every
  // released albedo; `curX` is the point whose predictions are in pred/vari, `moveTo` brings the state to x
  // re-evaluating only what changed
  const params = [...keys, ...albKeys];
  const curX = [
    ...keys.map(([f, c]) => Math.log(ch[c].mut[f])),
    ...albKeys.map(([f, c]) => Math.min(U_MAX, -Math.log(1 - ch[c].alb[f]))),
  ];
  const setKey = (k: number, x: number) => {
    const [f, c] = params[k];
    if (k >= keys.length) {
      ch[c].alb[f] = 1 - Math.exp(-x);
      return;
    }
    ch[c].mut[f] = Math.exp(x);
    const tgt = pureTarget(f);
    if (inverts(f, c) && tgt)
      ch[c].alb[f] = invertCh(f, c, tgt[c], nPure[f], ch[c].alb[f]);
  };
  const moveTo = (x: number[]) => {
    const touched = new Set<number>();
    x.forEach((v, k) => {
      if (v === curX[k]) return;
      setKey(k, v);
      curX[k] = v;
      const [f, c] = params[k];
      for (const i of involves[f]) touched.add(i * 3 + c);
    });
    for (const t of touched) evalObs(Math.floor(t / 3), t % 3);
  };
  // residual vector: Lab difference of every observation scaled by dE00/dE76, so that ||r||^2 = sum of dE00^2
  const residualNow = (): number[] => {
    const r: number[] = [];
    for (const i of scope) {
      const lab = linToLab(pred[i] as RGB);
      const d = [lab[0] - labs[i][0], lab[1] - labs[i][1], lab[2] - labs[i][2]];
      const n76 = Math.hypot(d[0], d[1], d[2]);
      const w = n76 > 1e-9 ? de(i) / n76 : 1;
      r.push(w * d[0], w * d[1], w * d[2]);
    }
    return r;
  };
  const x0 = curX.slice();
  let evidenceInfo: Evidence | undefined;
  let laplaceInfo: LaplaceInfo | undefined;
  const lmRounds: LaplaceInfo['rounds'] = [];
  const boxC = (k: number) =>
    opts.boxCentre ? opts.boxCentre[keys[k][0]] : x0[k];
  const lo = x0.map((_, k) =>
    k < keys.length ? boxC(k) - Math.log(MU_BOX) : 0,
  );
  const hi = x0.map((_, k) =>
    k < keys.length ? boxC(k) + Math.log(MU_BOX) : U_MAX,
  );

  if (search === 'lm' || search === 'lmmap' || search === 'lmeb') {
    // MAP: prior rows w_k (x_k - x0_k) on every log mu_t (x0 = the starting estimate), appended to the data residuals.
    // lmmap: w = 1 / sigma_p. lmeb: w_k = sqrt(alpha_c / beta), the objective beta |r|^2 + sum alpha_c (theta - theta0)^2.
    const eb = search === 'lmeb';
    const alpha = opts.alpha ?? LMEB_ALPHA;
    if (eb && (!alpha || alpha.length !== 3))
      throw new Error('lmeb: no alpha (run A of the lmeb pre-declaration)');
    let beta = LMEB_BETA0;
    const weights = (): number[] =>
      keys.map(([, c]) =>
        eb
          ? Math.sqrt(alpha![c] / beta)
          : search === 'lmmap'
            ? 1 / (opts.priorSigma ?? PRIOR_SIGMA)
            : 0,
      );
    let wv = weights();
    const priorRows = (x: number[]) =>
      wv.some((w) => w > 0) ? x.map((v, k) => (v - x0[k]) * wv[k]) : [];
    // data Jacobian (forward differences under common random numbers); leaves the state at x
    const dataJac = (x: number[], r0: number[]): number[][] => {
      const cols = x.map((_, k) => {
        const [f, c] = params[k];
        const step = x[k] + FD_STEP <= hi[k] ? FD_STEP : -FD_STEP;
        const m0 = ch[c].mut[f];
        const a0 = ch[c].alb[f];
        const old = involves[f].map((i) => [pred[i][c], vari[i][c]]);
        setKey(k, x[k] + step);
        involves[f].forEach((i) => evalObs(i, c));
        const rp = residualNow();
        involves[f].forEach((i, j) => {
          [pred[i][c], vari[i][c]] = old[j];
        });
        ch[c].mut[f] = m0;
        ch[c].alb[f] = a0;
        return rp.map((v, q) => (v - r0[q]) / step);
      });
      return r0.map((_, q) => cols.map((cl) => cl[q]));
    };
    // evidence update at the current MAP (MacKay 1992): A = beta J'J + diag(alpha), gamma = P - sum alpha_k [A^-1]_kk,
    // beta <- (N_eff - gamma) / |r|^2; N_eff = 3 x the non-pure observations in scope (pure ones have zero residual)
    const evidenceNow = (): Evidence => {
      const x = curX.slice();
      const r0 = residualNow();
      const J = dataJac(x, r0);
      const { gamma, params } = evidenceGamma(
        J,
        keys.map(([, c]) => c),
        alpha!,
        beta,
      );
      const shift2 = [0, 0, 0];
      x.forEach((v, k) => (shift2[keys[k][1]] += (v - x0[k]) ** 2));
      const nEff = 3 * scope.filter((i) => obs[i].slots.length > 1).length;
      const rss = r0.reduce((q, v) => q + v * v, 0);
      const g = gamma[0] + gamma[1] + gamma[2];
      const bNew = (nEff - g) / rss;
      if (bNew > 0 && Number.isFinite(bNew)) beta = bNew;
      return {
        alpha: [alpha![0], alpha![1], alpha![2]],
        beta,
        gamma,
        shift2,
        params,
        nEff,
        rss,
      };
    };
    // Gauss-Newton information at the accepted point: A = J'J, no prior, residual scale rss / nu
    const laplaceNow = (): LaplaceInfo => {
      const x = curX.slice();
      const r0 = residualNow();
      const J = dataJac(x, r0);
      const P = x.length;
      const A = Array.from({ length: P }, (_, a) =>
        Array.from({ length: P }, (_, b) => {
          let t = 0;
          for (const row of J) t += row[a] * row[b];
          return t;
        }),
      );
      const invDiag = x.map((_, k) => {
        const e = new Array<number>(P).fill(0);
        e[k] = 1;
        const col = solveSpd(A, e);
        return col ? col[k] : NaN;
      });
      const rows = scope.map((obs, j) => ({
        obs,
        sq: r0[3 * j] ** 2 + r0[3 * j + 1] ** 2 + r0[3 * j + 2] ** 2,
      }));
      const nEff = 3 * scope.filter((i) => obs[i].slots.length > 1).length;
      return {
        keys: keys.map(([f, c]) => [f, c] as [number, number]),
        theta: x,
        invDiag,
        atBound: x.map((v, k) => v <= lo[k] + 1e-9 || v >= hi[k] - 1e-9),
        rss: r0.reduce((q, v) => q + v * v, 0),
        rows,
        nu: nEff - P,
        nEff,
        p: P,
        rounds: lmRounds,
      };
    };
    // objective noise: sd of 1/2 |r|^2 at the current point over `K` other photon seeds (observations and albedo
    // inversions); the state is restored afterwards
    const probeNoise = (K: number): number => {
      const keep = ch.map((c) => Array.from(c.alb));
      const costs: number[] = [];
      for (let k = 1; k <= K; k++) {
        seedOff = 104729 * k;
        invSeedOff = 104729 * k;
        for (const [f, c] of keys) {
          const tgt = pureTarget(f);
          if (inverts(f, c) && tgt)
            ch[c].alb[f] = invertCh(f, c, tgt[c], nPure[f], ch[c].alb[f]);
        }
        evalAll();
        costs.push(0.5 * residualNow().reduce((q, v) => q + v * v, 0));
      }
      seedOff = 0;
      invSeedOff = 0;
      ch.forEach((c, ci) => keep[ci].forEach((a, f) => (c.alb[f] = a)));
      evalAll();
      const m = costs.reduce((a, b) => a + b, 0) / K;
      return Math.sqrt(costs.reduce((a, b) => a + (b - m) ** 2, 0) / (K - 1));
    };
    let noisePre = NaN;
    let predTol: number | undefined;
    const iters = opts.lmIters ?? LM_ITERS;
    const total = nRounds * iters;
    let done = 0;
    for (let r = 0; r < nRounds; r++) {
      if (opts.anchored) {
        // anchor = the accepted point at the start of the round; the engine copy follows the live optics (a Jacobian
        // column leaves its stepped value there until the next evaluation, so write the accepted one first)
        for (const [f, c] of keys)
          live.setEngine(f, c, ch[c].mut[f], ch[c].alb[f]);
        live.anchor = {
          ...live.engine,
          filaments: live.engine.filaments.map((f) => ({
            ...f,
            mut: [...f.mut] as typeof f.mut,
            alb: [...f.alb] as typeof f.alb,
          })),
        };
      }
      essRound = [];
      if (r > 0 || opts.anchored) {
        replan(tauOf(r));
        evalAll();
      }
      wv = weights();
      const last = r === nRounds - 1;
      const itersR = last ? (opts.lmLastIters ?? iters) : iters;
      if (last && opts.lmTolSeeds && search === 'lm') {
        noisePre = probeNoise(opts.lmTolSeeds);
        predTol = noisePre;
      }
      const res = levenbergMarquardt(curX.slice(), {
        lo,
        hi,
        maxIter: itersR,
        ...(last && predTol !== undefined ? { predTol } : {}),
        residual: (x) => {
          moveTo(x);
          return residualNow().concat(priorRows(x));
        },
        jacobian: (x, rAug) => {
          moveTo(x);
          const nPrior = wv.some((w) => w > 0) ? x.length : 0;
          const r0 = nPrior ? rAug.slice(0, rAug.length - nPrior) : rAug;
          const J = dataJac(x, r0);
          if (nPrior)
            for (let k = 0; k < x.length; k++)
              J.push(x.map((_, j) => (j === k ? wv[k] : 0)));
          return J;
        },
        onIter: () => {
          done++;
          opts.onProgress?.(Math.min(1, done / total), objective());
        },
      });
      // LM may leave the state at a rejected trial: bring it back to the accepted point
      moveTo(res.x);
      lmRounds.push({
        iterations: res.iterations,
        maxIter: itersR,
        stop: res.stop,
      });
      if (eb) evidenceInfo = evidenceNow();
      else if (opts.laplace && search === 'lm' && last) {
        laplaceInfo = laplaceNow();
        if (predTol !== undefined)
          laplaceInfo.noise = {
            pre: noisePre,
            post: probeNoise(opts.lmTolSeeds!),
            tol: predTol,
            seeds: opts.lmTolSeeds!,
          };
      }
      for (const e of essRound) essMinAll = Math.min(essMinAll, e);
    }
  } else if (search === 'cmaes') {
    replan(tauOf(Math.min(1, nRounds - 1)));
    evalAll();
    const res = cmaes(
      (x) => {
        moveTo(x);
        return objective();
      },
      curX.slice(),
      {
        lo,
        hi,
        sigma0: CMA_SIGMA0,
        maxEvals: CMA_EVALS,
        seed,
        onGeneration: (e, b) =>
          opts.onProgress?.(Math.min(1, e / CMA_EVALS), b),
      },
    );
    moveTo(res.x);
  } else if (search === 'multistart') {
    const base = ch.map((c) => c.mut.slice());
    const finals: { mut: number[][]; alb: number[][] }[] = [];
    START_SCALES.forEach((sc, si) => {
      if (si > 0) {
        for (const [f, c] of keys) {
          ch[c].mut[f] = base[c][f] * sc;
          const tgt = pureTarget(f);
          if (!opts.fixedAlbedo && tgt)
            ch[c].alb[f] = invertCh(f, c, tgt[c], nPure[f], ch[c].alb[f]);
        }
        replan(tauOf(0));
        evalAll();
        best = objective();
      }
      coordSearch((fr) =>
        opts.onProgress?.((si + fr) / START_SCALES.length, best),
      );
      finals.push({
        mut: ch.map((c) => Array.from(c.mut)),
        alb: ch.map((c) => Array.from(c.alb)),
      });
    });
    // confirmation: score the finalists on fresh photons (4x, new seed) and keep the lowest objective
    seedOff = 7919;
    const keep = nObs.slice();
    for (const i of scope) nObs[i] *= 4;
    let pick = 0;
    let pickV = Infinity;
    finals.forEach((fin, k) => {
      for (let c = 0; c < 3; c++)
        for (let f = 0; f < nF; f++) {
          ch[c].mut[f] = fin.mut[c][f];
          ch[c].alb[f] = fin.alb[c][f];
        }
      for (const i of scope) for (let c = 0; c < 3; c++) evalObs(i, c);
      const v = objective();
      if (v < pickV) {
        pickV = v;
        pick = k;
      }
    });
    seedOff = 0;
    for (const i of scope) nObs[i] = keep[i];
    for (let c = 0; c < 3; c++)
      for (let f = 0; f < nF; f++) {
        ch[c].mut[f] = finals[pick].mut[c][f];
        ch[c].alb[f] = finals[pick].alb[c][f];
      }
    evalAll();
  } else {
    coordSearch(() => undefined);
  }
  // final polish: re-invert the albedo at higher photons (less inversion noise), then re-score. Fixed photons: the
  // given finalPhotons (default 3x). Planned photons: the pure patch anchors every recipe of its filament, so it gets
  // 4x the photons (half the noise) of an observation at the target.
  const fp =
    opts.finalPhotons ?? (fixedN === undefined ? undefined : fixedN * 3);
  if (!opts.fixedAlbedo && (fp === undefined || fp > (fixedN ?? 0))) {
    if (fp === undefined) replan(mcTarget);
    for (const [f, c] of keys) {
      const tgt = pureTarget(f);
      if (inverts(f, c) && tgt)
        ch[c].alb[f] = invertCh(f, c, tgt[c], fp ?? nPure[f] * 4, ch[c].alb[f]);
    }
    for (let i = 0; i < obs.length; i++)
      for (let c = 0; c < 3; c++)
        if (scope.includes(i)) evalObsP(i, c, fp ?? nObs[i]);
  }
  for (let f = 0; f < nF; f++)
    for (let c = 0; c < 3; c++) {
      model.filaments[f].mut[c] = ch[c].mut[f];
      model.filaments[f].alb[c] = ch[c].alb[f];
    }
  return {
    optics: targets.length === 1 ? model.filaments[targets[0]] : undefined,
    model,
    before,
    after: deltas(),
    steps,
    ...(fixedN === undefined ? { mcTarget } : {}),
    ...(evidenceInfo ? { evidence: evidenceInfo } : {}),
    ...(laplaceInfo ? { laplace: laplaceInfo } : {}),
    ...(opts.anchored && essRound.length
      ? {
          ess: {
            min: essRound.reduce((a, b) => Math.min(a, b), 1),
            median: [...essRound].sort((a, b) => a - b)[essRound.length >> 1],
            minAll: essMinAll,
          },
        }
      : {}),
  };
}

/** Fit one filament's per-channel mut (log-space coordinate search); albedo re-inverted each step. */
export function fitFilament(
  model: Model,
  slotIndex: number,
  observations: Observation[],
  opts: FitOptions = {},
): FitResult {
  return fitCore(model, [slotIndex], observations, opts);
}

/** Jointly refit every filament that appears in the observations (slow). */
export function fitAll(
  model: Model,
  observations: Observation[],
  opts: FitOptions = {},
): FitResult {
  const used = new Set(observations.flatMap((o) => o.slots));
  if (opts.freePairs) {
    const pairs = new Set(opts.freePairs.map(([f, c]) => `${f}:${c}`));
    const targets = [
      ...new Set(opts.freePairs.map(([f]) => f).filter((f) => used.has(f))),
    ].sort((a, b) => a - b);
    const pin = targets.flatMap((f) =>
      [0, 1, 2]
        .filter((c) => !pairs.has(`${f}:${c}`))
        .map((c) => ({ f, c, theta: Math.log(model.filaments[f].mut[c]) })),
    );
    return fitCore(model, targets, observations, {
      ...opts,
      pin: [...(opts.pin ?? []), ...pin],
    });
  }
  const free = opts.free ? new Set(opts.free) : null;
  return fitCore(
    model,
    [...used].filter((f) => !free || free.has(f)).sort((a, b) => a - b),
    observations,
    opts,
  );
}

/** Result of the empirical-Bayes estimate of alpha_c (`estimateEvidenceAlpha`). */
export interface EvidenceRun {
  /** alpha_c after the last update, and beta of the last fit */
  alpha: number[];
  beta: number;
  /** per outer iteration: the alpha_c used by the fit, its beta, gamma_c and the squared shift per channel */
  trajectory: {
    alpha: number[];
    beta: number;
    gamma: number[];
    shift2: number[];
  }[];
  /** max over channels of |alpha_5 - alpha_4| / alpha_4 */
  lastRelChange: number;
}

/**
 * Empirical-Bayes estimate of the per-channel prior precision alpha_c (MacKay 1992; project/research/
 * lmeb-predeclaration-2026-12.md, run A): `LMEB_OUTER` outer iterations of {`lmeb` MAP fit with the current alpha_c;
 * alpha_c <- gamma_c / sum_f (theta_fc - theta0_fc)^2}, starting from `LMEB_ALPHA_INIT`. Fits every filament of the
 * observations jointly, from the model's own optics as theta0; no convergence test, no extra iteration.
 */
export function estimateEvidenceAlpha(
  model: Model,
  observations: Observation[],
  opts: FitOptions = {},
): EvidenceRun {
  let alpha = [LMEB_ALPHA_INIT, LMEB_ALPHA_INIT, LMEB_ALPHA_INIT];
  let beta = LMEB_BETA0;
  const trajectory: EvidenceRun['trajectory'] = [];
  let prev = alpha;
  for (let j = 0; j < LMEB_OUTER; j++) {
    const r = fitAll(model, observations, { ...opts, search: 'lmeb', alpha });
    const e = r.evidence!;
    trajectory.push({
      alpha,
      beta: e.beta,
      gamma: e.gamma,
      shift2: e.shift2,
    });
    prev = alpha;
    alpha = e.gamma.map((g, c) => g / e.shift2[c]);
    beta = e.beta;
  }
  return {
    alpha,
    beta,
    trajectory,
    lastRelChange: Math.max(
      ...alpha.map((a, c) => Math.abs(a - prev[c]) / prev[c]),
    ),
  };
}
