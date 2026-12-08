// The joint photometric likelihood (project/research/methods-audit-2026-12.md, "Joint versus sequential"): photometric
// bundle adjustment over a known scene. Every window of every photo (the unit patches and the W and K pins alike) is a
// raw decoded-linear mean with the optics' prediction for it, and the residual is taken in camera space:
//
//   y_ic = F_p(u, z, group)_c * (R_ic(theta) + s_p,group,c(u, z)) + black_pc + e_ic,
//
// F the photo's light field (a polynomial in the position u along the piece and the height z, per surface group), s the
// sheen (a reflectance added to R, so the light multiplies it as well: it is carried as F s, a second coefficient per
// field term, kept small by a ridge prior), black the black / flare offset (additive at the camera), e Student-t noise with scale
// sigma_ic^2 = stat_ic^2 + (tau_class max(y_ic, 0.1 scale))^2: the pixel statistics of the window plus a model-error
// variance per class that the fit estimates (an EM update between LM rounds). The nuisances are linear given the
// kernel's predictions and are eliminated at every LM step by variable projection (vp.ts); LM runs over the optics
// (and the one bleed coefficient of the white pins) only, with the exactly projected Jacobian. The overall scale
// (gain x field x white) is fixed by the predicted W pin through the absolute-level anchor, as in the ratio form.
//
// The Student-t weights are IRLS weights (nu + 3) / (nu + m^2) of the window's squared Mahalanobis norm m^2, found in an
// inner loop at every evaluation and frozen in the Jacobian.
import type { RGB } from '../../color';
import { deltaE00, linToLab } from '../../color';
import { WHITE_LEVEL } from '../../filaments';
import type { GeneralGrad, ObsGeometry } from '../../lightmodel/v2/types';
import type { JointClass, JointWindow } from '../v3/types';
import type { McTerms } from './lm';
import type { EvalItem, EvalItemResult, EvalRequest } from './evalcore';
import type { Evaluated } from './engine';
import { lossWeight, type RobustLoss } from './obsfn';
import {
  buildLayout,
  dNatural,
  hasLambert,
  modelAt,
  natural,
  priorTerm,
  type Layout,
  type ParamDef,
} from './params';
import type { FitV2Options } from './types';
import type { ObservationV2 } from '../v3/types';
import type { ModelV2 } from '../../lightmodel/v2/types';
import { randomEffectMap, splineRandomColumns } from './pspline';
import { vpSolve, type ColumnKind, type PhotoBasis } from './vp';

export interface JointOptions {
  windows: JointWindow[];
  /** Robust loss: Student-t (default nu = 4) or Huber; 'none' is the Gaussian. */
  loss?: RobustLoss;
  /** Start of the model-error scale per class, relative to the reading (default 0.02). */
  tau0?: number;
  /** Rounds of LM with an update of the model-error scales in between (default 2); 1 keeps tau0 fixed. */
  rounds?: number;
  /** Estimate the model-error scales between rounds (default true). */
  estimateTau?: boolean;
  /** Fit the bleed coefficient of the white pins (default true). */
  bleed?: boolean;
  /** Inner IRLS iterations per evaluation (default 4). */
  innerIter?: number;
  /**
   * Discrepancy term (Kennedy and O'Hagan): one multiplicative gain per window class and photo, with a Gaussian prior of
   * this sd (relative to the photo's white level), eliminated with the other linear nuisances. It lets a class whose
   * physics the model lacks (the white pins' bleed, the wedge tiles' blur) carry a systematic scale error instead of
   * dragging the optics. Unset: off.
   */
  discrepancy?: number;
  /**
   * Light field as a penalised spline per photo (Eilers and Marx, mixed-model form, pspline.ts) instead of the quadratic:
   * the straight-line part stays fixed, the rest is ridge columns. `nseg` segments along the piece (default 16 for a
   * row piece, 8 for the wedge piece).
   */
  fieldSpline?: { nseg?: number };
  /**
   * Estimate the ridge sds of the spline and discrepancy columns (variance components) by EM between the LM rounds,
   * starting from `splineSd0` and the `discrepancy` value (default true when either is used).
   */
  estimateRidge?: boolean;
  splineSd0?: number;
}

export const JOINT_DEFAULT_LOSS: RobustLoss = { kind: 'student', nu: 4 };
const ABS_FLOOR = 0.0008;
const REL_DARK = 0.1;
const TAU_MIN = 0.003;
const TAU_MAX = 0.3;
/** Prior of the bleed coefficient (lightfield.ts BLEED_PRIOR). */
export const BLEED_MEAN = 0.05;
export const BLEED_SD = 0.04;
/** Ridge sd of the nuisance columns, relative to the photo's white scale. */
const SD = {
  fieldConst: 10,
  fieldShape: 0.6,
  black: 0.15,
  sheen: 0.05,
  sheenShape: 0.02,
};
const Z0 = 5;
const ZSCALE = 5;

const median = (v: number[]) => {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  return s[s.length >> 1];
};

export const irlsWeight = (l: RobustLoss, m2: number): number =>
  l.kind === 'student'
    ? (l.nu + 3) / (l.nu + m2)
    : lossWeight(l, Math.sqrt(m2));

/** The robust objective of a window (twice the negative log-likelihood up to a constant) at squared norm m2. */
export const robustRho = (l: RobustLoss, m2: number): number =>
  l.kind === 'student'
    ? (l.nu + 3) * Math.log1p(m2 / l.nu)
    : l.kind === 'huber'
      ? m2 <= l.k * l.k
        ? m2
        : 2 * l.k * Math.sqrt(m2) - l.k * l.k
      : m2;

interface PhotoGroup {
  key: string;
  idx: number[];
  basis: PhotoBasis;
  names: string[];
  scale: [number, number, number];
  /** Variance-component tag of every column ('spline', 'disc' or '') for the EM of the ridge sds. */
  tags: string[];
}

/** Basis terms of a field group. */
const termsOf = (
  photo: 'F' | 'T',
  row: boolean,
  group: number,
): ('1' | 'u' | 'uu' | 'z' | 'uz')[] =>
  !row
    ? ['1', 'u']
    : photo === 'F' && group === 0
      ? ['1', 'u', 'uu', 'z', 'uz']
      : ['1', 'u', 'uu'];

const termValue = (t: string, w: JointWindow): number => {
  const zt = (w.z - Z0) / ZSCALE;
  return t === '1'
    ? 1
    : t === 'u'
      ? w.u
      : t === 'uu'
        ? w.u * w.u
        : t === 'z'
          ? zt
          : w.u * zt;
};

export interface JointDiag {
  /** Per class: sums for the model-error update (see updateTau). */
  stats: Map<JointClass, { q: number; s: number; n: number }>;
  weights: Float64Array;
  /** Per window and channel (3 i + c): the field factor and the additive part of the projected model. */
  field: Float64Array;
  add: Float64Array;
  /** Per photo: smallest and largest eigenvalue of the unregularised Gram (all columns, and without sheen). */
  eig: Record<string, { all: number[]; noSheen: number[] }>;
  nuisance: Record<string, number>;
  /** Per variance component: sum of (nu^2 + G_bb) / scale^2 over its columns and photos, and the number of columns. */
  ridge: Map<string, { s: number; n: number }>;
  /** The evaluation's effective reflectances, readings, sds and weights (for the EM of the ridge sds at fixed optics). */
  last: {
    R: Float64Array;
    y: Float64Array;
    sig: Float64Array;
    wt: Float64Array;
  };
}

export interface JointEvaluated extends Evaluated {
  diag: JointDiag;
  /** Cluster id of every residual row for the cluster-robust sandwich (-1: not a data row): by prediction, by view. */
  clusterPred: Int32Array;
  clusterView: Int32Array;
}

interface Pred {
  key: string;
  recipe: JointWindow['recipe'];
  geometry: ObsGeometry;
  lambert: boolean;
}

const fnv = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++)
    h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
};

function withPaper<T>(b: T, r: number): T {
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

const geomHasLambert = (g: ObsGeometry): boolean =>
  hasLambert(g.backing) ||
  (!!g.window &&
    'xEdge' in g.window &&
    (hasLambert(g.window.left) || hasLambert(g.window.right)));

export class JointEngine {
  readonly model0: ModelV2;
  readonly layout: Layout;
  readonly preds: Pred[] = [];
  readonly win: JointWindow[];
  readonly predOf: number[] = [];
  readonly groups: PhotoGroup[] = [];
  readonly n: number;
  readonly m: number;
  readonly anchor: number;
  readonly priorRows: [number, number];
  readonly loss: RobustLoss;
  readonly innerIter: number;
  readonly jBleed: number;
  readonly tau = new Map<JointClass, number>();
  /** Ridge sds of the variance components (relative to the photo's white level). */
  readonly ridgeSd = new Map<string, number>();
  readonly estimateRidge: boolean;
  steps = 0;
  passes = 0;
  private readonly nRidge: number;
  private readonly ridgeAt: number[] = [];

  constructor(model0: ModelV2, layout: Layout, opts: JointOptions) {
    this.model0 = model0;
    this.layout = layout;
    this.win = opts.windows;
    this.loss = opts.loss ?? JOINT_DEFAULT_LOSS;
    this.innerIter = opts.innerIter ?? 4;
    this.n = layout.defs.length;
    this.estimateRidge =
      opts.estimateRidge ?? !!(opts.fieldSpline || opts.discrepancy);
    this.ridgeSd.set('spline', opts.splineSd0 ?? 0.1);
    this.ridgeSd.set('disc', opts.discrepancy ?? 0.03);
    this.jBleed = layout.index.get('bleed') ?? -1;
    const idx = new Map<string, number>();
    for (const w of this.win) {
      const key = JSON.stringify([w.recipe, w.geometry]);
      let i = idx.get(key);
      if (i === undefined) {
        i = this.preds.length;
        idx.set(key, i);
        this.preds.push({
          key,
          recipe: w.recipe,
          geometry: w.geometry,
          lambert: geomHasLambert(w.geometry),
        });
      }
      this.predOf.push(i);
      if (!this.tau.has(w.cls)) this.tau.set(w.cls, opts.tau0 ?? 0.02);
    }
    // the absolute-level anchor: a W pin on a wall of the front photo, else the first W pin
    const ws0 = this.win
      .map((w, i) => ({ w, i }))
      .filter((q) => q.w.role === 'W');
    const anchor =
      (ws0.find((q) => q.w.photo === 'F' && q.w.orient === 'wall') ?? ws0[0])
        ?.i ?? -1;
    this.anchor = anchor >= 0 ? this.predOf[anchor] : -1;
    // photo groups
    const byKey = new Map<string, number[]>();
    this.win.forEach((w, i) =>
      byKey.set(w.photoKey, [...(byKey.get(w.photoKey) ?? []), i]),
    );
    let ridge = 0;
    for (const [key, ids] of byKey) {
      const ws = ids.map((i) => this.win[i]);
      const photo = ws[0].photo === 'B' ? 'T' : ws[0].photo;
      const rowPiece = !ws.some((w) => w.feature.startsWith('wedge'));
      const cols: {
        kind: ColumnKind;
        sd: number;
        name: string;
        f: (w: JointWindow) => number;
        tag?: string;
      }[] = [];
      const nseg = opts.fieldSpline
        ? (opts.fieldSpline.nseg ?? (rowPiece ? 16 : 8))
        : 0;
      const Zmap = nseg ? randomEffectMap(nseg + 3) : undefined;
      const zcache = new Map<JointWindow, Float64Array>();
      const zcol = (w: JointWindow): Float64Array => {
        let c = zcache.get(w);
        if (!c) zcache.set(w, (c = splineRandomColumns(w.u, nseg, Zmap!)));
        return c;
      };
      for (const g of [...new Set(ws.map((w) => w.group))].sort()) {
        if (nseg)
          for (let j = 0; j < nseg + 1; j++)
            cols.push({
              kind: 'field',
              sd: this.ridgeSd.get('spline')!,
              name: `spline${g}.${j}`,
              tag: 'spline',
              f: (w) => (w.group === g ? zcol(w)[j] : 0),
            });
        for (const t of termsOf(photo, rowPiece, g)) {
          if (nseg && t === 'uu') continue;
          const f = (w: JointWindow) => (w.group === g ? termValue(t, w) : 0);
          cols.push({
            kind: 'field',
            sd: t === '1' ? SD.fieldConst : SD.fieldShape,
            name: `field${g}.${t}`,
            f,
          });
          // sheen is a reflectance added to R, so the light field multiplies it too: F (R + s) = F R + F s. Its
          // column carries the field's own shape (a free coefficient per term, the ridge keeps it a small offset)
          cols.push({
            kind: 'sheen',
            sd: t === '1' ? SD.sheen : SD.sheenShape,
            name: `sheen${g}.${t}`,
            f,
          });
        }
      }
      if (opts.discrepancy)
        for (const cls of [...new Set(ws.map((w) => w.cls))].sort())
          cols.push({
            kind: 'field',
            sd: this.ridgeSd.get('disc')!,
            name: `disc.${cls}`,
            tag: 'disc',
            f: (w) => (w.cls === cls ? 1 : 0),
          });
      cols.push({ kind: 'black', sd: SD.black, name: 'black', f: () => 1 });
      const p = cols.length;
      const phi = new Float64Array(ws.length * p);
      ws.forEach((w, k) => cols.forEach((c, b) => (phi[k * p + b] = c.f(w))));
      const whites = ws.filter((w) => w.role === 'W');
      const ref = whites.length ? whites : ws;
      const scale = [0, 1, 2].map(
        (c) => median(ref.map((w) => w.raw[c])) / WHITE_LEVEL,
      ) as [number, number, number];
      this.groups.push({
        key,
        idx: ids,
        names: cols.map((c) => c.name),
        scale,
        tags: cols.map((c) => c.tag ?? ''),
        basis: {
          nw: ws.length,
          p,
          kind: cols.map((c) => c.kind),
          phi,
          sd: cols.map((c) => c.sd),
        },
      });
      this.ridgeAt.push(ridge);
      ridge += 3 * p;
    }
    this.nRidge = ridge;
    this.m = 3 * this.win.length + ridge + this.n + (this.anchor >= 0 ? 1 : 0);
    const r0 = 3 * this.win.length + ridge;
    this.priorRows = [r0, r0 + this.n];
  }

  /** Total sd of every window and channel at the current model-error scales. */
  private sigmaOf(w: JointWindow, c: number, scale: number): number {
    const y = w.raw[c];
    const stat = Math.max(w.statRel * y, ABS_FLOOR);
    const tau = this.tau.get(w.cls) ?? 0.02;
    return Math.hypot(stat, tau * Math.max(y, REL_DARK * scale));
  }

  *evaluate(
    x: Float64Array,
    photons: number,
    seedOffset: number,
    grad: boolean,
    diagnose = false,
  ): Generator<EvalRequest, JointEvaluated, EvalItemResult[]> {
    const { layout, n } = this;
    const nW = this.win.length;
    const model = modelAt(this.model0, layout, x);
    const paperDef = layout.index.get('paper');
    const paper =
      paperDef === undefined
        ? 0.9
        : natural(layout.defs[paperDef], x[paperDef]);
    const items: EvalItem[] = this.preds.map((p) => ({
      recipe: p.recipe,
      geometry: p.lambert
        ? {
            ...p.geometry,
            backing: withPaper(p.geometry.backing, paper),
            ...(p.geometry.window && 'xEdge' in p.geometry.window
              ? {
                  window: {
                    ...p.geometry.window,
                    left: withPaper(p.geometry.window.left, paper),
                    right: withPaper(p.geometry.window.right, paper),
                  },
                }
              : {}),
          }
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
    const beta =
      this.jBleed >= 0 ? natural(layout.defs[this.jBleed], x[this.jBleed]) : 0;

    // d R_pred,c / d u_j for every prediction (3 x n), from the kernel's tallies
    const dRp: Float64Array[] = [];
    if (grad)
      for (const r of res) {
        const g = new Float64Array(3 * n);
        for (let j = 0; j < n; j++) {
          const d = layout.defs[j];
          const dn = dNatural(d, x[j]);
          for (let c = 0; c < 3; c++) {
            const t = r.grad?.[c];
            if (!t) continue;
            let v = 0;
            switch (d.kind) {
              case 'mut':
              case 'alb':
                v = d.channel === c ? (t[d.gradKey] ?? 0) * dn : 0;
                break;
              case 'g':
              case 'ri':
              case 'rback':
              case 'black':
              case 'general':
                v = (t[d.gradKey] ?? 0) * dn;
                break;
              case 'paper':
                v = (t.lambert ?? 0) * dn;
                break;
            }
            g[c * n + j] = v;
          }
        }
        dRp.push(g);
      }
    // effective reflectance of every window: the W pins lose a share to their dark neighbours (bleed)
    const R = new Float64Array(3 * nW);
    const dRw = grad ? new Float64Array(3 * nW * n) : undefined;
    const sig = new Float64Array(3 * nW);
    for (let i = 0; i < nW; i++) {
      const w = this.win[i];
      const pi = this.predOf[i];
      const bleeds = w.role === 'W' && w.dark && this.jBleed >= 0;
      for (let c = 0; c < 3; c++) {
        const f = bleeds ? 1 - beta * w.dark![c] : 1;
        R[3 * i + c] = values[pi][c] * f;
        if (dRw) {
          for (let j = 0; j < n; j++)
            dRw[(3 * i + c) * n + j] = dRp[pi][c * n + j] * f;
          if (bleeds && this.jBleed >= 0)
            dRw[(3 * i + c) * n + this.jBleed] = -values[pi][c] * w.dark![c];
        }
      }
    }
    const grp = this.groups;
    for (const g of grp)
      g.idx.forEach((i) => {
        const w = this.win[i];
        for (let c = 0; c < 3; c++)
          sig[3 * i + c] = this.sigmaOf(w, c, g.scale[c]);
      });

    // inner IRLS: the Student-t weights of the windows at the projected solution
    const wt = new Float64Array(nW).fill(1);
    const y = new Float64Array(3 * nW);
    for (let i = 0; i < nW; i++)
      for (let c = 0; c < 3; c++) y[3 * i + c] = this.win[i].raw[c];
    const solveAll = (wantJ: boolean, dg: boolean) =>
      grp.map((g) => {
        const nw = g.basis.nw;
        const sub = (a: Float64Array, per: number) => {
          const o = new Float64Array(nw * per);
          g.idx.forEach((i, k) => {
            for (let q = 0; q < per; q++) o[k * per + q] = a[i * per + q];
          });
          return o;
        };
        return vpSolve(
          {
            basis: g.basis,
            scale: g.scale,
            R: sub(R, 3),
            y: sub(y, 3),
            sigma: sub(sig, 3),
            w: Float64Array.from(g.idx, (i) => wt[i]),
            ...(wantJ && dRw
              ? {
                  dR: (() => {
                    const o = new Float64Array(nw * 3 * n);
                    g.idx.forEach((i, k) =>
                      o.set(
                        dRw.subarray(3 * i * n, (3 * i + 3) * n),
                        k * 3 * n,
                      ),
                    );
                    return o;
                  })(),
                }
              : {}),
            n,
          },
          wantJ,
          dg,
        );
      });
    for (let it = 0; it < this.innerIter && this.loss.kind !== 'none'; it++) {
      const out = solveAll(false, false);
      out.forEach((o, gi) =>
        grp[gi].idx.forEach((i, k) => {
          const m2 =
            o.res[3 * k] ** 2 + o.res[3 * k + 1] ** 2 + o.res[3 * k + 2] ** 2;
          wt[i] = irlsWeight(this.loss, m2);
        }),
      );
    }
    const outs = solveAll(grad, diagnose);

    // assemble
    const r = new Float64Array(this.m);
    const J = new Float64Array(grad ? this.m * n : 0);
    const rowVar = grad ? new Float64Array(this.m) : undefined;
    // the Monte Carlo error of a prediction (and channel) is one draw shared by every row that uses it
    const mcRow: number[] = [];
    const mcGroup: number[] = [];
    const mcFac: number[] = [];
    const clusterPred = new Int32Array(this.m).fill(-1);
    const clusterView = new Int32Array(this.m).fill(-1);
    const viewIds = new Map<string, number>();
    const dE00: number[] = new Array(nW).fill(0);
    const dE76: number[] = new Array(nW).fill(0);
    let rho = 0;
    const stats = new Map<JointClass, { q: number; s: number; n: number }>();
    const eig: JointDiag['eig'] = {};
    const nuisance: Record<string, number> = {};
    const ridgeStats = new Map<string, { s: number; n: number }>();
    const fieldAll = new Float64Array(3 * nW);
    const addAll = new Float64Array(3 * nW);
    outs.forEach((o, gi) => {
      const g = grp[gi];
      const p = g.basis.p;
      g.idx.forEach((i, k) => {
        const w = this.win[i];
        const sw = Math.sqrt(wt[i]);
        const view = w.photoKey.replace(/\.\d+$/, '');
        if (!viewIds.has(view)) viewIds.set(view, viewIds.size);
        for (let c = 0; c < 3; c++) {
          clusterPred[3 * i + c] = this.predOf[i];
          clusterView[3 * i + c] = viewIds.get(view)!;
        }
        for (let c = 0; c < 3; c++) {
          fieldAll[3 * i + c] = o.field[3 * k + c];
          addAll[3 * i + c] = o.add[3 * k + c];
        }
        let m2 = 0;
        let q = 0;
        let s = 0;
        for (let c = 0; c < 3; c++) {
          const rr = o.rw[3 * k + c];
          r[3 * i + c] = rr;
          m2 += o.res[3 * k + c] ** 2;
          const floor = Math.max(w.raw[c], REL_DARK * g.scale[c]);
          const lev = Math.min(0.9, o.lev[3 * k + c]);
          q +=
            (o.res[3 * k + c] * sig[3 * i + c]) ** 2 / (1 - lev) / floor ** 2;
          s += (Math.max(w.statRel * w.raw[c], ABS_FLOOR) / floor) ** 2;
          if (grad) {
            for (let j = 0; j < n; j++)
              J[(3 * i + c) * n + j] = o.Jdata![(3 * k + c) * n + j];
            const pi = this.predOf[i];
            // Monte Carlo variance of the row from the kernel variance of its prediction (diagonal approximation)
            const fac = (sw / sig[3 * i + c]) * o.field[3 * k + c];
            const f2 =
              w.role === 'W' && w.dark && this.jBleed >= 0
                ? (1 - beta * w.dark[c]) ** 2
                : 1;
            rowVar![3 * i + c] = fac * fac * f2 * res[pi].variance[c];
            mcRow.push(3 * i + c);
            mcGroup.push(3 * pi + c);
            mcFac.push(fac * Math.sqrt(f2));
          }
        }
        rho += robustRho(this.loss, m2);
        const u =
          this.loss.kind === 'student'
            ? (this.loss.nu + 3) / (this.loss.nu + m2)
            : wt[i];
        const st = stats.get(w.cls) ?? { q: 0, s: 0, n: 0 };
        st.q += (u * q) / 3;
        st.s += s / 3;
        st.n++;
        stats.set(w.cls, st);
        // diagnostic colours: the field- and offset-corrected reading against the prediction
        const pred: RGB = [0, 1, 2].map((c) =>
          Math.max(R[3 * i + c], 1e-4),
        ) as RGB;
        const meas: RGB = [0, 1, 2].map((c) => {
          const f = o.field[3 * k + c];
          return f > 1e-6
            ? Math.max((w.raw[c] - o.add[3 * k + c]) / f, 1e-4)
            : pred[c];
        }) as RGB;
        const lp = linToLab(pred),
          lm = linToLab(meas);
        dE76[i] = Math.hypot(lp[0] - lm[0], lp[1] - lm[1], lp[2] - lm[2]);
        dE00[i] = deltaE00(lp, lm);
      });
      const base = 3 * nW + this.ridgeAt[gi];
      for (let q = 0; q < 3 * p; q++) {
        r[base + q] = o.rRidge[q];
        if (grad)
          for (let j = 0; j < n; j++)
            J[(base + q) * n + j] = o.Jridge![q * n + j];
      }
      g.tags.forEach((tag, b) => {
        if (!tag) return;
        const st = ridgeStats.get(tag) ?? { s: 0, n: 0 };
        for (let c = 0; c < 3; c++) {
          st.s += (o.nu[c * p + b] ** 2 + o.gdiag[c * p + b]) / g.scale[c] ** 2;
          st.n++;
        }
        ridgeStats.set(tag, st);
      });
      if (o.eigAll) eig[g.key] = { all: o.eigAll, noSheen: o.eigNoSheen! };
      // nuisance record (channel 1 coefficients in raw units, and the white scale)
      for (let c = 0; c < 3; c++)
        g.names.forEach(
          (nm, b) => (nuisance[`${nm}:${g.key}:${c}`] = o.nu[c * p + b]),
        );
    });
    // priors on the optics (and the bleed coefficient)
    let at = 3 * nW + this.nRidge;
    for (let j = 0; j < n; j++, at++) {
      const t = priorTerm(layout.defs[j], x[j]);
      r[at] = t.r;
      if (grad) J[at * n + j] = t.dr;
    }
    if (this.anchor >= 0) {
      const v = values[this.anchor];
      r[at] = ((v[0] + v[1] + v[2]) / 3 - WHITE_LEVEL) / 0.03;
      if (grad) {
        for (let j = 0; j < n; j++) {
          let a = 0;
          for (let c = 0; c < 3; c++) a += dRp[this.anchor][c * n + j];
          J[at * n + j] = a / 3 / 0.03;
        }
        for (let c = 0; c < 3; c++) {
          rowVar![at] += (1 / 3 / 0.03) ** 2 * res[this.anchor].variance[c];
          mcRow.push(at);
          mcGroup.push(3 * this.anchor + c);
          mcFac.push(1 / 3 / 0.03);
        }
      }
    }
    // the robust objective of the windows plus the squared ridge, prior and anchor rows
    let other = 0;
    for (let i = 3 * nW; i < r.length; i++) other += r[i] * r[i];
    return {
      r,
      J,
      cost: 0.5 * (rho + other),
      ...(rowVar
        ? {
            rowVar,
            mc: {
              row: Int32Array.from(mcRow),
              group: Int32Array.from(mcGroup),
              fac: Float64Array.from(mcFac),
              var: Float64Array.from(
                res.flatMap((r) => [0, 1, 2].map((c) => r.variance[c])),
              ),
            } satisfies McTerms,
          }
        : {}),
      clusterPred,
      clusterView,
      values,
      dE00,
      dE76,
      steps,
      diag: {
        stats,
        weights: wt,
        field: fieldAll,
        add: addAll,
        eig,
        nuisance,
        ridge: ridgeStats,
        last: { R, y, sig, wt: Float64Array.from(wt) },
      },
    };
  }

  /** Set the ridge sds of the variance components (a finished fit's, for evaluating another model with them). */
  setRidge(sd: Record<string, number>) {
    for (const [tag, v] of Object.entries(sd)) {
      this.ridgeSd.set(tag, v);
      for (const g of this.groups)
        g.tags.forEach((t, b) => {
          if (t === tag) g.basis.sd[b] = v;
        });
    }
  }

  /**
   * The EM update of the ridge sds (variance components of the spline and discrepancy columns): sd^2 is the mean of
   * E[nu^2] = nu^2 + G_bb over the columns, in units of the photo's white level.
   */
  updateRidge(d: JointDiag): Record<string, number> {
    const out: Record<string, number> = {};
    const L = d.last;
    if (!this.estimateRidge) return out;
    const n = this.n;
    for (let it = 0; it < 200; it++) {
      const stats = new Map<string, { s: number; n: number }>();
      for (const g of this.groups) {
        const nw = g.basis.nw;
        const sub = (a: Float64Array, per: number) => {
          const o = new Float64Array(nw * per);
          g.idx.forEach((i, k) => {
            for (let q = 0; q < per; q++) o[k * per + q] = a[i * per + q];
          });
          return o;
        };
        const o = vpSolve(
          {
            basis: g.basis,
            scale: g.scale,
            R: sub(L.R, 3),
            y: sub(L.y, 3),
            sigma: sub(L.sig, 3),
            w: Float64Array.from(g.idx, (i) => L.wt[i]),
            n,
          },
          false,
          false,
        );
        const p = g.basis.p;
        g.tags.forEach((tag, b) => {
          if (!tag) return;
          const st = stats.get(tag) ?? { s: 0, n: 0 };
          for (let c = 0; c < 3; c++) {
            st.s +=
              (o.nu[c * p + b] ** 2 + o.gdiag[c * p + b]) / g.scale[c] ** 2;
            st.n++;
          }
          stats.set(tag, st);
        });
      }
      let change = 0;
      for (const [tag, st] of stats) {
        if (st.n < 3) continue;
        const sd = Math.min(2, Math.max(1e-3, Math.sqrt(st.s / st.n)));
        change = Math.max(change, Math.abs(sd - this.ridgeSd.get(tag)!) / sd);
        this.setRidge({ [tag]: sd });
        out[tag] = sd;
      }
      if (change < 1e-3) break;
    }
    return out;
  }

  /** The EM update of the model-error scales from the last evaluation's statistics. */
  updateTau(d: JointDiag): Record<string, number> {
    this.updateRidge(d);
    const out: Record<string, number> = {};
    for (const [cls, st] of d.stats) {
      if (st.n < 4) continue;
      const t2 = st.q / st.n - st.s / st.n;
      const t = Math.min(
        TAU_MAX,
        Math.max(TAU_MIN, Math.sqrt(Math.max(0, t2))),
      );
      this.tau.set(cls, t);
      out[cls] = t;
    }
    return out;
  }
}

const NON_JOINT = new Set(['gamma', 'gain', 'offset', 'sheen']);

/**
 * The parameter layout of a joint fit: the optics of the usual layout, no per-photo gamma, gain, offset or sheen
 * parameters (they are eliminated by projection), and the bleed coefficient of the white pins as one extra parameter.
 */
export function jointLayout(
  model0: ModelV2,
  opts: Pick<FitV2Options, 'free' | 'fitG' | 'interior' | 'general'> & {
    blackModel: 'patch' | 'physical';
  },
  joint: JointOptions,
): Layout {
  const pseudo = joint.windows.map((w) =>
    ({
      photo: w.photo,
      piece: w.piece,
      geometry: w.geometry,
      orient: w.orient,
      recipe: w.recipe,
      ref: null,
    }) as unknown as ObservationV2,
  );
  const l = buildLayout(model0, pseudo, opts);
  const defs: ParamDef[] = l.defs.filter((d) => !NON_JOINT.has(d.kind));
  if (joint.bleed !== false && joint.windows.some((w) => w.dark))
    defs.push({
      key: 'bleed',
      kind: 'bleed',
      channel: -1,
      transform: 'id',
      lo: 0,
      hi: 1,
      scale: 1,
      ulo: 0,
      uhi: 0.3,
      prior: { space: 'nat', mean: BLEED_MEAN, sd: BLEED_SD },
      u0: BLEED_MEAN,
      gradKey: '',
    });
  return {
    ...l,
    defs,
    index: new Map(defs.map((d, i) => [d.key, i])),
    warnings: l.warnings.filter((w) => !w.startsWith('Without RAW')),
  };
}
