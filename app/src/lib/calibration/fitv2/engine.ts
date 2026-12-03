// The fit engine (WS7): evaluation scheduling, common-random-number seeds, the residual vector and its Jacobian,
// the damped Gauss-Newton loop and the result. Written as a generator that yields EvalRequests (batches of
// predictions) to a driver: fitV2Sync evaluates them in-thread, runFitV2 on a worker pool.
import type { RGB } from '../../color';
import { deltaE00, linToLab } from '../../color';
import { WHITE_LEVEL } from '../../filaments';
import type { Backing, ModelV2, ObsGeometry } from '../../lightmodel/v2/types';
import type { ObservationV2 } from '../v3/types';
import type { EvalItem, EvalItemResult, EvalRequest } from './evalcore';
import {
  crossNormal,
  invertSPD,
  lmGen,
  type LmEval,
  type LmResult,
} from './lm';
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
  priorTerm,
  startVector,
  upperBounds,
  type Layout,
} from './params';
import type { FitProgress, FitV2Options, FitV2Result } from './types';

/** Photon schedule of the fit stages, as fractions of the photons (the last stage is always the full count). */
export const DEFAULT_SCHEDULE = [0.25, 1];
const MIN_STAGE_PHOTONS = 200;

/** H + H M H for symmetric n x n H and M. */
function sandwichAdd(H: Float64Array, M: Float64Array, n: number) {
  const HM = new Float64Array(n * n);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < n; k++) {
      const h = H[i * n + k];
      if (h === 0) continue;
      for (let j = 0; j < n; j++) HM[i * n + j] += h * M[k * n + j];
    }
  const out = Float64Array.from(H);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < n; k++) {
      const v = HM[i * n + k];
      if (v === 0) continue;
      for (let j = 0; j < n; j++) out[i * n + j] += v * H[k * n + j];
    }
  return out;
}

/**
 * Neyman allocation of photons across predictions stays within [ALLOC_MIN, ALLOC_MAX] x the base count: dark
 * predictions cost about 10 kernel steps per photon and white slabs about 600, so the cheap, noisy ones can take
 * many more photons; the floor keeps every gradient estimate usable.
 */
export const ALLOC_MIN = 0.25;
export const ALLOC_MAX = 16;
const MIN_ITEM_PHOTONS = 100;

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
  /** Their Monte Carlo variances (grad passes only). */
  variances?: RGB[];
  /** J' Cov_MC(r) J (grad passes only); see Engine.evaluate. */
  mcInfo?: Float64Array;
  /** Per prediction and channel: sum over residual rows of (d r / d R)^2 (grad passes only). */
  sens?: Float64Array;
  /** Per prediction: kernel steps and photons of this pass (grad passes only). */
  itemSteps?: number[];
  itemPhotons?: number[];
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
  /** Photon multiplier per prediction (see allocate). */
  alloc: Float64Array;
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
    this.alloc = new Float64Array(this.preds.length).fill(1);
    this.priorRows = [3 * obs.length, 3 * obs.length + this.n];
  }

  /**
   * Predictions at x for `photons` and a seed offset; the Jacobian only with `grad`. With `split`, every prediction
   * runs as two independent halves of the photons: the residuals use their mean, J is the mean of the halves'
   * Jacobians, and A = sym(J_a'J_b) is an unbiased normal matrix (J'J of a noisy J over-states the information in
   * poorly identified directions). With `grad`, `mcInfo` = J' Cov_MC(r) J, the scatter that the Monte Carlo error
   * of these fixed-seed predictions puts into J'r (from the kernel's own variance estimates).
   */
  *evaluate(
    x: Float64Array,
    photons: number,
    seedOffset: number,
    grad: boolean,
    split = false,
  ): Gen<Evaluated> {
    const { layout, n } = this;
    const model = modelAt(this.model0, layout, x);
    const nu = nuisanceAt(layout, x);
    const halves = grad && split;
    const items: EvalItem[] = this.preds.map((p, pi) => {
      const geometry = p.lambert
        ? geometryWithPaper(p.geometry, nu.paper)
        : p.geometry;
      const h = fnv(p.key);
      const it: EvalItem = {
        recipe: p.recipe,
        geometry,
        seed: ((h + seedOffset) >>> 0) % 0x3fffffff,
      };
      const a = this.alloc[pi];
      if (a !== 1)
        it.photons = Math.max(MIN_ITEM_PHOTONS, Math.round(photons * a));
      if (halves) it.seed2 = ((h + seedOffset + 0x5bd1e995) >>> 0) % 0x3fffffff;
      return it;
    });
    const res: EvalItemResult[] = yield { model, items, photons, grad };
    let steps = 0;
    for (const r of res) steps += r.steps;
    this.steps += steps;
    this.passes++;
    const values = res.map((r) => r.value);

    const nObs = this.obs.length;
    const m = this.m;
    const r = new Float64Array(m);
    const Ja = new Float64Array(grad ? m * n : 0);
    const Jb = halves ? new Float64Array(m * n) : Ja;
    // d r_row / d R_{p,c} for the Monte Carlo information: [row, p, c, value]
    const dR: [number, number, number, number][] = [];
    const dE00: number[] = [];
    const dE76: number[] = [];
    const tally = (pi: number, second: boolean) =>
      second && halves ? res[pi].grad2 : res[pi].grad;
    for (let i = 0; i < nObs; i++) {
      const o = this.obs[i];
      const row = this.rows[i];
      const ref = o.ref;
      const out = obsResidual({
        raw: o.raw,
        refRaw: ref ? { k: ref.k.raw, w: ref.w.raw } : undefined,
        sigma: o.sigma,
        Rx: values[row.s],
        RK: row.k >= 0 ? values[row.k] : undefined,
        RW: row.w >= 0 ? values[row.w] : undefined,
        gamma: nu.gamma(o.photo),
        sx: nu.sheen(o.photo, o.orient),
        sK: ref ? nu.sheen(o.photo, orientOf(ref.k.geometry)) : 0,
        sW: ref ? nu.sheen(o.photo, orientOf(ref.w.geometry)) : 0,
        gain: [0, 1, 2].map((c) => nu.gain(o.photo, c)) as RGB,
        offset: [0, 1, 2].map((c) => nu.offset(o.photo, c)) as RGB,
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
      for (const second of halves ? [false, true] : [false]) {
        const J = second ? Jb : Ja;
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
                    (tally(pi, second)?.[d.channel][d.gradKey] ?? 0) *
                    dn;
                break;
              case 'g':
              case 'ri':
              case 'rback':
              case 'black':
                for (const [pi, base] of preds)
                  for (let c = 0; c < 3; c++)
                    v +=
                      dr(base + c) *
                      (tally(pi, second)?.[c][d.gradKey] ?? 0) *
                      dn;
                break;
              case 'paper':
                for (const [pi, base] of preds)
                  for (let c = 0; c < 3; c++)
                    v +=
                      dr(base + c) * (tally(pi, second)?.[c].lambert ?? 0) * dn;
                break;
              case 'gamma':
                if (d.photo === o.photo) v = dr(P.gamma) * dn;
                break;
              case 'gain':
                if (d.photo === o.photo) v = dr(P.gain + d.channel) * dn;
                break;
              case 'offset':
                if (d.photo === o.photo) v = dr(P.off + d.channel) * dn;
                break;
              case 'sheen':
                if (d.photo === o.photo) {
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
      if (grad) {
        Ja[at * n + j] = t.dr;
        Jb[at * n + j] = t.dr;
      }
    }
    // absolute-level anchor
    if (this.anchor >= 0) {
      const v = values[this.anchor];
      r[at] = ((v[0] + v[1] + v[2]) / 3 - WHITE_LEVEL) / ANCHOR_SD;
      if (grad) {
        for (let c = 0; c < 3; c++)
          dR.push([at, this.anchor, c, 1 / 3 / ANCHOR_SD]);
        for (const second of halves ? [false, true] : [false]) {
          const J = second ? Jb : Ja;
          for (let j = 0; j < n; j++) {
            const d = layout.defs[j];
            const dn = dNatural(d, x[j]);
            let a = 0;
            for (let c = 0; c < 3; c++) {
              const g = tally(this.anchor, second)?.[c];
              if (d.kind === 'mut' || d.kind === 'alb')
                a += d.channel === c ? (g?.[d.gradKey] ?? 0) : 0;
              else if (
                d.kind === 'g' ||
                d.kind === 'ri' ||
                d.kind === 'rback' ||
                d.kind === 'black'
              )
                a += g?.[d.gradKey] ?? 0;
              else if (d.kind === 'paper') a += g?.lambert ?? 0;
            }
            J[at * n + j] = (a / 3 / ANCHOR_SD) * dn;
          }
        }
      }
    }
    if (!grad) return { r, J: Ja, values, dE00, dE76, steps };
    let J = Ja;
    let A: Float64Array | undefined;
    if (halves) {
      J = new Float64Array(m * n);
      for (let q = 0; q < J.length; q++) J[q] = 0.5 * (Ja[q] + Jb[q]);
      A = crossNormal(Ja, Jb, m, n, this.priorRows);
    }
    // Monte Carlo information J' Cov(r) J with Cov(r) = D diag(var R) D' (predictions independent)
    const h = new Float64Array(this.preds.length * 3 * n);
    for (const [rowI, pi, c, v] of dR) {
      const base = (pi * 3 + c) * n;
      for (let j = 0; j < n; j++) h[base + j] += J[rowI * n + j] * v;
    }
    const mcInfo = new Float64Array(n * n);
    for (let pi = 0; pi < this.preds.length; pi++)
      for (let c = 0; c < 3; c++) {
        const vv = res[pi].variance[c];
        if (!(vv > 0)) continue;
        const base = (pi * 3 + c) * n;
        for (let a = 0; a < n; a++) {
          const ha = h[base + a] * vv;
          if (ha === 0) continue;
          for (let b = 0; b < n; b++) mcInfo[a * n + b] += ha * h[base + b];
        }
      }
    const sens = new Float64Array(this.preds.length * 3);
    for (const [, pi, c, v] of dR) sens[pi * 3 + c] += v * v;
    return {
      r,
      J,
      ...(A ? { A } : {}),
      mcInfo,
      sens,
      itemSteps: res.map((q) => q.steps),
      itemPhotons: items.map((it) => it.photons ?? photons),
      values,
      variances: res.map((q) => q.variance),
      dE00,
      dE76,
      steps,
    };
  }

  /**
   * Spread the photons over the predictions to minimise the Monte Carlo variance of the residuals for the same
   * kernel work: prediction p gets N_p proportional to sqrt(a_p / c_p), a_p = sum_c (per-photon variance x
   * residual sensitivity), c_p = steps per photon (Neyman allocation). Dark references (noisy in Lab, cheap)
   * get more photons, long-path white slabs fewer. Kept within [ALLOC_MIN, ALLOC_MAX] x the base count.
   */
  allocate(ev: Evaluated): void {
    const { sens, itemSteps, itemPhotons, variances } = ev;
    if (!sens || !itemSteps || !itemPhotons || !variances) return;
    const np = this.preds.length;
    const a = new Float64Array(np);
    const c = new Float64Array(np);
    for (let p = 0; p < np; p++) {
      const N = itemPhotons[p];
      for (let ch = 0; ch < 3; ch++)
        a[p] += variances[p][ch] * N * sens[p * 3 + ch];
      c[p] = Math.max(itemSteps[p] / N, 1e-9);
    }
    // relative to the current base: work-neutral normalisation of sqrt(a / c)
    const raw = Float64Array.from(a, (ap, p) => Math.sqrt(ap / c[p]));
    let work = 0,
      wraw = 0;
    for (let p = 0; p < np; p++) {
      work += c[p];
      wraw += c[p] * raw[p];
    }
    if (!(wraw > 0)) return;
    // iterate the clamp so the total work stays that of the uniform allocation
    let k = work / wraw;
    for (let it = 0; it < 20; it++) {
      let w = 0;
      for (let p = 0; p < np; p++)
        w += c[p] * Math.min(ALLOC_MAX, Math.max(ALLOC_MIN, k * raw[p]));
      if (Math.abs(w / work - 1) < 1e-3) break;
      k *= work / w;
    }
    for (let p = 0; p < np; p++)
      this.alloc[p] = Math.min(ALLOC_MAX, Math.max(ALLOC_MIN, k * raw[p]));
  }
}

export interface ResolvedOptions {
  blackModel: 'patch' | 'physical';
  photons: number;
  maxIter: number;
}

/** The whole fit as a generator of evaluation requests. */
export function* fitGen(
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
  const layout = buildLayout(model0, obs, { ...opts, blackModel });
  warnings.push(...layout.warnings);
  const eng = new Engine(model0, obs, layout);
  const x0 = startVector(layout);
  const report = (p: Partial<FitProgress> & Pick<FitProgress, 'stage'>) =>
    opts.onProgress?.({
      iter: 0,
      maxIter,
      cost: 0,
      lambda: 0,
      ...p,
    });

  // Photon schedule: the early iterations only need the direction, so they run at a fraction of the photons;
  // the last stage runs at the full count, and its fixed-seed optimum is the result.
  const stages = (opts.schedule ?? DEFAULT_SCHEDULE).map((f) =>
    Math.max(MIN_STAGE_PHOTONS, Math.round(f * photons)),
  );
  if (stages[stages.length - 1] !== photons) stages.push(photons);
  const split = opts.splitJacobian ?? true;
  let x = x0;
  let lambda0: number | undefined;
  let iterations = 0;
  let fit!: LmResult<Evaluated>;
  const allocate = opts.allocatePhotons ?? true;
  for (const [si, ph] of stages.entries()) {
    if (allocate) {
      // per-photon variance and cost are photon-count free: the first stage measures them at its start point,
      // later stages reuse the previous stage's last evaluation
      eng.allocate(
        si === 0 ? yield* eng.evaluate(x, ph, 0, true, split) : fit.ev,
      );
    }
    fit = yield* lmGen<EvalRequest, EvalItemResult[], Evaluated>(
      (xx) => eng.evaluate(xx, ph, 0, true, split),
      x,
      {
        maxIter,
        ...(lambda0 !== undefined ? { lambda0 } : {}),
        lo: lowerBounds(layout),
        hi: upperBounds(layout),
        onTrial: (t) =>
          report({
            stage: 'fit',
            iter: iterations + t.iter,
            cost: t.cost,
            lambda: t.lambda,
          }),
      },
    );
    x = fit.x;
    lambda0 = fit.lambda;
    iterations += fit.iterations;
  }
  const fitPasses = eng.passes;
  const fitSteps = eng.steps;
  if (!fit.converged)
    warnings.push(`The fit stopped at the iteration limit (${maxIter}).`);

  // re-score at RESCORE_FACTOR x photons with seeds independent of the fit, twice: the MC floor, and two
  // independent Jacobians whose cross product is an unbiased normal matrix for the posterior
  report({ stage: 'rescore', iter: 0, cost: fit.cost });
  const hi = photons * RESCORE_FACTOR;
  const a = yield* eng.evaluate(fit.x, hi, 7919, true);
  const b = yield* eng.evaluate(fit.x, hi, 104729, true);
  const floor = median(
    a.values.map((v, i) => deltaE00(linToLab(v), linToLab(b.values[i]))),
  );

  // posterior: H^-1 + H^-1 M H^-1, H the Gauss-Newton information (prior rows included) and M the scatter of
  // J'r from the Monte Carlo error of the fit's fixed-seed predictions (the optimum moves with it)
  const n = layout.defs.length;
  const Hinv = invertSPD(
    crossNormal(a.J, b.J, a.r.length, n, eng.priorRows),
    n,
  );
  const M = fit.ev.mcInfo;
  const cov = M ? sandwichAdd(Hinv, M, n) : Hinv;
  const posteriorSd: Record<string, number> = {};
  layout.defs.forEach((d, j) => {
    posteriorSd[d.key] =
      Math.sqrt(Math.max(cov[j * n + j], 0)) * Math.abs(dNatural(d, fit.x[j]));
  });
  const residuals = obs.map((o, i) => ({
    id: o.id,
    dE00: a.dE00[i],
    dE76: a.dE76[i],
  }));
  const model = modelAt(model0, layout, fit.x);
  const nuisance = nuisanceAt(layout, fit.x).record;
  return {
    model,
    nuisance,
    posteriorSd,
    residuals,
    warnings,
    work: { photonSteps: eng.steps, passes: eng.passes },
    cost: fit.cost,
    iterations,
    converged: fit.converged,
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
