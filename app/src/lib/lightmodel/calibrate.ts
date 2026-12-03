import { deltaE00, linToLab, type RGB } from '../color';
import {
  channelArrays,
  cloneModel,
  effectiveRatios,
  invertChannel,
  predictChannel,
  stack,
  type FilamentOptics,
  type Model,
} from './model';

/** slots are 0-based filament indices (0=C .. 4=W); measuredLin is white-normalised linear RGB. */
export interface Observation {
  slots: number[];
  ratios: number[];
  angle: number;
  measuredLin: RGB;
}

export interface FitOptions {
  photons?: number;
  /** coordinate-search rounds; each uses progressively finer multiplicative steps */
  rounds?: number;
  stepSets?: number[][];
  seed?: number;
  /** photons for the final albedo re-inversion and re-scoring (default 3x photons) */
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
}

const DEFAULT_STEPS = [
  [0.3, 0.6, 1.6, 3.0],
  [0.75, 0.9, 1.12, 1.35],
  [0.92, 0.97, 1.03, 1.08],
];

function fitCore(
  model0: Model,
  targets: number[],
  obs: Observation[],
  opts: FitOptions,
): FitResult {
  const photons = opts.photons ?? 4000;
  const seed = opts.seed ?? 11;
  const iters = opts.invertIters ?? 18;
  const model = cloneModel(model0);
  const nF = model.filaments.length;
  const ch = [0, 1, 2].map((c) => channelArrays(model, c));
  const stacks = obs.map((o) =>
    stack(
      o.slots,
      effectiveRatios(o.slots, o.ratios, model.dark ?? [3], model.white ?? [4]),
      model.layer,
    ),
  );
  const labs = obs.map((o) => linToLab(o.measuredLin));
  const pred = obs.map(() => [0, 0, 0]);
  const involves = Array.from({ length: nF }, (_, f) =>
    obs.map((o, i) => (o.slots.includes(f) ? i : -1)).filter((i) => i >= 0),
  );

  // pure-filament observation (prefer 90 deg) or measuredBase as albedo inversion target
  const pureTarget = (f: number): readonly number[] | undefined => {
    const pure = obs.filter((o) => o.slots.length === 1 && o.slots[0] === f);
    const p = pure.find((o) => o.angle >= 89.9) ?? pure[0];
    return p?.measuredLin ?? model.measuredBase?.[f];
  };

  const evalObsP = (i: number, c: number, n: number) => {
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
  };
  const evalObs = (i: number, c: number) => evalObsP(i, c, photons);
  const de = (i: number) => deltaE00(linToLab(pred[i] as RGB), labs[i]);
  const scope = [...new Set(targets.flatMap((f) => involves[f]))];
  const objective = () => scope.reduce((s, i) => s + de(i), 0);
  const deltas = () => obs.map((_, i) => de(i));

  for (let i = 0; i < obs.length; i++)
    for (let c = 0; c < 3; c++) evalObs(i, c);
  const before = deltas();
  let best = objective();

  const keys = targets.flatMap((f) => [0, 1, 2].map((c) => [f, c] as const));
  const stepSets = opts.stepSets ?? DEFAULT_STEPS.slice(0, opts.rounds ?? 3);
  const totalSteps = keys.length * stepSets.reduce((n, s) => n + s.length, 0);
  let stepNo = 0;
  for (const steps of stepSets) {
    for (const [f, c] of keys) {
      const aff = involves[f];
      let m0 = ch[c].mut[f];
      let a0 = ch[c].alb[f];
      const tgt = pureTarget(f);
      for (const fct of steps) {
        ch[c].mut[f] = m0 * fct;
        ch[c].alb[f] =
          opts.fixedAlbedo || !tgt
            ? a0
            : invertCh(
                model,
                f,
                c,
                tgt[c],
                ch[c].mut[f],
                photons,
                seed + 1000 + c,
                iters,
                a0,
              );
        const old = aff.map((i) => pred[i][c]);
        aff.forEach((i) => evalObs(i, c));
        const v = objective();
        if (v < best) {
          best = v;
          m0 = ch[c].mut[f];
          a0 = ch[c].alb[f];
        } else {
          aff.forEach((i, k) => (pred[i][c] = old[k]));
          ch[c].mut[f] = m0;
          ch[c].alb[f] = a0;
        }
      }
      stepNo += steps.length;
      opts.onProgress?.(Math.min(1, stepNo / totalSteps), best);
    }
  }
  // final polish: re-invert albedo at higher photon count (less inversion noise), then re-score
  const fp = opts.finalPhotons ?? photons * 3;
  if (!opts.fixedAlbedo && fp > photons) {
    for (const [f, c] of keys) {
      const tgt = pureTarget(f);
      if (tgt)
        ch[c].alb[f] = invertCh(
          model,
          f,
          c,
          tgt[c],
          ch[c].mut[f],
          fp,
          seed + 2000 + c,
          iters,
          ch[c].alb[f],
        );
    }
    for (let i = 0; i < obs.length; i++)
      for (let c = 0; c < 3; c++) if (scope.includes(i)) evalObsP(i, c, fp);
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
  };
}

function invertCh(
  model: Model,
  f: number,
  c: number,
  target: number,
  mut: number,
  photons: number,
  seed: number,
  iters: number,
  guess?: number,
) {
  // invertChannel reads mut from the model; temporarily set it
  const old = model.filaments[f].mut[c];
  model.filaments[f].mut[c] = mut;
  const a = invertChannel(model, f, c, target, photons, seed, iters, guess);
  model.filaments[f].mut[c] = old;
  return a;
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
