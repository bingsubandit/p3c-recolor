import { deltaE00, linToLab, type RGB } from '../color';
import {
  channelArrays,
  cloneModel,
  predictChannel,
  stack,
  type FilamentOptics,
  type Model,
} from './model';
import {
  engineChannel,
  engineModel,
  engineObs,
  type EngineObs,
} from './engine';
import { fitTarget, mcSdDE00, photonsFor } from './photonBudget';

/** slots are 0-based filament indices (0=C .. 4=W); measuredLin is white-normalised linear RGB. */
export interface Observation {
  slots: number[];
  ratios: number[];
  angle: number;
  measuredLin: RGB;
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
  /** keep albedo fixed instead of re-inverting from the pure observation */
  fixedAlbedo?: boolean;
  onProgress?: (fraction: number, objective: number) => void;
}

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
}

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
  const ch = [0, 1, 2].map((c) => channelArrays(model, c));
  const stacks = obs.map((o) => stack(o.slots, o.ratios, model.layer));
  const labs = obs.map((o) => linToLab(o.measuredLin));
  const pred = obs.map(() => [0, 0, 0]);
  const vari = obs.map(() => [0, 0, 0]);
  const involves = Array.from({ length: nF }, (_, f) =>
    obs.map((o, i) => (o.slots.includes(f) ? i : -1)).filter((i) => i >= 0),
  );

  // the engine view of the model; its optics follow the channel arrays (setEng)
  const m2 = engineModel(model);
  const eo: (EngineObs | undefined)[] = obs.map((o) =>
    o.angle >= 89.9 ? engineObs(m2, o.slots, o.ratios) : undefined,
  );
  const pureObs = Array.from({ length: nF }, (_, f) => engineObs(m2, [f], [1]));
  const setEng = (slots: readonly number[], c: number) => {
    for (const f of slots) {
      m2.filaments[f].mut[c] = ch[c].mut[f];
      m2.filaments[f].alb[c] = ch[c].alb[f];
    }
  };
  let steps = 0;

  // pure-filament observation (prefer 90 deg) or measuredBase as albedo inversion target
  const pureTarget = (f: number): readonly number[] | undefined => {
    const pure = obs.filter((o) => o.slots.length === 1 && o.slots[0] === f);
    const p = pure.find((o) => o.angle >= 89.9) ?? pure[0];
    return p?.measuredLin ?? model.measuredBase?.[f];
  };

  // photons per observation and per pure filament, re-planned each round from the noise measured so far
  const nObs = obs.map(() => fixedN ?? PILOT_PHOTONS);
  const nPure = Array.from({ length: nF }, () => fixedN ?? PILOT_PHOTONS);
  const evalObsP = (i: number, c: number, n: number) => {
    if (eo[i]) {
      setEng(obs[i].slots, c);
      const r = engineChannel(m2, eo[i]!, c, n, seed + i * 7);
      pred[i][c] = r.value;
      vari[i][c] = r.variance;
      steps += r.steps;
    } else {
      // slope observations stay on the v1 kernel until the slope kernel is re-based
      pred[i][c] = predictChannel(
        model,
        stacks[i].fil,
        stacks[i].zend,
        c,
        ch[c].mut,
        ch[c].alb,
        obs[i].angle,
        n,
        seed + i * 7 + c,
      );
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
      m2.filaments[f].alb[c] = 1 - Math.exp(-x);
      m2.filaments[f].mut[c] = ch[c].mut[f];
      const r = engineChannel(m2, pureObs[f], c, n, seed + 1000 + c);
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
        const r = engineChannel(m2, pureObs[f], c, nPure[f], seed + 1000 + c);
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
  const stepSets = opts.stepSets ?? DEFAULT_STEPS.slice(0, opts.rounds ?? 3);
  // progressive precision: round r aims at mcTarget x 2^(rounds - 1 - r) (coarse steps change the objective far more
  // than the noise); the last round is at the target
  const tauOf = (r: number) => mcTarget * 2 ** (stepSets.length - 1 - r);
  evalAll();
  replan(tauOf(0));
  evalAll();
  const before = deltas();
  let best = objective();

  const keys = targets.flatMap((f) => [0, 1, 2].map((c) => [f, c] as const));
  const totalSteps = keys.length * stepSets.reduce((n, s) => n + s.length, 0);
  let stepNo = 0;
  for (let r = 0; r < stepSets.length; r++) {
    if (r > 0) {
      replan(tauOf(r));
      evalAll();
      best = objective();
    }
    for (const [f, c] of keys) {
      const aff = involves[f];
      let m0 = ch[c].mut[f];
      let a0 = ch[c].alb[f];
      const tgt = pureTarget(f);
      for (const fct of stepSets[r]) {
        ch[c].mut[f] = m0 * fct;
        ch[c].alb[f] =
          opts.fixedAlbedo || !tgt ? a0 : invertCh(f, c, tgt[c], nPure[f], a0);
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
      opts.onProgress?.(Math.min(1, stepNo / totalSteps), best);
    }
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
      if (tgt)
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
  const free = opts.free ? new Set(opts.free) : null;
  return fitCore(
    model,
    [...used].filter((f) => !free || free.has(f)).sort((a, b) => a - b),
    observations,
    opts,
  );
}
