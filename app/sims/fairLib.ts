// v2 fair test, Stage 1 (project/research/v2-fair-test-plan.md, sections 3 and 12): the full-data fits of the fitting
// setups R0, J, T-a, T-c and T-c+S on the 161 scored windows of the 6 folds plus their reference windows. IN-SAMPLE:
// a diagnostic (parameters, identifiability, the common scorer in-sample), never a selection result.
//
// Common to every setup: mirror interior with rback free, mut (5 x 3) and albedo (5 x 3) free (no albedo inversion),
// shared deposit d >= 0, ri derived from n = 1.46 (not fitted), deterministic route (adding-doubling, the cell solver;
// mirror walls through adding-doubling, `forceAd`), the P3-corrected readings of the stage 0 manifest.
//
//   R0   v1 footing: P1 rows one-point 0.85 y / y_W, wedge and V two-point with the model's own K and W; no field.
//   T-a  stage 1 from the W references (grey field shape), stage 2 two-point with the model's own K and W (K albedo free).
//   T-c  stage 1 as T-a; stage 2 one-point ratio y / y_Wref against R / R_Wref(optics), K windows are ordinary data.
//   T-c+S  T-c with the external (Fresnel, Saunderson) surface reflection s(n, view angle) on every prediction:
//        R_total = s + (1 - s) R_kernel (the kernel injects photons inside the face: no entry loss, no external term).
//   J    the joint photometric likelihood of fitv2/joint.ts as shipped (engine `fitV2Sync`).
//
// Stage-2 objective of R0, T-*: mean over the six folds of the fold mean dE00 (windows of a fold equal weight), minimised by
// Levenberg-Marquardt on the residuals sqrt(W_i d_i) (so |r|^2 is the objective; the Gauss-Newton matrix of the L1 loss), with
// bounds and a negligible ridge for the directions the data do not determine (numerical stability only).
import { readFileSync } from 'node:fs';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import { WHITE_LEVEL } from '../src/lib/filaments';
import { blackVWindows } from '../src/lib/calibration/blackV/plan';
import type { JointWindow } from '../src/lib/calibration/v3/types';
import {
  activeSet,
  gradient,
  normalMatrix,
  solveSPD,
  type LmEval,
} from '../src/lib/calibration/fitv2/lm';
import {
  adPredictGrad,
  cellPredictGrad,
  CELL_FAST,
  routeOf,
} from '../src/lib/lightmodel/v2/hybrid';
import type {
  GradTally,
  ModelV2,
  ObsGeometry,
  RecipeRef,
} from '../src/lib/lightmodel/v2/types';
import { shippedV2 } from './plateALib';
import { jointWindows, loadV, p1Items, top1d } from './globalRefitLib';
import { solo, wallGeom } from './likeForLikeLib';

export const FOLDS = ['P1r1', 'P1r2', 'P1r3', 'WDG', 'V1', 'V2'] as const;
export const W0 = WHITE_LEVEL; // 0.85
export const K0 = 0.03 * W0; // 0.0255
const WEDGE_NAMES = ['Cyan', 'Magenta', 'Yellow', 'Black', 'White'];

// ---- optics of the surface: Fresnel at n, ri from n (Saunderson) -------------------------------------------------------
export const N_PLA = 1.46;
/** Unpolarised Fresnel reflectance of a smooth dielectric of index n at incidence thetaDeg. */
export function fresnel(n: number, thetaDeg: number): number {
  const ci = Math.cos((thetaDeg * Math.PI) / 180);
  const st = Math.sin((thetaDeg * Math.PI) / 180) / n;
  const ct = Math.sqrt(1 - st * st);
  const rs = ((ci - n * ct) / (ci + n * ct)) ** 2;
  const rp = ((n * ci - ct) / (n * ci + ct)) ** 2;
  return (rs + rp) / 2;
}
/** Hemispherical (cosine-weighted) external reflectance. */
export function fresnelHemi(n: number): number {
  const N = 20000;
  let s = 0;
  for (let i = 0; i < N; i++) {
    const th = ((i + 0.5) / N) * (Math.PI / 2);
    s += fresnel(n, (th * 180) / Math.PI) * 2 * Math.sin(th) * Math.cos(th);
  }
  return s * (Math.PI / 2 / N);
}
/** Saunderson's diffuse internal reflectance r_i = 1 - (1 - r_e) / n^2. */
export const riOf = (n: number) => 1 - (1 - fresnelHemi(n)) / (n * n);
/**
 * View angle (degrees from the surface normal) of each photo. The registered views of the V prints and the P1 and wedge
 * photos are shot at normal to about 20 degrees, where the Fresnel reflectance is flat (0.0350 at 0 and 20 degrees,
 * n 1.46); no per-photo angle is recorded, so every photo takes 0.
 */
export const VIEW_DEG = (_photoKey: string): number => 0;

// ---- data --------------------------------------------------------------------------------------------------------------
export interface FWin {
  id: string;
  fold: number; // index into FOLDS
  photoKey: string; // one photometric group (a photo, or a row of P1)
  role: 'sample' | 'K' | 'W';
  y: RGB; // linear reading, P3-corrected for the JPEG sets
  u: number;
  recipe: RecipeRef;
  geometry: ObsGeometry;
  kind: string; // reference kind for the field fit
  refW: number; // index of the W reference window (-1 none)
  refK: number; // index of the K reference window (-1 none)
  tile?: string; // wedge tile id (shared by the 3 photos)
  jw: JointWindow;
}
export interface FData {
  wins: FWin[];
  /** Wedge photo 1 paper cells (JPEG, p3-corrected linear) for the paper anchor (c). */
  paperP1: RGB[];
}

export function buildData(root: string): FData {
  const man = JSON.parse(
    readFileSync(
      `${root}/project/research/v2-fair-test/stage0/manifest.json`,
      'utf8',
    ),
  ) as {
    folds: Record<
      string,
      { windows: { id: string; role: string; p3_lin: RGB }[] }
    >;
  };
  const wins: FWin[] = [];
  const mkJw = (o: Partial<JointWindow> & Pick<JointWindow, 'id'>) =>
    ({
      photoKey: 'x',
      photo: 'F',
      piece: 0,
      frame: 0,
      feature: 'wall',
      role: 'sample',
      recipe: solo(0),
      geometry: top1d(5, 0),
      orient: 'wall',
      cls: 'wall',
      group: 0,
      u: 0,
      z: 5,
      raw: [0, 0, 0],
      statRel: 0.01,
      n: 100,
      clipFrac: 0,
      crushFrac: 0,
      ...o,
    }) as JointWindow;

  // ---- P1: IMG_2751 (three rows, each its own photometric group with its own W nub)
  const { items } = p1Items();
  const itemOf = new Map(items.map((it) => [it.key, it]));
  const pure: Record<string, number> = { r1_1: 0, r1_2: 1, r1_3: 2, r1_4: 3 };
  const wnub: Record<string, boolean> = {
    r1_5: true,
    r2_13: true,
    r3_13: true,
  };
  for (const [fi, fold] of (['P1r1', 'P1r2', 'P1r3'] as const).entries()) {
    for (const w of man.folds[fold].windows) {
      const key = w.id.slice(3);
      const row = Number(key[1]);
      const col = Number(key.split('_')[1]);
      let recipe: RecipeRef;
      let geometry: ObsGeometry;
      if (key in pure) {
        recipe = solo(pure[key]);
        geometry = wallGeom(recipe, 1.2, -1, 'mirror');
      } else if (wnub[key]) {
        recipe = solo(4);
        geometry = wallGeom(recipe, 1.2, -1, 'mirror');
      } else {
        const it = itemOf.get(key)!;
        recipe = { comps: it.comps, ratios: it.ratios };
        geometry = wallGeom(recipe, it.depth, it.core, 'mirror');
      }
      const role = (
        key === 'r1_4' ? 'K' : wnub[key] ? 'W' : 'sample'
      ) as FWin['role'];
      const jw = mkJw({
        id: w.id,
        photoKey: `F${row + 1}.0`,
        photo: 'F',
        piece: row + 1,
        feature: role === 'sample' ? 'wall' : 'pinMid',
        role,
        recipe,
        geometry,
        cls: role === 'sample' ? 'wall' : role === 'K' ? 'pinK' : 'pinW',
        u: (col - 7) / 6,
        raw: w.p3_lin,
      });
      wins.push({
        id: w.id,
        fold: fi,
        photoKey: `P1r${row}`,
        role,
        y: w.p3_lin,
        u: 0,
        recipe,
        geometry,
        kind: 'P1',
        refW: -1,
        refK: -1,
        jw,
      });
    }
  }

  // ---- WDG: Dec 3 wedge, three photos (IMG_2785 to 2787), top-down tiles over the K and W halves
  for (const w of man.folds.WDG.windows) {
    const [, pk, name, a, b] = w.id.split(':');
    const f = WEDGE_NAMES.indexOf(name);
    const pi = Number(pk.slice(1)) - 1;
    const isRef = a === 'bareK' || a === 'bareW';
    const half = (isRef ? a.slice(4) : b) as 'K' | 'W';
    const t = isRef ? 0 : Number(a);
    const slot = half === 'K' ? 4 : 5;
    const recipe = isRef ? solo(slot - 1) : solo(f);
    const geometry = top1d(slot, t);
    const role = (isRef ? half : 'sample') as FWin['role'];
    const u = (f - 2) / 2;
    const jw = mkJw({
      id: `B:${name}:${isRef ? a : `${t}:${half}`}`,
      photoKey: `B${pi}.0`,
      photo: 'B',
      piece: pi,
      feature: isRef ? 'pinTop' : half === 'K' ? 'wedgeK' : 'wedgeW',
      role,
      recipe,
      geometry,
      orient: 'top',
      cls: role === 'sample' ? 'wedge' : role === 'K' ? 'pinK' : 'pinW',
      u,
      z: 0,
      raw: w.p3_lin,
    });
    wins.push({
      id: w.id,
      fold: 3,
      photoKey: `WDG:${pk}`,
      role,
      y: w.p3_lin,
      u,
      recipe,
      geometry,
      kind: 'wedgeBare',
      refW: -1,
      refK: -1,
      tile: isRef ? undefined : `${name}:${t}:${half}`,
      jw,
    });
  }

  // ---- V1 and V2: RAW readings, windows of the joint set (V2 face frame dropped as in the fits before)
  const vsets = loadV(root);
  const vw = blackVWindows(vsets.plan);
  const vById = new Map(vw.map((w) => [`${w.piece}|${w.id}`, w] as const));
  const vJoint = jointWindows(root, vsets, false);
  const vFirst = wins.length;
  for (const jw of vJoint) {
    wins.push({
      id: `V${jw.piece + 1}:${jw.photo}:${jw.id}`,
      fold: jw.piece === 0 ? 4 : 5,
      photoKey: `V${jw.piece + 1}:${jw.photo}`,
      role: jw.role,
      y: jw.raw,
      u: jw.u,
      recipe: jw.recipe,
      geometry: jw.geometry,
      kind: jw.feature,
      refW: -1,
      refK: -1,
      jw,
    });
  }
  // sanity: the manifest holds the same V windows
  const nMan = man.folds.V1.windows.length + man.folds.V2.windows.length;
  if (nMan !== wins.length - vFirst)
    throw new Error(`V windows ${wins.length - vFirst} vs manifest ${nMan}`);

  // ---- references of every window
  const idx = new Map(wins.map((w, i) => [w.id, i]));
  const nearestW = (i: number): number => {
    const w = wins[i];
    let best = -1;
    let bd = Infinity;
    wins.forEach((c, j) => {
      if (j === i || c.role !== 'W' || c.photoKey !== w.photoKey) return;
      if (c.kind !== w.kind) return;
      const d = Math.abs(c.u - w.u);
      if (d < bd) {
        bd = d;
        best = j;
      }
    });
    return best;
  };
  wins.forEach((w, i) => {
    if (w.fold <= 2) {
      const row = w.fold + 1;
      w.refW = idx.get(
        `P1:${{ 1: 'r1_5', 2: 'r2_13', 3: 'r3_13' }[row as 1 | 2 | 3]}`,
      )!;
      w.refK = idx.get('P1:r1_4')!;
    } else if (w.fold === 3) {
      const [, pk, name] = w.id.split(':');
      w.refW = idx.get(`WDG:${pk}:${name}:bareW`)!;
      w.refK = idx.get(`WDG:${pk}:${name}:bareK`)!;
    } else {
      const piece = w.fold - 4;
      const vwin = vById.get(`${piece}|${w.id.split(':').slice(2).join(':')}`);
      if (vwin?.refs) {
        w.refK = idx.get(`V${piece + 1}:${vwin.photo}:${vwin.refs.k}`) ?? -1;
        w.refW = idx.get(`V${piece + 1}:${vwin.photo}:${vwin.refs.w}`) ?? -1;
      } else {
        w.refW = w.role === 'W' ? -1 : nearestW(i);
      }
    }
  });
  const miss = wins.filter(
    (w) =>
      w.role !== 'W' && (w.refW < 0 || (w.role === 'sample' && w.refK < 0)),
  );
  if (miss.length)
    throw new Error(`windows without references: ${miss.map((w) => w.id)}`);

  // wedge photo 1 paper cells (stored JPEG p30 statistic, p3-corrected like the other wedge values)
  const WL = JSON.parse(
    readFileSync(
      `${root}/project/research/joint-fit/results/wedge_lin.json`,
      'utf8',
    ),
  ) as { p1_paper: RGB[] };
  const paperP1 = WL.p1_paper.map(p3Lin);
  return { wins, paperP1 };
}

// ---- Display P3 -> linear sRGB (as stage 0: CSS Color 4 matrices, product at full precision) ----------------------------
const P3_TO_XYZ = [
  [0.4865709486482162, 0.26566769316909306, 0.1982172852343625],
  [0.2289745640697488, 0.6917385218365064, 0.079286914093745],
  [0.0, 0.04511338185890264, 1.043944368900976],
];
const XYZ_TO_SRGB = [
  [3.2409699419045226, -1.537383177570094, -0.4986107602930034],
  [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559],
  [0.05563007969699366, -0.20397695888897652, 1.0569715142428786],
];
const P3M = XYZ_TO_SRGB.map((r) =>
  P3_TO_XYZ[0].map((_, j) => r.reduce((s, x, k) => s + x * P3_TO_XYZ[k][j], 0)),
);
export const p3Lin = (v: RGB): RGB =>
  P3M.map((r) =>
    Math.max(1e-6, r[0] * v[0] + r[1] * v[1] + r[2] * v[2]),
  ) as RGB;

// ---- stage 1 of the T variants: grey light field shape from the W references only --------------------------------------
export interface FieldFit {
  a: number;
  b: number;
  terms: number;
}
/** F(u) = exp(a u + b u^2) per photometric group: terms = min(2, distinct W positions - 1), intercept per reference kind. */
export function fitFields(wins: FWin[]): Map<string, FieldFit> {
  const out = new Map<string, FieldFit>();
  for (const key of new Set(wins.map((w) => w.photoKey))) {
    const ws = wins.filter((w) => w.photoKey === key && w.role === 'W');
    const nd = new Set(ws.map((w) => w.u.toFixed(6))).size;
    const terms = Math.max(0, Math.min(2, nd - 1));
    if (terms === 0 || ws.length === 0) {
      out.set(key, { a: 0, b: 0, terms: 0 });
      continue;
    }
    const kinds = [...new Set(ws.map((w) => w.kind))];
    const n = kinds.length + terms;
    const A = new Float64Array(n * n);
    const rhs = new Float64Array(n);
    for (const w of ws) {
      const l = (Math.log(w.y[0]) + Math.log(w.y[1]) + Math.log(w.y[2])) / 3;
      const row = new Float64Array(n);
      row[kinds.indexOf(w.kind)] = 1;
      row[kinds.length] = w.u;
      if (terms === 2) row[kinds.length + 1] = w.u * w.u;
      for (let i = 0; i < n; i++) {
        rhs[i] += row[i] * l;
        for (let j = 0; j < n; j++) A[i * n + j] += row[i] * row[j];
      }
    }
    for (let i = 0; i < n; i++) A[i * n + i] += 1e-9;
    const x = solveDense(A, rhs, n);
    out.set(key, {
      a: x[kinds.length],
      b: terms === 2 ? x[kinds.length + 1] : 0,
      terms,
    });
  }
  return out;
}
function solveDense(A: Float64Array, b: Float64Array, n: number) {
  const M = Float64Array.from(A);
  const x = Float64Array.from(b);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++)
      if (Math.abs(M[r * n + c]) > Math.abs(M[p * n + c])) p = r;
    for (let k = 0; k < n; k++) {
      const t = M[c * n + k];
      M[c * n + k] = M[p * n + k];
      M[p * n + k] = t;
    }
    [x[c], x[p]] = [x[p], x[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r * n + c] / M[c * n + c];
      for (let k = c; k < n; k++) M[r * n + k] -= f * M[c * n + k];
      x[r] -= f * x[c];
    }
  }
  for (let r = n - 1; r >= 0; r--) {
    for (let k = r + 1; k < n; k++) x[r] -= M[r * n + k] * x[k];
    x[r] /= M[r * n + r];
  }
  return x;
}

// ---- parameters -------------------------------------------------------------------------------------------------------
export const NP = 32; // ln mut (15), logit alb (15), logit rback, d / 0.01
const IMUT = (f: number, c: number) => 3 * f + c;
const IALB = (f: number, c: number) => 15 + 3 * f + c;
const IRB = 30;
const IDEP = 31;
const RB_LO = 0.5;
const RB_HI = 0.99;
const D_SCALE = 0.01;
const D_MAX = 0.05;
const LOGIT_CLAMP = 9;
const sig = (u: number) => 1 / (1 + Math.exp(-u));
const logit = (a: number) => Math.log(a / (1 - a));
const clamp = (x: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, x));

export interface Optics {
  mut: RGB[];
  alb: RGB[];
  rback: number;
  deposit: number;
}

export const baseModel = (ri: number): ModelV2 => ({
  ...shippedV2(),
  dark: [],
  ri,
  interior: { kind: 'mirror', rback: 0.96 },
  blackModel: 'patch',
});
export const shippedOptics = (): Optics => {
  const m = shippedV2();
  return {
    mut: m.filaments.map((f) => [...f.mut] as RGB),
    alb: m.filaments.map((f) => [...f.alb] as RGB),
    rback: 0.96,
    deposit: 0.005,
  };
};
export const toTheta = (o: Optics): Float64Array => {
  const x = new Float64Array(NP);
  for (let f = 0; f < 5; f++)
    for (let c = 0; c < 3; c++) {
      x[IMUT(f, c)] = Math.log(o.mut[f][c]);
      x[IALB(f, c)] = logit(clamp(o.alb[f][c], 1e-4, 1 - 1e-5));
    }
  x[IRB] = logit((o.rback - RB_LO) / (RB_HI - RB_LO));
  x[IDEP] = o.deposit / D_SCALE;
  return x;
};
export const fromTheta = (x: ArrayLike<number>): Optics => ({
  mut: [0, 1, 2, 3, 4].map(
    (f) => [0, 1, 2].map((c) => Math.exp(x[IMUT(f, c)])) as RGB,
  ),
  alb: [0, 1, 2, 3, 4].map(
    (f) => [0, 1, 2].map((c) => sig(x[IALB(f, c)])) as RGB,
  ),
  rback: RB_LO + (RB_HI - RB_LO) * sig(x[IRB]),
  deposit: x[IDEP] * D_SCALE,
});
export const modelOf = (o: Optics, ri: number): ModelV2 => {
  const m = baseModel(ri);
  m.filaments = m.filaments.map((f, i) => ({
    ...f,
    mut: [...o.mut[i]] as RGB,
    alb: [...o.alb[i]] as RGB,
  }));
  m.interior = { kind: 'mirror', rback: o.rback };
  m.deposit = o.deposit;
  return m;
};
const lowerB = (): Float64Array => {
  const l = new Float64Array(NP);
  for (let j = 0; j < 15; j++) {
    l[j] = Math.log(0.05);
    l[15 + j] = -LOGIT_CLAMP;
  }
  l[IRB] = -LOGIT_CLAMP;
  l[IDEP] = 0;
  return l;
};
const upperB = (): Float64Array => {
  const h = new Float64Array(NP);
  for (let j = 0; j < 15; j++) {
    h[j] = Math.log(300);
    h[15 + j] = LOGIT_CLAMP;
  }
  h[IRB] = LOGIT_CLAMP;
  h[IDEP] = D_MAX / D_SCALE;
  return h;
};

/** The four starts of the plan: cold (mut 10), the v1 parameters, two seeded perturbations of them. */
export function startOptics(s: number): Optics {
  const v1 = shippedOptics();
  if (s === 0)
    return {
      mut: [0, 1, 2, 3, 4].map(() => [10, 10, 10] as RGB),
      alb: [0, 1, 2, 3, 4].map(() => [0.5, 0.5, 0.5] as RGB),
      rback: 0.9,
      deposit: 0.005,
    };
  if (s === 1) return v1;
  let a = (20261211 + 7919 * s) >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gauss = () =>
    Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  return {
    mut: v1.mut.map((m) => m.map((x) => x * Math.exp(0.3 * gauss())) as RGB),
    alb: v1.alb.map(
      (al) =>
        al.map((x) =>
          sig(logit(clamp(x, 1e-3, 1 - 1e-3)) + 0.5 * gauss()),
        ) as RGB,
    ),
    rback: clamp(0.96 + 0.02 * gauss(), 0.8, 0.985),
    deposit: 0.005 * Math.exp(0.5 * gauss()),
  };
}

// ---- prediction with gradients ---------------------------------------------------------------------------------------
interface UKey {
  recipe: RecipeRef;
  geometry: ObsGeometry;
  route: 'ad' | 'cell';
}
export interface UPred {
  v: RGB;
  /** d value_c / d theta_j, 3 x NP row-major (zeros when no gradient was asked). */
  g: Float64Array;
}
export class Predictor {
  keys: UKey[] = [];
  index = new Map<string, number>();
  private m0: ModelV2;
  constructor(ri: number) {
    this.m0 = baseModel(ri);
  }
  add(recipe: RecipeRef, geometry: ObsGeometry): number {
    const k = JSON.stringify([recipe, geometry]);
    let i = this.index.get(k);
    if (i === undefined) {
      const route = routeOf(
        this.m0,
        recipe,
        geometry,
        {},
        { cell: true, forceAd: true },
      );
      if (route !== 'ad' && route !== 'cell')
        throw new Error(`non-deterministic row (route ${route})`);
      i = this.keys.length;
      this.keys.push({ recipe, geometry, route });
      this.index.set(k, i);
    }
    return i;
  }
  routeCounts(): Record<string, number> {
    const c: Record<string, number> = {};
    for (const k of this.keys) c[k.route] = (c[k.route] ?? 0) + 1;
    return c;
  }
  eval(o: Optics, ri: number, grad: boolean): UPred[] {
    const m = modelOf(o, ri);
    return this.keys.map((k) => {
      const r =
        k.route === 'ad'
          ? adPredictGrad(m, k.recipe, k.geometry, {
              grad,
              general: { deposit: 'shared' },
              skip: { g: true, ri: true, lambert: true },
            })
          : cellPredictGrad(m, k.recipe, k.geometry, {
              grad,
              cell: CELL_FAST,
              general: { deposit: 'shared' },
            });
      const g = new Float64Array(3 * NP);
      if (grad && r.grad) {
        const dRb =
          (RB_HI - RB_LO) *
          sig(logit((o.rback - RB_LO) / (RB_HI - RB_LO))) *
          (1 - sig(logit((o.rback - RB_LO) / (RB_HI - RB_LO))));
        for (let c = 0; c < 3; c++) {
          const t: GradTally = r.grad[c];
          for (let f = 0; f < 5; f++) {
            g[c * NP + IMUT(f, c)] = (t[`mut:${f}`] ?? 0) * o.mut[f][c];
            const a = o.alb[f][c];
            g[c * NP + IALB(f, c)] = (t[`alb:${f}`] ?? 0) * a * (1 - a);
          }
          g[c * NP + IRB] = (t.rback ?? 0) * dRb;
          g[c * NP + IDEP] = (t.deposit ?? 0) * D_SCALE;
        }
      }
      return { v: r.value, g };
    });
  }
}

// ---- colour footing --------------------------------------------------------------------------------------------------
const lab = (v: RGB) => linToLab(v.map((x) => Math.max(x, 1e-6)) as RGB);
const de = (a: RGB, b: RGB) => deltaE00(lab(a), lab(b));

export type VariantId =
  'R0' | 'Ta' | 'Tc' | 'TcS' | 'Tc_b' | 'Tc_c' | 'TcS_b' | 'TcS_c';
export interface VariantSpec {
  field: boolean;
  /** 'v1': one-point on P1, two-point elsewhere; 'two': two-point everywhere; 'ratio': one-point ratio, K windows are data. */
  mode: 'v1' | 'two' | 'twoK' | 'ratio';
  saunderson: boolean;
  /** Anchor of the ratio form: none (level from the physics), 'abs' (compare against W0 q: 0.85 fixed), 'paper' (wedge p1 W top). */
  anchor: 'none' | 'abs' | 'paper';
}
export const SPECS: Record<string, VariantSpec> = {
  R0: { field: false, mode: 'v1', saunderson: false, anchor: 'abs' },
  // T-a: the two-point map for the samples; the K windows stay ordinary ratio data ("as T-c, plus the two-point map", plan section 3)
  Ta: { field: true, mode: 'twoK', saunderson: false, anchor: 'none' },
  // T-a read literally (two-point only, K and W references define the footing): degenerate, K = W optics give zero residual
  Ta_literal: { field: true, mode: 'two', saunderson: false, anchor: 'none' },
  Tc: { field: true, mode: 'ratio', saunderson: false, anchor: 'none' },
  TcS: { field: true, mode: 'ratio', saunderson: true, anchor: 'none' },
  Tc_b: { field: true, mode: 'ratio', saunderson: false, anchor: 'abs' },
  Tc_c: { field: true, mode: 'ratio', saunderson: false, anchor: 'paper' },
  TcS_b: { field: true, mode: 'ratio', saunderson: true, anchor: 'abs' },
  TcS_c: { field: true, mode: 'ratio', saunderson: true, anchor: 'paper' },
};
export const R_PAPER = 0.9;

interface Term {
  fold: number;
  w: number; // weight
  s: number;
  k: number;
  wr: number;
  /** measurement-side constants: q (ratio or two-point) or the absolute measured footing M. */
  q: RGB;
  type: 'abs1' | 'two' | 'ratio' | 'ratioAbs' | 'paper';
  win: number;
}

/** Footing difference of a term at predicted values (sample S, K ref Kp, W ref Wp): the dE00 and the footing pair. */
function termD(t: Term, S: RGB, Kp: RGB, Wp: RGB): number {
  const P: RGB = [0, 0, 0];
  const M: RGB = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    switch (t.type) {
      case 'abs1':
      case 'paper':
        P[c] = S[c];
        M[c] = t.q[c];
        break;
      case 'two':
        P[c] = S[c];
        M[c] = Kp[c] + t.q[c] * (Wp[c] - Kp[c]);
        break;
      case 'ratio':
        P[c] = (W0 * S[c]) / Wp[c];
        M[c] = W0 * t.q[c];
        break;
      case 'ratioAbs':
        P[c] = S[c];
        M[c] = W0 * t.q[c];
        break;
    }
  }
  return de(P, M);
}

export interface Objective {
  terms: Term[];
  spec: VariantSpec;
  pred: Predictor;
  ri: number;
  fields: Map<string, FieldFit>;
  /** Reading of each window after the field correction (or as it is). */
  yc: RGB[];
  sMap: Map<string, number>;
}

const EPS_D = 0.02;
const RIDGE = 1e-4;

export function buildObjective(
  data: FData,
  variant: VariantId,
  ri: number,
  hold = -1,
): Objective {
  const spec = SPECS[variant];
  const { wins } = data;
  const fields = spec.field ? fitFields(wins) : new Map<string, FieldFit>();
  const yc = wins.map((w) => {
    const f = fields.get(w.photoKey);
    if (!f || f.terms === 0) return w.y;
    const F = Math.exp(f.a * w.u + f.b * w.u * w.u);
    return w.y.map((x) => x / F) as RGB;
  });
  const pred = new Predictor(ri);
  const uOf = (i: number) => pred.add(wins[i].recipe, wins[i].geometry);
  const terms: Term[] = [];
  const kernelOf = (i: number): [number, number, number] => [
    uOf(i),
    wins[i].refK >= 0 ? uOf(wins[i].refK) : -1,
    wins[i].refW >= 0 ? uOf(wins[i].refW) : -1,
  ];
  wins.forEach((w, i) => {
    if (w.role === 'W') return;
    if (w.fold === hold) return; // Stage 2: nothing of the held-out fold trains (plan section 14, item 6)
    const [s, k, wr] = kernelOf(i);
    const y = yc[i];
    const yW = yc[w.refW];
    const yK = w.refK >= 0 ? yc[w.refK] : ([0, 0, 0] as RGB);
    const v1p1 = spec.mode === 'v1' && w.fold <= 2;
    if (spec.mode === 'ratio' || (spec.mode === 'twoK' && w.role === 'K')) {
      const q = y.map((x, c) => x / yW[c]) as RGB;
      terms.push({
        fold: w.fold,
        w: 0,
        s,
        k,
        wr,
        q,
        type: spec.anchor === 'abs' ? 'ratioAbs' : 'ratio',
        win: i,
      });
    } else if (w.role === 'sample' || (v1p1 && w.role === 'K')) {
      if (v1p1)
        terms.push({
          fold: w.fold,
          w: 0,
          s,
          k,
          wr,
          q: y.map((x, c) => (W0 * x) / yW[c]) as RGB,
          type: 'abs1',
          win: i,
        });
      else
        terms.push({
          fold: w.fold,
          w: 0,
          s,
          k,
          wr,
          q: y.map((x, c) => (x - yK[c]) / (yW[c] - yK[c])) as RGB,
          type: 'two',
          win: i,
        });
    }
  });
  // paper anchor (c): the W top of each wedge-p1 row against R_paper x (reading over paper cell mean)
  if (spec.anchor === 'paper') {
    const pm = [0, 1, 2].map(
      (c) => data.paperP1.reduce((a, p) => a + p[c], 0) / data.paperP1.length,
    );
    wins.forEach((w, i) => {
      if (w.photoKey !== 'WDG:p1' || w.role !== 'W' || w.fold === hold) return;
      const [s] = kernelOf(i);
      terms.push({
        fold: 3,
        w: 0,
        s,
        k: -1,
        wr: -1,
        q: w.y.map((x, c) => (R_PAPER * x) / pm[c]) as RGB,
        type: 'paper',
        win: i,
      });
    });
  }
  // fold-equal weights: objective = mean over folds of the fold mean
  const cnt = FOLDS.map((_, f) => terms.filter((t) => t.fold === f).length);
  const nF = FOLDS.length - (hold >= 0 ? 1 : 0);
  for (const t of terms) t.w = 1 / (nF * cnt[t.fold]);
  return { terms, spec, pred, ri, fields, yc, sMap: new Map() };
}

/** Saunderson surface term on a prediction: R_total = s + (1 - s) R (gradient scaled by 1 - s). */
function surface(ob: Objective, u: UPred[]): UPred[] {
  if (!ob.spec.saunderson) return u;
  const s = fresnel(N_PLA, VIEW_DEG(''));
  return u.map((p) => ({
    v: p.v.map((x) => s + (1 - s) * x) as RGB,
    g: p.g.map((x) => x * (1 - s)),
  }));
}

/** Residuals and Jacobian of the stage-2 objective at theta (LM form: |r|^2 = mean-fold-mean dE00, smoothed). */
export function evalObjective(
  ob: Objective,
  x: Float64Array,
  centre: Float64Array,
  grad = true,
): LmEval & { raw: number } {
  const o = fromTheta(x);
  const u = surface(ob, ob.pred.eval(o, ob.ri, grad));
  const nT = ob.terms.length;
  const m = nT + NP;
  const r = new Float64Array(m);
  const J = new Float64Array(m * NP);
  let raw = 0;
  const zero: RGB = [0.5, 0.5, 0.5];
  ob.terms.forEach((t, i) => {
    const S = u[t.s].v;
    const Kp = t.k >= 0 ? u[t.k].v : zero;
    const Wp = t.wr >= 0 ? u[t.wr].v : zero;
    const d = termD(t, S, Kp, Wp);
    raw += t.w * d;
    const ds = Math.sqrt(d * d + EPS_D * EPS_D);
    r[i] = Math.sqrt(t.w * ds);
    if (!grad) return;
    // numerical gradient of d with respect to the 9 prediction values (central differences), then the chain rule
    const ins: [RGB, number][] = [
      [S, t.s],
      [Kp, t.k],
      [Wp, t.wr],
    ];
    const coef = (d / ds) * (Math.sqrt(t.w) / (2 * Math.sqrt(ds)));
    const args: [RGB, RGB, RGB] = [S, Kp, Wp];
    for (let a = 0; a < 3; a++) {
      const [vals, ui] = ins[a];
      if (ui < 0) continue;
      for (let c = 0; c < 3; c++) {
        const h = Math.max(1e-5, 1e-3 * Math.abs(vals[c]));
        const up = args.map((v, b) =>
          b === a ? (v.map((z, cc) => (cc === c ? z + h : z)) as RGB) : v,
        ) as [RGB, RGB, RGB];
        const dn = args.map((v, b) =>
          b === a ? (v.map((z, cc) => (cc === c ? z - h : z)) as RGB) : v,
        ) as [RGB, RGB, RGB];
        const dd = (termD(t, ...up) - termD(t, ...dn)) / (2 * h);
        if (dd === 0) continue;
        const gp = u[ui].g;
        for (let j = 0; j < NP; j++) {
          const gj = gp[c * NP + j];
          if (gj !== 0) J[i * NP + j] += coef * dd * gj;
        }
      }
    }
  });
  // ridge toward the centre (numerical stability only)
  for (let j = 0; j < NP; j++) {
    const sd = j < 15 ? 0.7 : j < 30 ? 1.5 : 1;
    r[nT + j] = Math.sqrt(RIDGE) * ((x[j] - centre[j]) / sd);
    J[(nT + j) * NP + j] = Math.sqrt(RIDGE) / sd;
  }
  return { r, J, raw };
}

export interface FitOut {
  x: Float64Array;
  optics: Optics;
  objective: number;
  iterations: number;
  passes: number;
  stopReason: string;
  converged: boolean;
  seconds: number;
}
/**
 * Levenberg-Marquardt with box bounds and an active set (lm.ts's pieces), the Jacobian computed only at accepted points:
 * the trial points of a rejected step cost one value pass (a quarter of a gradient pass), not a gradient pass.
 */
function lmFast(
  value: (x: Float64Array) => Float64Array,
  jac: (x: Float64Array) => { r: Float64Array; J: Float64Array },
  x0: Float64Array,
  o: {
    maxIter: number;
    tolRel: number;
    maxStep: number;
    maxReject: number;
    lo: Float64Array;
    hi: Float64Array;
    stop?: () => boolean;
  },
) {
  const n = x0.length;
  const sumsq = (r: Float64Array) => {
    let s = 0;
    for (let i = 0; i < r.length; i++) s += r[i] * r[i];
    return s;
  };
  let x = Float64Array.from(x0);
  let { r, J } = jac(x);
  let c = sumsq(r);
  let A = normalMatrix(J, r.length, n);
  let g = gradient(J, r, n);
  let lambda = 1e-2;
  let iterations = 0;
  let passes = 1;
  let rejects = 0;
  let stopReason = 'maxIter';
  let converged = false;
  while (iterations < o.maxIter) {
    if (o.stop?.()) {
      stopReason = 'budget';
      break;
    }
    const act = activeSet(x, g, o.lo, o.hi);
    const free: number[] = [];
    for (let i = 0; i < n; i++) if (!act[i]) free.push(i);
    if (!free.length) {
      converged = true;
      stopReason = 'converged';
      break;
    }
    const nf = free.length;
    const sub = (lam: number) => {
      const B = new Float64Array(nf * nf);
      for (let a = 0; a < nf; a++) {
        for (let b = 0; b < nf; b++) B[a * nf + b] = A[free[a] * n + free[b]];
        B[a * nf + a] += lam * Math.max(A[free[a] * n + free[a]], 1e-9);
      }
      return B;
    };
    const gf = Float64Array.from(free, (i) => -g[i]);
    // Newton decrement of the free variables: the decrease the undamped step predicts
    const s0 = solveSPD(sub(0), gf, nf);
    let dec = 0;
    for (let a = 0; a < nf; a++) dec += -gf[a] * s0[a];
    if (0.5 * Math.abs(dec) < o.tolRel * c) {
      converged = true;
      stopReason = 'converged';
      break;
    }
    const df = solveSPD(sub(lambda), gf, nf);
    const xn = Float64Array.from(x);
    free.forEach((i, a) => {
      const step = Math.max(-o.maxStep, Math.min(o.maxStep, df[a]));
      xn[i] = Math.min(o.hi[i], Math.max(o.lo[i], x[i] + step));
    });
    const rn = value(xn);
    passes++;
    const cn = sumsq(rn);
    if (Number.isFinite(cn) && cn < c * (1 - 1e-4)) {
      const rel = (c - cn) / c;
      x = xn;
      ({ r, J } = jac(x));
      c = sumsq(r);
      A = normalMatrix(J, r.length, n);
      g = gradient(J, r, n);
      iterations++;
      lambda = Math.max(lambda / 3, 1e-9);
      rejects = 0;
      if (rel < o.tolRel) {
        converged = true;
        stopReason = 'converged';
        break;
      }
    } else {
      lambda *= 4;
      if (++rejects >= o.maxReject) {
        stopReason = 'rejects';
        break;
      }
    }
  }
  return { x, iterations, passes, converged, stopReason };
}

export function fitOne(
  ob: Objective,
  start: Optics,
  opts: { maxIter?: number; budgetMs?: number; centre?: Optics } = {},
): FitOut {
  const t0 = Date.now();
  const centre = toTheta(opts.centre ?? shippedOptics());
  const x0 = toTheta(start);
  const res = lmFast(
    (x) => evalObjective(ob, x, centre, false).r,
    (x) => evalObjective(ob, x, centre, true),
    x0,
    {
      maxIter: opts.maxIter ?? 120,
      tolRel: 1e-5,
      maxStep: 1.5,
      maxReject: 10,
      lo: lowerB(),
      hi: upperB(),
      ...(opts.budgetMs
        ? { stop: () => Date.now() - t0 > opts.budgetMs! }
        : {}),
    },
  );
  const ev = evalObjective(ob, res.x, centre, false);
  return {
    x: res.x,
    optics: fromTheta(res.x),
    objective: ev.raw,
    iterations: res.iterations,
    passes: res.passes,
    stopReason: res.stopReason,
    converged: res.converged,
    seconds: (Date.now() - t0) / 1000,
  };
}

// ---- the common scorer (plan section 2), in-sample ---------------------------------------------------------------------
const quant = (a: number[], q: number) => {
  const s = [...a].sort((x, y) => x - y);
  if (!s.length) return NaN;
  const h = (s.length - 1) * q;
  const i = Math.floor(h);
  return s[i] + (s[Math.min(i + 1, s.length - 1)] - s[i]) * (h - i);
};
export interface ScoreOut {
  folds: Record<string, { n: number; median: number; p90: number }>;
  M: number;
  P: number;
  /** Per scored unit (window, or wedge tile) dE00 in each fold, for the paired bootstrap (Stage 2). */
  per?: Record<string, { id: string; d: number }[]>;
}
/**
 * Common scorer of the plan: reference-relative reading and prediction on one fixed footing, dE00 per scored window.
 * `footing`: 'K0' (K0 = 0.0255 default, or `k0`), 'pair' (the model's own K and W). P1 rows: one-point W0 q. Raw readings
 * (no field), every variant's own predictions (with its surface term). WDG: mean dE00 of a tile over its photos first.
 */
export function commonScore(
  data: FData,
  optics: Optics,
  ri: number,
  saunderson: boolean,
  k0 = K0,
  footing: 'K0' | 'pair' = 'K0',
): ScoreOut {
  const { wins } = data;
  const pr = new Predictor(ri);
  const ids = wins.map((w) => pr.add(w.recipe, w.geometry));
  let u = pr.eval(optics, ri, false);
  if (saunderson) {
    const s = fresnel(N_PLA, 0);
    u = u.map((p) => ({ v: p.v.map((x) => s + (1 - s) * x) as RGB, g: p.g }));
  }
  const perFold: number[][] = FOLDS.map(() => []);
  const perId: string[][] = FOLDS.map(() => []);
  const tiles = new Map<string, number[]>();
  wins.forEach((w, i) => {
    if (w.role !== 'sample') return;
    const R = u[ids[i]].v;
    const Rw = u[ids[w.refW]].v;
    const Rk = u[ids[w.refK]].v;
    const yw = wins[w.refW].y;
    const yk = wins[w.refK].y;
    let vm: RGB;
    let vp: RGB;
    if (w.fold <= 2) {
      vm = w.y.map((x, c) => (W0 * x) / yw[c]) as RGB;
      vp = R.map((x, c) => (W0 * x) / Rw[c]) as RGB;
    } else {
      const q = w.y.map((x, c) => (x - yk[c]) / (yw[c] - yk[c])) as RGB;
      const qh = R.map((x, c) => (x - Rk[c]) / (Rw[c] - Rk[c])) as RGB;
      if (footing === 'pair') {
        vm = q.map((x, c) => Rk[c] + x * (Rw[c] - Rk[c])) as RGB;
        vp = R;
      } else {
        vm = q.map((x) => k0 + x * (W0 - k0)) as RGB;
        vp = qh.map((x) => k0 + x * (W0 - k0)) as RGB;
      }
    }
    const d = de(vp, vm);
    if (w.fold === 3) {
      const a = tiles.get(w.tile!) ?? [];
      a.push(d);
      tiles.set(w.tile!, a);
    } else {
      perFold[w.fold].push(d);
      perId[w.fold].push(w.id);
    }
  });
  perFold[3] = [...tiles.values()].map(
    (a) => a.reduce((x, y) => x + y, 0) / a.length,
  );
  perId[3] = [...tiles.keys()];
  const folds: ScoreOut['folds'] = {};
  FOLDS.forEach((f, i) => {
    folds[f] = {
      n: perFold[i].length,
      median: quant(perFold[i], 0.5),
      p90: quant(perFold[i], 0.9),
    };
  });
  const M = FOLDS.reduce((a, f) => a + folds[f].median, 0) / FOLDS.length;
  const P = FOLDS.reduce((a, f) => a + folds[f].p90, 0) / FOLDS.length;
  const per: NonNullable<ScoreOut['per']> = {};
  FOLDS.forEach((f, i) => {
    per[f] = perFold[i].map((d, j) => ({ id: perId[i][j], d }));
  });
  return { folds, M, P, per };
}
