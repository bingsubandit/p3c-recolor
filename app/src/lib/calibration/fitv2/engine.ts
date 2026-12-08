// The fit engine (WS7): evaluation scheduling, common-random-number seeds, the residual vector and its Jacobian,
// the damped Gauss-Newton loop and the result. Written as a generator that yields EvalRequests (batches of
// predictions) to a driver: fitV2Sync evaluates them in-thread, runFitV2 on a worker pool.
import type { RGB } from '../../color';
import { deltaE00, linToLab } from '../../color';
import { WHITE_LEVEL } from '../../filaments';
import type {
  Backing,
  GeneralGrad,
  ModelV2,
  ObsGeometry,
} from '../../lightmodel/v2/types';
import type { JointWindow, ObservationV2 } from '../v3/types';
import type { EvalItem, EvalItemResult, EvalRequest } from './evalcore';
import {
  costVariance,
  crossNormal,
  clusterMeat,
  crossNormalTerms,
  invertSPD,
  lmGen,
  type LmEval,
  type LmResult,
} from './lm';
import { JointEngine, jointLayout, type JointEvaluated } from './joint';
import { NPRIM, obsResidual, P } from './obsfn';
import {
  buildLayout,
  dNatural,
  hasLambert,
  lowerBounds,
  modelAt,
  natural,
  nuisanceAt,
  orientOf,
  photoKey,
  priorTerm,
  startVector,
  upperBounds,
  type Layout,
} from './params';
import type { FitProgress, FitV2Options, FitV2Result } from './types';

/** H + H M H for symmetric n x n H and M. */
function sandwichAdd(H: Float64Array, M: Float64Array, n: number, addH = true) {
  const HM = new Float64Array(n * n);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < n; k++) {
      const h = H[i * n + k];
      if (h === 0) continue;
      for (let j = 0; j < n; j++) HM[i * n + j] += h * M[k * n + j];
    }
  const out = addH ? Float64Array.from(H) : new Float64Array(n * n);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < n; k++) {
      const v = HM[i * n + k];
      if (v === 0) continue;
      for (let j = 0; j < n; j++) out[i * n + j] += v * H[k * n + j];
    }
  return out;
}

/** Default estimator photons per channel and prediction. */
export const DEFAULT_PHOTONS = 4000;
export const DEFAULT_MAX_ITER = 12;
/** The final re-score uses this many times the photons, with independent seeds. */
export const RESCORE_FACTOR = 3;
/** Anchor of the absolute level: bare W face at 90 degrees reads about WHITE_LEVEL. */
export const ANCHOR_SD = 0.03;

type Gen<T> = Generator<EvalRequest, T, EvalItemResult[]>;

function fnv(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++)
    h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
}

const predKey = (o: Pick<ObservationV2, 'recipe' | 'geometry'>) =>
  JSON.stringify([o.recipe, o.geometry]);

/** A copy of a backing chain (or z-core) with every lambert paper set to r. */
export function withPaper<T extends Backing | ObsGeometry['backing']>(
  b: T,
  r: number,
): T {
  const walk = (x: unknown): unknown => {
    if (!x || typeof x !== 'object') return x;
    if (Array.isArray(x)) return x.map(walk);
    const o = x as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(o)) out[k] = walk(o[k]);
    if (o.kind === 'lambert') out.r = r;
    return out;
  };
  return walk(b) as T;
}

function geometryWithPaper(g: ObsGeometry, r: number): ObsGeometry {
  const out: ObsGeometry = { ...g, backing: withPaper(g.backing, r) };
  if (g.window && 'xEdge' in g.window)
    out.window = {
      ...g.window,
      left: withPaper(g.window.left, r),
      right: withPaper(g.window.right, r),
    };
  return out;
}

const geomHasLambert = (g: ObsGeometry): boolean =>
  hasLambert(g.backing) ||
  (!!g.window &&
    'xEdge' in g.window &&
    (hasLambert(g.window.left) || hasLambert(g.window.right)));

interface Pred {
  key: string;
  recipe: ObservationV2['recipe'];
  geometry: ObsGeometry;
  lambert: boolean;
}

interface Row {
  /** prediction indices of sample, K and W reference (or -1) */
  s: number;
  k: number;
  w: number;
}

export interface Evaluated extends LmEval {
  /** Prediction values by unique prediction. */
  values: RGB[];
  /** Per residual row: its Monte Carlo variance from the predictions' variances (grad passes only). */
  rowVar?: Float64Array;
  /** Per observation. */
  dE00: number[];
  dE76: number[];
  steps: number;
}

const median = (v: number[]) => {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  return s[s.length >> 1];
};

export class Engine {
  readonly layout: Layout;
  readonly preds: Pred[] = [];
  readonly rows: Row[] = [];
  readonly anchor: number;
  readonly m: number;
  readonly n: number;
  readonly model0: ModelV2;
  readonly obs: ObservationV2[];
  steps = 0;
  passes = 0;
  /** Residual rows of the priors (exact: no Monte Carlo noise). */
  readonly priorRows: [number, number];

  constructor(model0: ModelV2, obs: ObservationV2[], layout: Layout) {
    this.model0 = model0;
    this.obs = obs;
    this.layout = layout;
    const idx = new Map<string, number>();
    const add = (recipe: Pred['recipe'], geometry: ObsGeometry) => {
      const key = predKey({ recipe, geometry });
      let i = idx.get(key);
      if (i === undefined) {
        i = this.preds.length;
        idx.set(key, i);
        this.preds.push({
          key,
          recipe,
          geometry,
          lambert: geomHasLambert(geometry),
        });
      }
      return i;
    };
    let anchor = -1;
    for (const o of obs) {
      const row: Row = {
        s: add(o.recipe, o.geometry),
        k: o.ref ? add(o.ref.k.recipe, o.ref.k.geometry) : -1,
        w: o.ref ? add(o.ref.w.recipe, o.ref.w.geometry) : -1,
      };
      this.rows.push(row);
      if (
        row.w >= 0 &&
        (anchor < 0 ||
          (o.photo === 'F' &&
            orientOf(o.ref!.w.geometry) === 'wall' &&
            orientOf(this.preds[anchor].geometry) !== 'wall'))
      )
        anchor = row.w;
    }
    this.anchor = anchor;
    this.n = layout.defs.length;
    this.m = 3 * obs.length + this.n + (anchor >= 0 ? 1 : 0);
    this.priorRows = [3 * obs.length, 3 * obs.length + this.n];
  }

  /**
   * Predictions at x for `photons` and a seed offset; the Jacobian only with `grad`. With `grad`, `rowVar` is the
   * Monte Carlo variance of each residual row (linearised, from the kernel's own variance estimates; predictions
   * are independent).
   */
  *evaluate(
    x: Float64Array,
    photons: number,
    seedOffset: number,
    grad: boolean,
  ): Gen<Evaluated> {
    const { layout, n } = this;
    const model = modelAt(this.model0, layout, x);
    const nu = nuisanceAt(layout, x);
    const items: EvalItem[] = this.preds.map((p) => ({
      recipe: p.recipe,
      geometry: p.lambert
        ? geometryWithPaper(p.geometry, nu.paper)
        : p.geometry,
      seed: ((fnv(p.key) + seedOffset) >>> 0) % 0x3fffffff,
    }));
    const gg = layout.general;
    const general: GeneralGrad | undefined =
      grad && (gg.deposit || gg.rLayer || gg.rLoop)
        ? {
            ...(gg.deposit ? { deposit: gg.deposit } : {}),
            ...(gg.deposit === 'perFilament'
              ? {
                  depositFilaments: layout.defs
                    .filter((d) => d.key.startsWith('deposit:'))
                    .map((d) => d.filament!),
                }
              : {}),
            ...(gg.rLayer ? { rLayer: true } : {}),
            ...(gg.rLoop ? { rLoop: true } : {}),
          }
        : undefined;
    const res: EvalItemResult[] = yield {
      model,
      items,
      photons,
      grad,
      ...(general ? { general } : {}),
    };
    let steps = 0;
    for (const r of res) steps += r.steps;
    this.steps += steps;
    this.passes++;
    const values = res.map((r) => r.value);

    const nObs = this.obs.length;
    const m = this.m;
    const r = new Float64Array(m);
    const J = new Float64Array(grad ? m * n : 0);
    // d r_row / d R_{p,c} for the Monte Carlo variance: [row, p, c, value]
    const dR: [number, number, number, number][] = [];
    const dE00: number[] = [];
    const dE76: number[] = [];
    const tally = (pi: number) => res[pi].grad;
    for (let i = 0; i < nObs; i++) {
      const o = this.obs[i];
      const pk = photoKey(o);
      const row = this.rows[i];
      const ref = o.ref;
      const out = obsResidual({
        raw: o.raw,
        refRaw: ref ? { k: ref.k.raw, w: ref.w.raw } : undefined,
        sigma: o.sigma,
        Rx: values[row.s],
        RK: row.k >= 0 ? values[row.k] : undefined,
        RW: row.w >= 0 ? values[row.w] : undefined,
        gamma: nu.gamma(pk),
        sx: nu.sheen(pk, o.orient),
        sK: ref ? nu.sheen(pk, orientOf(ref.k.geometry)) : 0,
        sW: ref ? nu.sheen(pk, orientOf(ref.w.geometry)) : 0,
        gain: [0, 1, 2].map((c) => nu.gain(pk, c)) as RGB,
        offset: [0, 1, 2].map((c) => nu.offset(pk, c)) as RGB,
      });
      for (let k = 0; k < 3; k++) r[3 * i + k] = out.r[k];
      dE76.push(
        Math.hypot(
          out.labPred[0] - out.labMeas[0],
          out.labPred[1] - out.labMeas[1],
          out.labPred[2] - out.labMeas[2],
        ),
      );
      dE00.push(deltaE00(out.labPred, out.labMeas));
      if (!grad) continue;
      const preds: [number, number][] = [[row.s, P.Rx]];
      if (row.k >= 0) preds.push([row.k, P.RK]);
      if (row.w >= 0) preds.push([row.w, P.RW]);
      for (let k = 0; k < 3; k++)
        for (const [pi, base] of preds)
          for (let c = 0; c < 3; c++) {
            const v = out.dr[k * NPRIM + base + c];
            if (v !== 0) dR.push([3 * i + k, pi, c, v]);
          }
      const oc = o.orient;
      {
        for (let j = 0; j < n; j++) {
          const d = layout.defs[j];
          const dn = dNatural(d, x[j]);
          for (let k = 0; k < 3; k++) {
            const dr = (p: number) => out.dr[k * NPRIM + p];
            let v = 0;
            switch (d.kind) {
              case 'mut':
              case 'alb':
                for (const [pi, base] of preds)
                  v +=
                    dr(base + d.channel) *
                    (tally(pi)?.[d.channel][d.gradKey] ?? 0) *
                    dn;
                break;
              case 'g':
              case 'ri':
              case 'rback':
              case 'black':
              case 'general':
                for (const [pi, base] of preds)
                  for (let c = 0; c < 3; c++)
                    v += dr(base + c) * (tally(pi)?.[c][d.gradKey] ?? 0) * dn;
                break;
              case 'paper':
                for (const [pi, base] of preds)
                  for (let c = 0; c < 3; c++)
                    v += dr(base + c) * (tally(pi)?.[c].lambert ?? 0) * dn;
                break;
              case 'gamma':
                if (d.photo === pk) v = dr(P.gamma) * dn;
                break;
              case 'gain':
                if (d.photo === pk) v = dr(P.gain + d.channel) * dn;
                break;
              case 'offset':
                if (d.photo === pk) v = dr(P.off + d.channel) * dn;
                break;
              case 'sheen':
                if (d.photo === pk) {
                  if (d.orient === oc) v += dr(P.sx);
                  if (ref && d.orient === orientOf(ref.k.geometry))
                    v += dr(P.sK);
                  if (ref && d.orient === orientOf(ref.w.geometry))
                    v += dr(P.sW);
                  v *= dn;
                }
                break;
            }
            J[(3 * i + k) * n + j] = v;
          }
        }
      }
    }
    // priors
    let at = 3 * nObs;
    for (let j = 0; j < n; j++, at++) {
      const t = priorTerm(layout.defs[j], x[j]);
      r[at] = t.r;
      if (grad) J[at * n + j] = t.dr;
    }
    // absolute-level anchor
    if (this.anchor >= 0) {
      const v = values[this.anchor];
      r[at] = ((v[0] + v[1] + v[2]) / 3 - WHITE_LEVEL) / ANCHOR_SD;
      if (grad) {
        for (let c = 0; c < 3; c++)
          dR.push([at, this.anchor, c, 1 / 3 / ANCHOR_SD]);
        {
          for (let j = 0; j < n; j++) {
            const d = layout.defs[j];
            const dn = dNatural(d, x[j]);
            let a = 0;
            for (let c = 0; c < 3; c++) {
              const g = tally(this.anchor)?.[c];
              if (d.kind === 'mut' || d.kind === 'alb')
                a += d.channel === c ? (g?.[d.gradKey] ?? 0) : 0;
              else if (
                d.kind === 'g' ||
                d.kind === 'ri' ||
                d.kind === 'rback' ||
                d.kind === 'black' ||
                d.kind === 'general'
              )
                a += g?.[d.gradKey] ?? 0;
              else if (d.kind === 'paper') a += g?.lambert ?? 0;
            }
            J[at * n + j] = (a / 3 / ANCHOR_SD) * dn;
          }
        }
      }
    }
    if (!grad) return { r, J, values, dE00, dE76, steps };
    const rowVar = new Float64Array(m);
    for (const [rowI, pi, c, v] of dR)
      rowVar[rowI] += v * v * res[pi].variance[c];
    return {
      r,
      J,
      rowVar,
      values,
      dE00,
      dE76,
      steps,
    };
  }
}

/** Row weights 1 / sqrt(1 + rowVar) of the staged fit with Monte Carlo weights (rowVar: residual units). */
export function mcWeights(rowVar: Float64Array): Float64Array {
  return Float64Array.from(rowVar, (v) => 1 / Math.sqrt(1 + v));
}

/** The evaluation with every row i scaled by w_i (r, J and rowVar, which scales by w_i squared). */
export function weightRows(
  ev: Evaluated,
  w: Float64Array,
  n: number,
): Evaluated {
  const r = Float64Array.from(ev.r, (v, i) => v * w[i]);
  const J = new Float64Array(ev.J.length);
  for (let i = 0; i < r.length; i++)
    for (let j = 0; j < n; j++) J[i * n + j] = ev.J[i * n + j] * w[i];
  const rowVar = ev.rowVar
    ? Float64Array.from(ev.rowVar, (v, i) => v * w[i] * w[i])
    : undefined;
  return { ...ev, r, J, rowVar };
}

/** Noise-stop factor of the LM loop (project/research/fit-early-stop.md). */
export const DEFAULT_NOISE_Z = 0;

export const DEFAULT_NOISE_RULE: 'pred' | 'accepted' = 'accepted';

export interface ResolvedOptions {
  blackModel: 'patch' | 'physical';
  photons: number;
  maxIter: number;
}

/** Iteration cap of a fit that frees general terms (they converge slowly from 0). */
export const GENERAL_MAX_ITER = 30;

/**
 * The whole fit as a generator of evaluation requests. With general terms free (and `multiStart` not false) it runs
 * the single fit from two starts, the freed terms at their floor (R 0.005, deposit 0) and at (rLayer, rLoop 0.15, deposit 0.01), and keeps the
 * lower final cost; the iteration cap defaults to GENERAL_MAX_ITER. Without general terms it is the single fit,
 * unchanged.
 */
export function* fitGen(
  model0: ModelV2,
  obs: ObservationV2[],
  opts: FitV2Options,
): Gen<FitV2Result> {
  const g = opts.general;
  if (!g || !(g.deposit || g.rLayer || g.rLoop) || opts.multiStart === false)
    return yield* fitGenOnce(model0, obs, opts);
  const o = { ...opts, maxIter: opts.maxIter ?? GENERAL_MAX_ITER };
  const startAt = (dep: number, r: number): ModelV2 => ({
    ...model0,
    ...(g.deposit ? { deposit: dep } : {}),
    ...(g.rLayer ? { rLayer: r } : {}),
    ...(g.rLoop ? { rLoop: r } : {}),
  });
  const a = yield* fitGenOnce(startAt(0, 0), obs, o);
  const b = yield* fitGenOnce(startAt(0.01, 0.15), obs, o);
  const best = (b.cost ?? Infinity) < (a.cost ?? Infinity) ? b : a;
  return {
    ...best,
    work: {
      photonSteps: a.work.photonSteps + b.work.photonSteps,
      passes: a.work.passes + b.work.passes,
    },
    warnings: [
      ...best.warnings,
      `General terms: two starts, costs ${a.cost?.toFixed(2)} (from the R floor) and ${b.cost?.toFixed(2)} (from 0.15), kept the lower.`,
    ],
  };
}

function* fitGenOnce(
  model0: ModelV2,
  obs: ObservationV2[],
  opts: FitV2Options,
): Gen<FitV2Result> {
  const warnings: string[] = [];
  let blackModel: 'patch' | 'physical';
  if (opts.blackModel === 'select') {
    blackModel = 'patch';
    warnings.push(
      "blackModel 'select' is resolved by the structure selection (WS8); fitted as 'patch'.",
    );
  } else blackModel = opts.blackModel;
  const photons = opts.photons ?? DEFAULT_PHOTONS;
  const maxIter = opts.maxIter ?? DEFAULT_MAX_ITER;
  const joint = opts.joint;
  const layout = joint
    ? jointLayout(model0, { ...opts, blackModel }, joint)
    : buildLayout(model0, obs, { ...opts, blackModel });
  const n = layout.defs.length;
  warnings.push(...layout.warnings);
  const eng: Engine | JointEngine = joint
    ? new JointEngine(model0, layout, joint)
    : new Engine(model0, obs, layout);
  const x0 = startVector(layout);
  const report = (p: Partial<FitProgress> & Pick<FitProgress, 'stage'>) =>
    opts.onProgress?.({
      iter: 0,
      maxIter,
      cost: 0,
      lambda: 0,
      ...p,
    });

  const deadline =
    opts.hybrid?.budgetMs !== undefined
      ? Date.now() + opts.hybrid.budgetMs
      : undefined;
  const lmOpts = {
    stop: () => deadline !== undefined && Date.now() > deadline,
    lo: lowerBounds(layout),
    hi: upperBounds(layout),
    onTrial: (t: { iter: number; cost: number; lambda: number }) =>
      report({
        stage: 'fit',
        iter: t.iter,
        cost: t.cost,
        lambda: t.lambda,
      }),
  };
  let fit: LmResult<Evaluated>;
  let finalPhotons = photons;
  let tauLog: Record<string, number> = {};
  if (!opts.staged) {
    const rounds =
      joint && joint.estimateTau !== false ? Math.max(1, joint.rounds ?? 2) : 1;
    let xs = x0;
    let lam: number | undefined;
    fit = undefined as unknown as LmResult<Evaluated>;
    for (let round = 0; round < rounds; round++) {
      fit = yield* lmGen<EvalRequest, EvalItemResult[], Evaluated>(
        (xx) => eng.evaluate(xx, photons, 0, true),
        xs,
        {
          maxIter,
          noiseZ: opts.noiseZ ?? DEFAULT_NOISE_Z,
          noiseRule: opts.noiseRule ?? DEFAULT_NOISE_RULE,
          ...(round > 0 ? { lambda0: lam } : {}),
          ...lmOpts,
        },
      );
      xs = fit.x;
      lam = fit.lambda;
      if (joint && round < rounds - 1)
        tauLog = (eng as JointEngine).updateTau(
          (fit.ev as JointEvaluated).diag,
        );
    }
  } else {
    const { stages, stageRejects = 2, weightMc = false } = opts.staged;
    if (!stages.length) throw new Error('staged: no stages');
    let x = x0;
    let lambda: number | undefined;
    let last: LmResult<Evaluated> | undefined;
    for (const st of stages) {
      if (lmOpts.stop() && last) break;
      let w: Float64Array | undefined;
      const evalStage = function* (xx: Float64Array): Gen<Evaluated> {
        const ev = yield* eng.evaluate(xx, st.photons, st.seedOffset, true);
        if (!weightMc) return ev;
        w ??= mcWeights(ev.rowVar!);
        return weightRows(ev, w, n);
      };
      last = yield* lmGen<EvalRequest, EvalItemResult[], Evaluated>(
        evalStage,
        x,
        {
          maxIter: st.maxIter,
          maxReject: stageRejects,
          lambda0: lambda,
          ...lmOpts,
        },
      );
      x = last.x;
      lambda = last.lambda;
      finalPhotons = st.photons;
    }
    fit = last!;
  }
  const fitPasses = eng.passes;
  const fitSteps = eng.steps;
  if (!fit.converged)
    warnings.push(`The fit stopped at the iteration limit (${maxIter}).`);

  // re-score at RESCORE_FACTOR x photons with seeds independent of the fit, twice: the MC floor, and two
  // independent Jacobians whose cross product is an unbiased normal matrix for the posterior
  report({ stage: 'rescore', iter: 0, cost: fit.cost });
  const hi = finalPhotons * RESCORE_FACTOR;
  const a: Evaluated = joint
    ? yield* (eng as JointEngine).evaluate(fit.x, hi, 7919, true, true)
    : yield* (eng as Engine).evaluate(fit.x, hi, 7919, true);
  const b: Evaluated = yield* eng.evaluate(fit.x, hi, 104729, true);
  const floor = median(
    a.values.map((v, i) => deltaE00(linToLab(v), linToLab(b.values[i]))),
  );

  // posterior: H^-1 + H^-1 M H^-1, H the Gauss-Newton information (prior rows included) and M = J' Cov_MC(r) J
  // the scatter of J'r from the Monte Carlo error of the fit's fixed-seed predictions (the optimum moves with
  // it). Both are cross products of the rescore pair's independent Jacobians: J'J of one noisy J over-states the
  // information in poorly identified directions (and the LM steps keep the plain J'J, whose excess there acts
  // as a damping the fit needs).
  const Hinv = invertSPD(
    crossNormal(a.J, b.J, a.r.length, n, eng.priorRows),
    n,
  );
  const cov = fit.ev.rowVar
    ? sandwichAdd(
        Hinv,
        fit.ev.mc
          ? crossNormalTerms(a.J, b.J, n, fit.ev.mc)
          : crossNormal(a.J, b.J, a.r.length, n, eng.priorRows, fit.ev.rowVar),
        n,
      )
    : Hinv;
  const covDiag =
    joint && fit.ev.mc && fit.ev.rowVar
      ? sandwichAdd(
          Hinv,
          crossNormal(a.J, b.J, a.r.length, n, eng.priorRows, fit.ev.rowVar),
          n,
        )
      : undefined;
  // cluster-robust sandwich H^-1 B H^-1 (B the empirical scatter of the scores of the rescore pair, by prediction or
  // by view; it holds the statistical noise and any misfit, not the Monte Carlo noise, which the pair does not share),
  // with the CR1 small-sample factor G / (G - 1) (N - 1) / (N - n), plus the Monte Carlo term H^-1 M H^-1
  const clusterCov = (cl: Int32Array, withMc: boolean) => {
    const { B, G, rows } = clusterMeat(a.J, a.r, b.J, b.r, n, cl);
    const f = (G / (G - 1)) * ((rows - 1) / Math.max(1, rows - n));
    const robust = sandwichAdd(
      Hinv,
      Float64Array.from(B, (v) => v * f),
      n,
      false,
    );
    if (!withMc || !fit.ev.mc) return robust;
    const mcCov = sandwichAdd(
      Hinv,
      crossNormalTerms(a.J, b.J, n, fit.ev.mc),
      n,
      false,
    );
    return Float64Array.from(robust, (v, q) => v + mcCov[q]);
  };
  const jev = fit.ev as JointEvaluated;
  const covVariants = joint
    ? {
        clusterPred: clusterCov(jev.clusterPred, false),
        clusterView: clusterCov(jev.clusterView, false),
        clusterPredMc: clusterCov(jev.clusterPred, true),
        clusterViewMc: clusterCov(jev.clusterView, true),
      }
    : undefined;
  const posteriorSd: Record<string, number> = {};
  layout.defs.forEach((d, j) => {
    posteriorSd[d.key] =
      Math.sqrt(Math.max(cov[j * n + j], 0)) * Math.abs(dNatural(d, fit.x[j]));
  });
  // A general term sitting on its lower bound has no two-sided interval: report the one-sided upper limit,
  // lower bound + 1.645 sd (normal approximation of the posterior truncated at the bound).
  const boundLimits: Record<string, { lower: number; upper95: number }> = {};
  layout.defs.forEach((d, j) => {
    if (d.kind === 'general' && fit.x[j] - d.ulo <= 1e-6)
      boundLimits[d.key] = {
        lower: d.ulo,
        upper95: d.ulo + 1.645 * posteriorSd[d.key],
      };
  });
  const residuals = (joint ? joint.windows : obs).map((o, i) => ({
    id: joint ? `${(o as JointWindow).photoKey}:${o.id}` : o.id,
    dE00: a.dE00[i],
    dE76: a.dE76[i],
  }));
  const model = modelAt(model0, layout, fit.x);
  const nuisance = {
    ...nuisanceAt(layout, fit.x).record,
    ...(joint ? (a as JointEvaluated).diag.nuisance : {}),
  };
  const sdOf = (cv: Float64Array) =>
    Object.fromEntries(
      layout.defs.map((d, j) => [
        d.key,
        Math.sqrt(Math.max(cv[j * n + j], 0)) * Math.abs(dNatural(d, fit.x[j])),
      ]),
    );
  let jointOut: FitV2Result['joint'];
  if (joint) {
    const ja = eng as JointEngine;
    const d = (a as JointEvaluated).diag;
    ja.updateTau(d);
    jointOut = {
      tau: Object.fromEntries(ja.tau),
      ridgeSd: Object.fromEntries(ja.ridgeSd),
      weights: Object.fromEntries(
        joint.windows.map((w, i) => [`${w.photoKey}:${w.id}`, d.weights[i]]),
      ),
      eig: d.eig,
      nWindows: joint.windows.length,
      ...(covVariants
        ? {
            sdVariants: Object.fromEntries(
              Object.entries(covVariants).map(([k, v]) => [k, sdOf(v)]),
            ),
          }
        : {}),
      ...(covDiag
        ? {
            sdDiagonalMc: Object.fromEntries(
              layout.defs.map((d, j) => [
                d.key,
                Math.sqrt(Math.max(covDiag[j * n + j], 0)) *
                  Math.abs(dNatural(d, fit.x[j])),
              ]),
            ),
          }
        : {}),
    };
  }
  void tauLog;
  return {
    model,
    nuisance,
    posteriorSd,
    ...(Object.keys(boundLimits).length ? { boundLimits } : {}),
    residuals,
    warnings,
    work: { photonSteps: eng.steps, passes: eng.passes },
    ...(jointOut ? { joint: jointOut } : {}),
    cost: fit.cost,
    costSd: fit.ev.rowVar
      ? Math.sqrt(costVariance(fit.r, fit.ev.rowVar))
      : undefined,
    iterations: fit.iterations,
    converged: fit.converged,
    noiseStopped: fit.noiseStopped,
    mcFloor: floor,
    fitWork: { photonSteps: fitSteps, passes: fitPasses },
    params: Object.fromEntries(
      layout.defs.map((d, j) => [d.key, natural(d, fit.x[j])]),
    ),
    covariance: {
      keys: layout.defs.map((d) => d.key),
      // natural units: scaled by d natural / d u on both sides
      values: Array.from(cov, (v, q) => {
        const i = Math.floor(q / n),
          j = q % n;
        return (
          v *
          dNatural(layout.defs[i], fit.x[i]) *
          dNatural(layout.defs[j], fit.x[j])
        );
      }),
    },
  };
}
