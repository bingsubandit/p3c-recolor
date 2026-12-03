// The fit engine (WS7): evaluation scheduling, common-random-number seeds, the residual vector and its Jacobian,
// the damped Gauss-Newton loop and the result. Written as a generator that yields EvalRequests (batches of
// predictions) to a driver: fitV2Sync evaluates them in-thread, runFitV2 on a worker pool.
import type { RGB } from '../../color';
import { deltaE00, linToLab } from '../../color';
import { WHITE_LEVEL } from '../../filaments';
import type { Backing, ModelV2, ObsGeometry } from '../../lightmodel/v2/types';
import type { ObservationV2 } from '../v3/types';
import type { EvalItem, EvalItemResult, EvalRequest } from './evalcore';
import { covariance, lmGen, type LmEval } from './lm';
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

/** Default estimator photons per channel and prediction. */
export const DEFAULT_PHOTONS = 4000;
export const DEFAULT_MAX_ITER = 12;
/** The final re-score uses this many times the photons, with independent seeds. */
export const RESCORE_FACTOR = 3;
/** Anchor of the absolute level: bare W face at 90 degrees reads about WHITE_LEVEL. */
export const ANCHOR_SD = 0.03;
const PAPER_FD = 0.02;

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
  }

  /** Predictions at x for `photons` and a seed offset; the Jacobian only with `grad`. */
  *evaluate(
    x: Float64Array,
    photons: number,
    seedOffset: number,
    grad: boolean,
  ): Gen<Evaluated> {
    const { layout, n } = this;
    const model = modelAt(this.model0, layout, x);
    const nu = nuisanceAt(layout, x);
    const paperFree = layout.hasPaper;
    const items: EvalItem[] = this.preds.map((p) => {
      const geometry = geomHasLambert(p.geometry)
        ? geometryWithPaper(p.geometry, nu.paper)
        : p.geometry;
      const it: EvalItem = {
        recipe: p.recipe,
        geometry,
        seed: ((fnv(p.key) + seedOffset) >>> 0) % 0x3fffffff,
      };
      if (grad && paperFree && p.lambert)
        it.fd = {
          geometry: geometryWithPaper(p.geometry, nu.paper + PAPER_FD),
          delta: PAPER_FD,
        };
      return it;
    });
    const res: EvalItemResult[] = yield { model, items, photons, grad };
    let steps = 0;
    for (const r of res) steps += r.steps;
    this.steps += steps;
    this.passes++;
    const values = res.map((r) => r.value);

    const nObs = this.obs.length;
    const r = new Float64Array(this.m);
    const J = new Float64Array(grad ? this.m * n : 0);
    const dE00: number[] = [];
    const dE76: number[] = [];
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
      const oc = o.orient;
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
                  (res[pi].grad?.[d.channel][d.gradKey] ?? 0) *
                  dn;
              break;
            case 'g':
            case 'ri':
            case 'rback':
            case 'black':
              for (const [pi, base] of preds)
                for (let c = 0; c < 3; c++)
                  v += dr(base + c) * (res[pi].grad?.[c][d.gradKey] ?? 0) * dn;
              break;
            case 'paper':
              for (const [pi, base] of preds)
                for (let c = 0; c < 3; c++)
                  v += dr(base + c) * (res[pi].dPaper?.[c] ?? 0) * dn;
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
                if (ref && d.orient === orientOf(ref.k.geometry)) v += dr(P.sK);
                if (ref && d.orient === orientOf(ref.w.geometry)) v += dr(P.sW);
                v *= dn;
              }
              break;
          }
          J[(3 * i + k) * n + j] = v;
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
        for (let j = 0; j < n; j++) {
          const d = layout.defs[j];
          const dn = dNatural(d, x[j]);
          let a = 0;
          for (let c = 0; c < 3; c++) {
            const g = res[this.anchor].grad?.[c];
            if (!g) continue;
            if (d.kind === 'mut' || d.kind === 'alb')
              a += d.channel === c ? (g[d.gradKey] ?? 0) : 0;
            else if (
              d.kind === 'g' ||
              d.kind === 'ri' ||
              d.kind === 'rback' ||
              d.kind === 'black'
            )
              a += g[d.gradKey] ?? 0;
            else if (d.kind === 'paper') a += res[this.anchor].dPaper?.[c] ?? 0;
          }
          J[at * n + j] = (a / 3 / ANCHOR_SD) * dn;
        }
      }
    }
    return { r, J, values, dE00, dE76, steps };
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

  const fit = yield* lmGen<EvalRequest, EvalItemResult[]>(
    (x) => eng.evaluate(x, photons, 0, true),
    x0,
    {
      maxIter,
      lo: lowerBounds(layout),
      hi: upperBounds(layout),
      onTrial: (t) =>
        report({
          stage: 'fit',
          iter: t.iter,
          cost: t.cost,
          lambda: t.lambda,
        }),
    },
  );
  const fitPasses = eng.passes;
  const fitSteps = eng.steps;
  if (!fit.converged)
    warnings.push(`The fit stopped at the iteration limit (${maxIter}).`);

  // posterior from the Jacobian at the optimum (prior rows included)
  const cov = covariance(fit.J, fit.r.length, layout.defs.length);
  const posteriorSd: Record<string, number> = {};
  layout.defs.forEach((d, j) => {
    posteriorSd[d.key] =
      Math.sqrt(Math.max(cov[j * layout.defs.length + j], 0)) *
      Math.abs(dNatural(d, fit.x[j]));
  });

  // re-score at RESCORE_FACTOR x photons with seeds independent of the fit, twice for the MC floor
  report({ stage: 'rescore', iter: 0, cost: fit.cost });
  const hi = photons * RESCORE_FACTOR;
  const a = yield* eng.evaluate(fit.x, hi, 7919, false);
  const b = yield* eng.evaluate(fit.x, hi, 104729, false);
  const floor = median(
    a.values.map((v, i) => deltaE00(linToLab(v), linToLab(b.values[i]))),
  );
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
    iterations: fit.iterations,
    converged: fit.converged,
    mcFloor: floor,
    fitWork: { photonSteps: fitSteps, passes: fitPasses },
    params: Object.fromEntries(
      layout.defs.map((d, j) => [d.key, natural(d, fit.x[j])]),
    ),
  };
}
