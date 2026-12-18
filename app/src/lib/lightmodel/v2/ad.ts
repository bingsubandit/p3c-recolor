/**
 * Adding-doubling (AD) 1D radiative transfer for the v2 light model (prototype, plan step 1 of the multi-fidelity
 * fit; Prahl 1993, doi 10.1364/AO.32.000559; van de Hulst 1980; delta-M after Wiscombe 1977). It evaluates what
 * `runKernel` estimates, as a deterministic function of the same `KernelInput`, for every geometry that reduces to
 * a stack of parallel layers; the others get the 1D approximation (`exact: false`).
 *
 * Conventions, matched to kernel.ts (not to a physical air / glass interface):
 *  - photons start just inside the outer face, travelling inward, with the camera-cone distribution (projected solid
 *    angle about the cone axis, tilted by psi; weight uz / c0) and no entry loss. The result is the weighted
 *    fraction that comes back through the face (with a constant, angle independent internal reflectance ri, no
 *    refraction, specular), or, in transmit mode, that leaves behind the last region.
 *  - only the azimuth-averaged (m = 0) problem is solved: the kernel tallies total escape, so no angular output.
 *  - collisions follow the material at the flight end (delta tracking), i.e. a piecewise constant medium. A gap is a
 *    transparent plane with the one-sided medium -> gap Fresnel reflection (kernel.ts, "medium -> free gap").
 *  - interface planes (`rLayer` in tops, `rLoop` in faces at 90 degrees): specular reflection R, otherwise pass.
 *  - backings: mirror, escape, lambert, solid, cavity, homogenised infill; deposit and dispersed virtual materials
 *    arrive through the materials table and the stack like in the kernel.
 *
 * Method: Markov (energy) matrices over the states 0..n-1 (Gauss-Legendre nodes of mu on (0, 1], weights w, sum 1)
 * and K extra zero-width states: the directions mu_c at which the camera cone is sampled. Nothing scatters into an
 * extra state, so it carries only the direct beam (exact exponential) and a specular reflection; it scatters into
 * the real nodes like any direction. Prahl's diamond initialisation of a thin layer, then doubling, then the
 * adding of sub-layers, interfaces and the terminal. The cone average is a Lagrange interpolation of the response
 * over the extra directions.
 *
 * Refracting surface (opt-in, KernelInput.surface = {n}, Prahl 1993 and Prahl, Van Gemert, Welch 1993 for the angle
 * resolved boundaries): the nodes are the angles inside the slab; the top and back faces are diagonal interfaces with
 * the unpolarised Fresnel R(mu, n) of the node (total internal reflection below the critical angle), the camera cone
 * is refracted by Snell's law and enters with 1 - R, and the nodes are Gauss-Legendre on the two sides of the critical
 * cosine (the Fresnel step is not smooth). An air gap over a Lambert paper is a terminal matrix: specular R on the
 * slab's underside, light that goes through reaches the paper, whose return enters with the Snell density
 * 2 n^2 mu (1 - R) and returns to the paper at the cosine-weighted R otherwise: a geometric series. A diffuser behind
 * a transmit slab is T(r) = T_s / (1 - r R_s), R_s from the slab turned over. None of this ships (check_bundle).
 *
 * Not 1D (returned with `exact: false`, as the lowest fidelity approximation): mixed walls and skins at 90 degrees
 * (a laminate perpendicular to the face: homogenised), roofs (the face as a tilted plane: depths times sin theta,
 * laminate homogenised), the lateral K|W edge of a wedge window (its own half) and a z-split core in face mode (the
 * two halves averaged), rLayer in a face and rLoop in a top (ignored).
 */
import { COSC } from '../mc';
import {
  fresnelAir,
  fresnelInside,
  refractCosine,
} from '../../internalReflectance';
import { type BoxMedium, sheetMedium, solveEnclosure } from './enclosure';
import type {
  Backing,
  KernelInput,
  KernelStack,
  ObsGeometry,
  TailOp,
  ZCore,
} from './types';

const SIN2 = 1 - COSC * COSC;

export interface ADOptions {
  /** Gauss-Legendre nodes per hemisphere (default 16). */
  n?: number;
  /** Extra incidence directions across the cone (default 6). */
  cone?: number;
  /** Thin layer thickness in units of the smallest node's mu (default 0.01). */
  init?: number;
}

export interface ADResult {
  value: number;
  /** a diffuser terminal: T_s (r = 0) and R_s of T(r) = T_s / (1 - r R_s) */
  diffuser?: { ts: number; rs: number };
  /** False when the geometry is not a stack of parallel layers (see the header). */
  exact: boolean;
  /** Why it is not exact. */
  notes: string[];
}

// ---------------------------------------------------------------- dense linear algebra (row-major, n x n)

function mul(a: Float64Array, b: Float64Array, n: number): Float64Array {
  const c = new Float64Array(n * n);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < n; k++) {
      const aik = a[i * n + k];
      if (aik === 0) continue;
      const bo = k * n;
      const co = i * n;
      for (let j = 0; j < n; j++) c[co + j] += aik * b[bo + j];
    }
  return c;
}

/** Solve A X = B for A n x n, B n x m (copies; partial pivoting). */
function solve(
  a0: Float64Array,
  b0: Float64Array,
  n: number,
  m: number,
): Float64Array {
  const a = Float64Array.from(a0);
  const b = Float64Array.from(b0);
  for (let c = 0; c < n; c++) {
    let p = c;
    let best = Math.abs(a[c * n + c]);
    for (let r = c + 1; r < n; r++) {
      const v = Math.abs(a[r * n + c]);
      if (v > best) {
        best = v;
        p = r;
      }
    }
    if (p !== c) {
      for (let j = 0; j < n; j++) {
        const t = a[c * n + j];
        a[c * n + j] = a[p * n + j];
        a[p * n + j] = t;
      }
      for (let j = 0; j < m; j++) {
        const t = b[c * m + j];
        b[c * m + j] = b[p * m + j];
        b[p * m + j] = t;
      }
    }
    const d = a[c * n + c];
    for (let r = c + 1; r < n; r++) {
      const f = a[r * n + c] / d;
      if (f === 0) continue;
      for (let j = c; j < n; j++) a[r * n + j] -= f * a[c * n + j];
      for (let j = 0; j < m; j++) b[r * m + j] -= f * b[c * m + j];
    }
  }
  for (let c = n - 1; c >= 0; c--) {
    for (let j = 0; j < m; j++) {
      let s = b[c * m + j];
      for (let k = c + 1; k < n; k++) s -= a[c * n + k] * b[k * m + j];
      b[c * m + j] = s / a[c * n + c];
    }
  }
  return b;
}

const identity = (n: number): Float64Array => {
  const m = new Float64Array(n * n);
  for (let i = 0; i < n; i++) m[i * n + i] = 1;
  return m;
};

/** I - s * A */
function iMinus(a: Float64Array, s: number, n: number): Float64Array {
  const m = new Float64Array(n * n);
  for (let i = 0; i < n * n; i++) m[i] = -s * a[i];
  for (let i = 0; i < n; i++) m[i * n + i] += 1;
  return m;
}

// ---------------------------------------------------------------- quadrature and nodes

/** Gauss-Legendre nodes (ascending) and weights on [0, 1]; the weights sum to 1. */
export function gaussLegendre01(n: number): {
  x: Float64Array;
  w: Float64Array;
} {
  const x = new Float64Array(n);
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let z = Math.cos((Math.PI * (i + 0.75)) / (n + 0.5));
    let pp = 1;
    for (let it = 0; it < 100; it++) {
      let p0 = 1;
      let p1 = z;
      for (let k = 2; k <= n; k++) {
        const p2 = ((2 * k - 1) * z * p1 - (k - 1) * p0) / k;
        p0 = p1;
        p1 = p2;
      }
      pp = (n * (z * p1 - p0)) / (z * z - 1);
      const dz = p1 / pp;
      z -= dz;
      if (Math.abs(dz) < 1e-15) break;
    }
    // z descends with i, so mu = (1 - z) / 2 ascends
    x[i] = (1 - z) / 2;
    w[i] = 1 / ((1 - z * z) * pp * pp);
  }
  return { x, w };
}

/** Legendre polynomials P_0..P_{M-1} at mu. */
function legendre(mu: number, M: number): Float64Array {
  const p = new Float64Array(M);
  p[0] = 1;
  if (M > 1) p[1] = mu;
  for (let l = 2; l < M; l++)
    p[l] = ((2 * l - 1) * mu * p[l - 1] - (l - 1) * p[l - 2]) / l;
  return p;
}

interface Nodes {
  n: number;
  /** n real nodes + K extra states */
  N: number;
  mu: Float64Array;
  /** zero for the extra states */
  w: Float64Array;
  K: number;
  /** cone weights of the extra states (sum 1) */
  cw: Float64Array;
  key: string;
  muMinReal: number;
  /** Legendre terms of the phase function: 2n, or n on the two-piece nodes of a refracting surface */
  M: number;
  /** Legendre table per state, l < M */
  P: Float64Array[];
}

const nodeCache = new Map<string, Nodes>();

/** The camera cone as samples of the incidence cosine mu: (mu, weight), weights summing to 1. */
function coneSamples(
  psiDeg: number,
  surfN = 0,
): { mu: number[]; wt: number[] } {
  const cps = Math.cos((psiDeg * Math.PI) / 180);
  const sps = Math.sin((psiDeg * Math.PI) / 180);
  const ns = 12;
  const { x, w } = gaussLegendre01(ns);
  const np = Math.abs(psiDeg) < 1e-9 ? 1 : 24;
  const mu: number[] = [];
  const wt: number[] = [];
  for (let a = 0; a < ns; a++) {
    const s2 = SIN2 * x[a];
    const c0 = Math.sqrt(1 - s2);
    const r0 = Math.sqrt(s2);
    for (let b = 0; b < np; b++) {
      const ph = ((b + 0.5) * Math.PI) / np;
      const uz = -r0 * Math.cos(ph) * sps + c0 * cps;
      if (uz <= 1e-6) continue;
      mu.push(uz);
      wt.push((w[a] * uz) / c0 / np);
    }
  }
  const s = wt.reduce((p, q) => p + q, 0);
  if (surfN > 1) {
    // Snell inside, entry weight 1 - R (the weights keep that loss: they sum to the mean entry transmission)
    return {
      mu: mu.map((m) => refractCosine(surfN, m)),
      wt: wt.map((v, i) => (v * (1 - fresnelAir(surfN, mu[i]))) / s),
    };
  }
  return { mu, wt: wt.map((v) => v / s) };
}

function getNodes(n: number, K: number, psiDeg: number, surfN = 0): Nodes {
  const sn = surfN > 1 ? surfN : 0;
  const key = `${n}|${K}|${psiDeg.toFixed(9)}|${sn}`;
  const hit = nodeCache.get(key);
  if (hit) return hit;
  let gl = gaussLegendre01(n);
  if (sn > 0) {
    // two Gauss-Legendre pieces split at the critical cosine, where the Fresnel reflectance steps to 1
    const muC = Math.sqrt(1 - 1 / (sn * sn));
    const n1 = Math.max(2, Math.floor(n / 2));
    const a = gaussLegendre01(n1);
    const b = gaussLegendre01(n - n1);
    gl = {
      x: Float64Array.from([
        ...a.x.map((v) => v * muC),
        ...b.x.map((v) => muC + v * (1 - muC)),
      ]),
      w: Float64Array.from([
        ...a.w.map((v) => v * muC),
        ...b.w.map((v) => v * (1 - muC)),
      ]),
    };
  }
  const M = sn > 0 ? n : 2 * n;
  const cs = coneSamples(psiDeg, sn);
  let lo = Infinity;
  let hi = -Infinity;
  for (const m of cs.mu) {
    lo = Math.min(lo, m);
    hi = Math.max(hi, m);
  }
  const Ke = hi - lo < 1e-6 ? 1 : K;
  // extra directions: Chebyshev nodes over the cone's range of mu; weights: Lagrange basis integrated over the cone
  const ex: number[] = [];
  if (Ke === 1) ex.push((lo + hi) / 2);
  else
    for (let k = 0; k < Ke; k++)
      ex.push(
        (lo + hi) / 2 -
          ((hi - lo) / 2) * Math.cos(((2 * k + 1) * Math.PI) / (2 * Ke)),
      );
  const cw = new Float64Array(Ke);
  for (let s = 0; s < cs.mu.length; s++) {
    for (let k = 0; k < Ke; k++) {
      let l = 1;
      for (let j = 0; j < Ke; j++)
        if (j !== k) l *= (cs.mu[s] - ex[j]) / (ex[k] - ex[j]);
      cw[k] += cs.wt[s] * l;
    }
  }
  const N = n + Ke;
  const mu = new Float64Array(N);
  const w = new Float64Array(N);
  for (let i = 0; i < n; i++) {
    mu[i] = gl.x[i];
    w[i] = gl.w[i];
  }
  for (let k = 0; k < Ke; k++) mu[n + k] = ex[k];
  const P = Array.from({ length: N }, (_, i) => legendre(mu[i], M));
  const nd: Nodes = {
    n,
    N,
    mu,
    w,
    K: Ke,
    cw,
    key,
    muMinReal: gl.x[0],
    M,
    P,
  };
  nodeCache.set(key, nd);
  return nd;
}

// ---------------------------------------------------------------- layers

/** A layer seen from above (R, T) and from below (Rp, Tp); a symmetric layer shares the arrays. */
interface Layer {
  R: Float64Array;
  T: Float64Array;
  Rp: Float64Array;
  Tp: Float64Array;
}

const layerCache = new Map<string, Layer>();
const LAYER_CACHE_MAX = 4000;

/** Layer A over a bottom composite B (R, T of B from above). */
function addOver(
  A: Layer,
  B: { R: Float64Array; T: Float64Array },
  N: number,
  wantT: boolean,
): { R: Float64Array; T: Float64Array } {
  const X = mul(A.Rp, B.R, N);
  const S = solve(iMinus(X, 1, N), A.T, N, N); // (I - Rp_A R_B)^-1 T_A
  const RS = mul(B.R, S, N);
  const R = mul(A.Tp, RS, N);
  for (let i = 0; i < N * N; i++) R[i] += A.R[i];
  const T = wantT ? mul(B.T, S, N) : B.T;
  return { R, T };
}

/** Slab of one homogeneous material: delta-M, diamond initialisation, doubling. */
function slabLayer(
  nd: Nodes,
  mut: number,
  alb: number,
  g0: number,
  len: number,
  init: number,
): Layer {
  const N = nd.N;
  const g = g0;
  const key = `${nd.key}|${mut}|${alb}|${g}|${len}|${init}`;
  const hit = layerCache.get(key);
  if (hit) return hit;
  const tau = mut * len;
  let layer: Layer;
  if (!(tau > 0)) {
    const I = identity(N);
    const Z = new Float64Array(N * N);
    layer = { R: Z, T: I, Rp: Z, Tp: I };
  } else {
    const M = nd.M;
    const f = g === 0 ? 0 : g ** M;
    const a = (alb * (1 - f)) / (1 - alb * f);
    const tauS = (1 - alb * f) * tau;
    // phase function m = 0 coefficients: q(mu, mu') = 1/2 sum chi'_l P_l(mu) P_l(mu'), chi'_l = (chi_l - f (2l+1)) / (1 - f)
    const chi = new Float64Array(M);
    for (let l = 0; l < M; l++)
      chi[l] =
        ((2 * l + 1) * ((g === 0 ? (l === 0 ? 1 : 0) : g ** l) - f)) / (1 - f);
    let k = 0;
    const d0 = init * nd.muMinReal;
    while (tauS / 2 ** k > d0 && k < 60) k++;
    const dl = tauS / 2 ** k;
    const Kh = new Float64Array(N * N);
    const Hh = new Float64Array(N * N);
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        let qpp = 0;
        let qpm = 0;
        if (nd.w[i] > 0 && a > 0) {
          for (let l = 0; l < M; l++) {
            const t = chi[l] * nd.P[i][l] * nd.P[j][l];
            qpp += t;
            qpm += l % 2 === 0 ? t : -t;
          }
          qpp *= 0.5;
          qpm *= 0.5;
        }
        const c = (a * dl * nd.w[i]) / nd.mu[j];
        Kh[i * N + j] = (i === j ? dl / nd.mu[i] : 0) - c * qpp;
        Hh[i * N + j] = c * qpm;
      }
    }
    // diamond: [I + K/2, -H/2; -H/2, I + K/2] [B; C] = [I - K/2; H/2] for a beam from the top
    const N2 = 2 * N;
    const Mb = new Float64Array(N2 * N2);
    const Rhs = new Float64Array(N2 * N);
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const kv = Kh[i * N + j] / 2;
        const hv = Hh[i * N + j] / 2;
        const d = i === j ? 1 : 0;
        Mb[i * N2 + j] = d + kv;
        Mb[i * N2 + N + j] = -hv;
        Mb[(N + i) * N2 + j] = -hv;
        Mb[(N + i) * N2 + N + j] = d + kv;
        Rhs[i * N + j] = d - kv;
        Rhs[(N + i) * N + j] = hv;
      }
    }
    const X = solve(Mb, Rhs, N2, N);
    let T: Float64Array = X.slice(0, N * N);
    let R: Float64Array = X.slice(N * N);
    for (let s = 0; s < k; s++) {
      const S = solve(iMinus(mul(R, R, N), 1, N), T, N, N);
      const RS = mul(R, S, N);
      const R2 = mul(T, RS, N);
      for (let i = 0; i < N * N; i++) R2[i] += R[i];
      T = mul(T, S, N);
      R = R2;
    }
    layer = { R, T, Rp: R, Tp: T };
  }
  if (layerCache.size > LAYER_CACHE_MAX) layerCache.clear();
  layerCache.set(key, layer);
  return layer;
}

/** A specular interface: reflects with rd (light from above) or ru (from below), otherwise passes undeflected. */
function ifaceLayer(N: number, rd: number, ru: number): Layer {
  const I = identity(N);
  const sc = (s: number) => I.map((v) => v * s);
  return { R: sc(rd), T: sc(1 - rd), Rp: sc(ru), Tp: sc(1 - ru) };
}

// ---------------------------------------------------------------- the 1D stack of a kernel input

interface Slab {
  kind: 'slab';
  mut: number;
  alb: number;
  g: number;
  len: number;
}
interface Iface {
  kind: 'iface';
  rd: number;
  ru: number;
}
/** A Fresnel face of a refracting surface (reflectance per node, from inside: see `faceR`). */
interface FaceV {
  kind: 'face';
}
type Elem = Slab | Iface | FaceV;
interface Terminal {
  kind:
    | 'sink'
    | 'mirror'
    | 'lambert'
    | 'transmit'
    /** air gap over a Lambert paper (refracting surface) */
    | 'air'
    /** reflecting diffuser behind a transmit slab */
    | 'diffuser';
  r: number;
  /** diffuser: share of a specular round trip that lands on it again */
  spec?: number;
  /** a Lambert terminal whose reflectance is the enclosure's (solved in composePlan, where the nodes are known) */
  enc?: { b: EnclosureBacking; inp?: KernelInput };
}
type EnclosureBacking = Extract<Backing, { kind: 'enclosure' }>;
interface Plan {
  elems: Elem[];
  term: Terminal;
  trans: boolean;
  /** the share of this plan in the result (halves of a z-split core) */
  weight: number;
  /** refractive index of the refracting surface (0: none) */
  surf: number;
}

interface Region {
  type: 'solid' | 'gap' | 'far' | 'enc';
  len: number;
  mat: number;
  scale: number;
  loop: boolean;
}

function compileChain(
  backing: Backing,
  rback: number,
): { regions: Region[]; term: Terminal } {
  const regions: Region[] = [];
  let b = backing;
  for (let guard = 0; guard < 32; guard++) {
    if (b.kind === 'mirror')
      return { regions, term: { kind: 'mirror', r: b.r ?? rback } };
    if (b.kind === 'escape') return { regions, term: { kind: 'sink', r: 0 } };
    if (b.kind === 'lambert')
      return { regions, term: { kind: 'lambert', r: b.r } };
    if (b.kind === 'air')
      return {
        regions,
        term: { kind: 'air', r: b.then.kind === 'lambert' ? b.then.r : 0 },
      };
    if (b.kind === 'diffuser')
      return {
        regions,
        term: { kind: 'diffuser', r: b.r, spec: b.specular ?? 1 },
      };
    if (b.kind === 'enclosure')
      return {
        regions: [
          ...regions,
          { type: 'enc', len: 1, mat: -1, scale: 0, loop: false },
        ],
        term: { kind: 'lambert', r: 0, enc: { b } },
      };
    if (b.kind === 'solid') {
      regions.push({
        type: 'solid',
        len: b.thickness,
        mat: b.material,
        scale: 1,
        loop: false,
      });
      b = b.then;
    } else if (b.kind === 'cavity') {
      regions.push({ type: 'gap', len: b.gap, mat: -1, scale: 0, loop: false });
      regions.push({
        type: 'far',
        len: b.farWall.depth,
        mat: -1,
        scale: 1,
        loop: true,
      });
      b = b.then;
    } else if (b.kind === 'infill') {
      regions.push({
        type: 'far',
        len: b.thickness,
        mat: -1,
        scale: b.density,
        loop: false,
      });
      b = b.then;
    }
  }
  return { regions, term: { kind: 'sink', r: 0 } };
}

interface Piece {
  mat: number;
  len: number;
}

/** Sub-layers of a region seen from its outer face (the printed order: last sub-layer on top), top mode. */
function topPieces(stack: KernelStack, len: number): Piece[] {
  const out: Piece[] = [];
  let rem = len;
  const K = stack.mat.length;
  for (let guard = 0; rem > 1e-12 && guard < 100000; guard++)
    for (let k = K - 1; k >= 0 && rem > 1e-12; k--) {
      const lo = k > 0 ? stack.zend[k - 1] : 0;
      const t = Math.min(stack.zend[k] - lo, rem);
      if (t <= 0) continue;
      out.push({ mat: stack.mat[k], len: t });
      rem -= t;
    }
  return out;
}

function planFor(
  inp: KernelInput,
  backing: Backing,
  weight: number,
  notes: string[],
  fromSolid = false,
): Plan {
  const geo = inp.geometry;
  const mats = inp.materials;
  const trans = geo.mode === 'transmit';
  const top = geo.mode === 'top' || geo.theta <= 0;
  const rback = inp.rback ?? 1;
  const rLay = Math.min(1, Math.max(0, inp.interfaces?.rLayer ?? 0));
  const rLoo = Math.min(1, Math.max(0, inp.interfaces?.rLoop ?? 0));
  const lw = inp.interfaces?.loopWidth ?? 0.42;
  const P = geo.layer;
  const stairs = !top && geo.theta < 89.999;
  const sinT = stairs ? Math.sin((geo.theta * Math.PI) / 180) : 1;
  if (stairs) notes.push('roof as a tilted plane');
  if (!top && rLay > 0) notes.push('rLayer in a face ignored');
  if (top && rLoo > 0) notes.push('rLoop in a top ignored');
  const rPlaneLay = top ? rLay : 0;
  const rPlaneLoop = !top && !stairs ? rLoo : 0;
  if (stairs && rLoo > 0) notes.push('rLoop on a roof ignored');

  const sameMat = (a: number, b: number) =>
    mats.mut[a] === mats.mut[b] &&
    mats.alb[a] === mats.alb[b] &&
    mats.g[a] === mats.g[b];
  /** Pieces of a printed region: stacked sub-layers in a top, homogenised (or uniform) in a face. */
  const piecesOf = (st: KernelStack, len: number, scale: number): Slab[] => {
    const mk = (m: number, l: number): Slab => ({
      kind: 'slab',
      mut: mats.mut[m] * scale,
      alb: mats.alb[m],
      g: mats.g[m],
      len: l,
    });
    if (top) return topPieces(st, len).map((p) => mk(p.mat, p.len));
    const m0 = st.mat[0];
    if (st.mat.every((m) => sameMat(m, m0))) return [mk(m0, len * sinT)];
    // a laminate perpendicular to the face: homogenised by thickness fractions
    notes.push('laminate perpendicular to the face homogenised');
    let mut = 0;
    let sc = 0;
    let gs = 0;
    for (let k = 0; k < st.mat.length; k++) {
      const f = (st.zend[k] - (k > 0 ? st.zend[k - 1] : 0)) / P;
      const m = st.mat[k];
      mut += f * mats.mut[m];
      sc += f * mats.mut[m] * mats.alb[m];
      gs += f * mats.mut[m] * mats.alb[m] * mats.g[m];
    }
    return [
      {
        kind: 'slab',
        mut: mut * scale,
        alb: mut > 0 ? sc / mut : 0,
        g: sc > 0 ? gs / sc : 0,
        len: len * sinT,
      },
    ];
  };

  const elems: Elem[] = [];
  const pushRegion = (slabs: Slab[], planeEvery: number, r: number) => {
    // interface planes at multiples of `planeEvery` from the region start (strictly inside), reflectance r
    const total = slabs.reduce((a, s) => a + s.len, 0);
    const planes: number[] = [];
    if (r > 0 && planeEvery > 0)
      for (let m = 1; m * planeEvery < total - 1e-9; m++)
        planes.push(m * planeEvery);
    let pos = 0;
    let pi = 0;
    for (const s of slabs) {
      let rest = s.len;
      while (rest > 1e-12) {
        let cut = rest;
        let atPlane = false;
        if (pi < planes.length && planes[pi] - pos < rest + 1e-9) {
          cut = Math.max(0, planes[pi] - pos);
          atPlane = true;
        }
        if (cut > 1e-12) {
          const last = elems[elems.length - 1];
          if (
            last &&
            last.kind === 'slab' &&
            last.mut === s.mut &&
            last.alb === s.alb &&
            last.g === s.g
          )
            last.len += cut;
          else elems.push({ ...s, len: cut });
        }
        pos += cut;
        rest -= cut;
        if (atPlane) {
          elems.push({ kind: 'iface', rd: r, ru: r });
          pi++;
        }
      }
    }
  };

  // main region
  const mainScale = 1;
  if (!fromSolid)
    pushRegion(
      piecesOf(inp.stack, geo.depth, mainScale),
      top ? P : lw * sinT,
      top ? rPlaneLay : rPlaneLoop,
    );
  const chain = compileChain(backing, rback);
  const farStack = inp.farStack ?? inp.stack;
  let started = !fromSolid;
  for (const rg of chain.regions) {
    if (rg.len <= 0) continue;
    if (!started) {
      if (rg.type !== 'solid') continue;
      started = true;
    }
    if (rg.type === 'enc') {
      // shell -> enclosure aperture: the same one-sided medium -> gap reflection as a cavity
      elems.push({ kind: 'iface', rd: inp.ri, ru: 0 });
      continue;
    }
    if (rg.type === 'gap') {
      // medium -> gap: Fresnel reflection ri from the printed side only (kernel.ts, "medium -> free gap")
      elems.push({ kind: 'iface', rd: inp.ri, ru: 0 });
      elems.push({ kind: 'iface', rd: 0, ru: inp.ri });
      continue;
    }
    if (rg.type === 'solid') {
      pushRegion(
        [
          {
            kind: 'slab',
            mut: mats.mut[rg.mat],
            alb: mats.alb[rg.mat],
            g: mats.g[rg.mat],
            len: rg.len * sinT,
          },
        ],
        P,
        top ? rPlaneLay : 0,
      );
      continue;
    }
    pushRegion(
      piecesOf(farStack, rg.len, rg.scale),
      top ? P : lw * sinT,
      top ? rPlaneLay : rg.loop ? rPlaneLoop : 0,
    );
  }
  // layer planes were placed at multiples of P from each region start; the region helper cannot know the offsets of
  // sin theta in a top (none) so nothing more to do
  const surfN = inp.surface && inp.surface.n > 1 ? inp.surface.n : 0;
  if (inp.surface && !top)
    throw new Error('surface: top and transmit slabs only');
  if (chain.term.kind === 'air' && !(inp.surface && !trans))
    throw new Error("the 'air' backing needs surface and reflected light");
  if (chain.term.kind === 'diffuser' && !trans)
    throw new Error("the 'diffuser' terminal is for a transmit slab");
  const term: Terminal =
    chain.term.kind === 'diffuser'
      ? chain.term
      : trans
        ? { kind: 'transmit', r: 0 }
        : chain.term.enc
          ? { ...chain.term, enc: { b: chain.term.enc.b, inp } }
          : chain.term;
  // the back face of a free slab (escape, or what the diffuser sees) is a Fresnel interface into air
  if (
    surfN > 0 &&
    (term.kind === 'transmit' ||
      term.kind === 'sink' ||
      term.kind === 'diffuser')
  )
    elems.push({ kind: 'face' });
  return { elems, term, trans, weight, surf: surfN };
}

function isZCore(b: Backing | ZCore): b is ZCore {
  return 'zSplit' in b;
}

function plansOf(inp: KernelInput, notes: string[]): Plan[] {
  const geo = inp.geometry;
  const top = geo.mode === 'top' || geo.theta <= 0;
  const win = geo.window;
  if (win && 'xEdge' in win) {
    const left = (win.x0 + win.x1) / 2 < win.xEdge;
    notes.push('lateral K|W edge: the window on its own half');
    return [planFor(inp, left ? win.left : win.right, 1, notes)];
  }
  if (isZCore(geo.backing)) {
    if (top) return [planFor(inp, geo.backing.above, 1, notes)];
    notes.push('z-split core: the two halves averaged');
    return [
      planFor(inp, geo.backing.below, 0.5, notes),
      planFor(inp, geo.backing.above, 0.5, notes),
    ];
  }
  return [planFor(inp, geo.backing, 1, notes)];
}

/** Fresnel reflectance of light inside the slab at each node (extra states included): `fresnelInside`. */
function faceR(nd: Nodes, n: number): Float64Array {
  return Float64Array.from(nd.mu, (m) => fresnelInside(n, m));
}

/** A Fresnel face: reflects with R(mu) in the node's own direction, transmits the rest. */
function faceLayer(nd: Nodes, n: number): Layer {
  const N = nd.N;
  const R = new Float64Array(N * N);
  const T = new Float64Array(N * N);
  const r = faceR(nd, n);
  for (let i = 0; i < N; i++) {
    R[i * N + i] = r[i];
    T[i * N + i] = 1 - r[i];
  }
  return { R, T, Rp: R, Tp: T };
}

/** Density over the real nodes of a Lambertian return in air that enters the slab (Snell), with the entry loss. */
function airEntry(nd: Nodes, n: number): Float64Array {
  const q = new Float64Array(nd.n);
  const r = faceR(nd, n);
  const muC = Math.sqrt(1 - 1 / (n * n));
  for (let i = 0; i < nd.n; i++)
    if (nd.mu[i] > muC) q[i] = 2 * n * n * nd.mu[i] * nd.w[i] * (1 - r[i]);
  return q;
}

/**
 * Air gap over a Lambert paper r_b, seen from the slab: a node reflects specularly with R, the rest reaches the paper
 * and returns through the underside with the density q (above) or is reflected back to the paper; the geometric
 * series of those reflections is 1 / (1 - r_b (1 - sum q)).
 */
function airTerminal(n: number, rb: number, nd: Nodes): Float64Array {
  const N = nd.N;
  const R = new Float64Array(N * N);
  const r = faceR(nd, n);
  const q = airEntry(nd, n);
  const c = rb / (1 - rb * (1 - q.reduce((a, v) => a + v, 0)));
  for (let j = 0; j < N; j++) {
    R[j * N + j] += r[j];
    for (let i = 0; i < nd.n; i++) R[i * N + j] += (1 - r[j]) * c * q[i];
  }
  return R;
}

function composePlan(
  plan: Plan,
  nd: Nodes,
  init: number,
): { R: Float64Array; T: Float64Array } {
  const N = nd.N;
  const n = nd.n;
  const Z = new Float64Array(N * N);
  const I = identity(N);
  let comp: { R: Float64Array; T: Float64Array };
  const t = plan.term;
  if (t.kind === 'transmit' || t.kind === 'diffuser') comp = { R: Z, T: I };
  else if (t.kind === 'mirror') comp = { R: I.map((v) => v * t.r), T: Z };
  else if (t.kind === 'air')
    comp = { R: airTerminal(plan.surf, t.r, nd), T: Z };
  else if (t.kind === 'lambert') {
    const R = new Float64Array(N * N);
    if (t.enc && !t.enc.inp)
      throw new Error('enclosure terminal without its input');
    const tr = t.enc?.inp ? adEnclosureR(t.enc.inp, t.enc.b, nd, init) : t.r;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < N; j++) R[i * N + j] = tr * 2 * nd.mu[i] * nd.w[i];
    comp = { R, T: Z };
  } else comp = { R: Z, T: Z };
  for (let e = plan.elems.length - 1; e >= 0; e--) {
    const el = plan.elems[e];
    const layer =
      el.kind === 'slab'
        ? slabLayer(nd, el.mut, el.alb, el.g, el.len, init)
        : el.kind === 'face'
          ? faceLayer(nd, plan.surf)
          : ifaceLayer(N, el.rd, el.ru);
    comp = addOver(layer, comp, N, plan.trans);
  }
  return comp;
}

/** Diffuse (cosine weighted) average of an energy matrix over the real nodes. */
function diffuseAvg(M: Float64Array, nd: Nodes): number {
  let s = 0;
  for (let j = 0; j < nd.n; j++) {
    let c = 0;
    for (let i = 0; i < nd.n; i++) c += M[i * nd.N + j];
    s += nd.w[j] * c;
  }
  return s;
}

/**
 * Effective diffuse reflectance and transmittance of a printed layer of the recipe seen from a free gap (the enclosure
 * face): `depth` of the far-wall stack, in a top (sub-layers) or a wall face (laminate homogenised), over `then`.
 * `free: true` gives a free sheet in the gap (transmit terminal) instead.
 */
function faceOptics(
  inp: KernelInput,
  b: EnclosureBacking,
  nd: Nodes,
  init: number,
  face: 'top' | 'face',
  depth: number,
  then: Backing,
  free = false,
): { R: number; T: number } {
  const geo = {
    ...inp.geometry,
    mode: face,
    theta: face === 'top' ? 0 : 90,
    psi: 0,
    depth: 0,
    window: undefined,
  };
  const cav = (d: number, next: Backing): Backing => ({
    kind: 'cavity',
    gap: 1,
    farWall: { recipe: b.recipe, depth: d },
    then: next,
  });
  const inp2: KernelInput = {
    ...inp,
    geometry: { ...geo, backing: then },
  };
  const bk = free ? cav(depth, cav(0, then)) : cav(depth, then);
  const plan = planFor(inp2, bk, 1, []);
  // drop the medium -> gap interface of the cavity (the face is entered from the gap), and for a free sheet the
  // last gap's pair, which belongs to what lies beyond
  const elems = plan.elems.slice(1, free ? -1 : undefined);
  const comp = composePlan(
    free
      ? { ...plan, elems, term: { kind: 'transmit', r: 0 }, trans: true }
      : { ...plan, elems },
    nd,
    init,
  );
  return { R: diffuseAvg(comp.R, nd), T: free ? diffuseAvg(comp.T, nd) : 0 };
}

/**
 * Lambert reflectance of an enclosure backing (see enclosure.ts for the derivation): diffuse optics of the bottom
 * shell over `then`, of the walls over air and of a free infill sheet, then the net-radiation solution.
 */
function adEnclosureR(
  inp: KernelInput,
  b: EnclosureBacking,
  nd: Nodes,
  init: number,
): number {
  const bottom = faceOptics(
    inp,
    b,
    nd,
    init,
    b.bottomFace ? 'face' : 'top',
    b.bottomDepth,
    b.then,
  ).R;
  const wall = faceOptics(inp, b, nd, init, 'face', b.wallDepth, {
    kind: 'escape',
  }).R;
  let medium: BoxMedium | undefined;
  if (b.density > 0 && b.height > 0) {
    const s = faceOptics(
      inp,
      b,
      nd,
      init,
      'top',
      b.lineWidth,
      { kind: 'escape' },
      true,
    );
    medium = sheetMedium(b.density, b.lineWidth, s.R, s.T);
  }
  const g = { size: b.size, height: b.height };
  return solveEnclosure(g, [bottom, wall, wall, wall, wall], medium)
    .reflectance;
}

/** The Lambert reflectance an enclosure backing presents to the shell, for one channel of a kernel input. */
export function adEnclosure(
  inp: KernelInput,
  b: EnclosureBacking,
  opts: ADOptions = {},
): number {
  const nd = getNodes(opts.n ?? 16, opts.cone ?? 6, 0);
  return adEnclosureR(inp, b, nd, opts.init ?? 0.01);
}

/** (I - R D)^-1 R e_k for the columns `cols` (D diagonal): arrivals at the top face of a composite R. */
function arrivals(
  R: Float64Array,
  D: Float64Array,
  N: number,
  cols: number[],
): Float64Array {
  const m = new Float64Array(N * N);
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++)
      m[i * N + j] = (i === j ? 1 : 0) - R[i * N + j] * D[j];
  const rhs = new Float64Array(N * cols.length);
  for (let i = 0; i < N; i++)
    cols.forEach((c, k) => (rhs[i * cols.length + k] = R[i * N + c]));
  return solve(m, rhs, N, cols.length);
}

/** evalPlan for a refracting surface: the top face reflects with R(mu) of each node (see the header). */
function evalPlanSurf(plan: Plan, nd: Nodes, init: number): number {
  const N = nd.N;
  const n = nd.n;
  const comp = composePlan(plan, nd, init);
  const D = faceR(nd, plan.surf);
  const cols = Array.from({ length: nd.K }, (_, k) => n + k);
  const U = arrivals(comp.R, D, N, cols);
  let value = 0;
  for (let k = 0; k < nd.K; k++) {
    let f = 0;
    if (!plan.trans) {
      for (let i = 0; i < N; i++) f += (1 - D[i]) * U[i * nd.K + k];
    } else {
      for (let i = 0; i < N; i++) {
        let s = comp.T[i * N + n + k];
        for (let j = 0; j < N; j++)
          s += comp.T[i * N + j] * D[j] * U[j * nd.K + k];
        f += s;
      }
    }
    value += nd.cw[k] * f;
  }
  return value;
}

/** The turned-over slab's arrivals for the Lambert return of a diffuser terminal (shared by R_s and its exits). */
function returnArrivals(
  plan: Plan,
  nd: Nodes,
  ri: number,
  init: number,
): { U: Float64Array; D: Float64Array } {
  const N = nd.N;
  const n = nd.n;
  const body = plan.elems
    .filter((e) => e.kind !== 'face')
    .reverse()
    .map((e): Elem => (e.kind === 'iface' ? { ...e, rd: e.ru, ru: e.rd } : e));
  const front: Elem =
    plan.surf > 0 ? { kind: 'face' } : { kind: 'iface', rd: ri, ru: ri };
  const flipped: Plan = {
    elems: [...body, front],
    term: { kind: 'sink', r: 0 },
    trans: false,
    weight: 1,
    surf: plan.surf,
  };
  const comp = composePlan(flipped, nd, init);
  const D = plan.surf > 0 ? faceR(nd, plan.surf) : new Float64Array(N);
  const cols = Array.from({ length: n }, (_, j) => j);
  return { U: arrivals(comp.R, D, N, cols), D };
}

/**
 * R_s of a diffuser terminal: what a Lambert return from the diffuser brings back to it, the slab turned over
 * (so the back face is the top face). With a refracting surface the return enters with the Snell density and the
 * rest (`spec` of it) goes back to the diffuser as a specular reflection; without one it enters directly.
 */
function diffuserReturn(
  plan: Plan,
  nd: Nodes,
  ri: number,
  init: number,
): number {
  const N = nd.N;
  const n = nd.n;
  const spec = plan.term.spec ?? 1;
  const { U, D } = returnArrivals(plan, nd, ri, init);
  const f = new Float64Array(n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < N; i++) f[j] += (1 - D[i]) * U[i * n + j];
  if (plan.surf > 0) {
    const q = airEntry(nd, plan.surf);
    let out = 0;
    let enter = 0;
    for (let j = 0; j < n; j++) {
      out += q[j] * f[j];
      enter += q[j];
    }
    return spec * (1 - enter) + out;
  }
  let out = 0;
  for (let j = 0; j < n; j++) out += 2 * nd.mu[j] * nd.w[j] * f[j];
  return out;
}

/**
 * The exit directions of the diffuser terminal's return leg R_s (stage 3C, the return-leg window factor): the same
 * quantity as `diffuserReturn`, but per exit state i of the adding-doubling grid instead of summed. The Lambert return
 * of the diffuser enters the turned-over slab (Snell density `q`, or the node density without a surface) and the part
 * that is reflected leaves the same face; `flux[i]` is what leaves in the state i, `cosAir[i]` its cosine in air
 * (Snell's law when the input has a refracting surface). `specular` is the share of the return that the face reflects
 * specularly without entering, `spec (1 - enter)`: its landing on the window is already in `spec` (the input's
 * `specular`, the view factor at twice the gap), so it carries no further reach. flux sums to the diffuse part of
 * `adValue(inp).diffuser.rs`, and flux plus `specular` to all of it.
 */
export function adReturnExitDistribution(
  inp: KernelInput,
  opts: ADOptions = {},
): { cosAir: number[]; flux: number[]; specular: number } {
  const nd = getNodes(
    opts.n ?? 16,
    opts.cone ?? 6,
    inp.geometry.psi,
    inp.surface?.n ?? 0,
  );
  const plans = plansOf(inp, []);
  const N = nd.N;
  const n = nd.n;
  const flux = new Float64Array(N);
  let specular = 0;
  for (const plan of plans) {
    if (plan.term.kind !== 'diffuser')
      throw new Error('adReturnExitDistribution: a diffuser terminal');
    const { U, D } = returnArrivals(plan, nd, inp.ri, opts.init ?? 0.01);
    const q =
      plan.surf > 0
        ? airEntry(nd, plan.surf)
        : Float64Array.from({ length: n }, (_, j) => 2 * nd.mu[j] * nd.w[j]);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < N; i++)
        flux[i] += plan.weight * q[j] * (1 - D[i]) * U[i * n + j];
    if (plan.surf > 0) {
      let enter = 0;
      for (let j = 0; j < n; j++) enter += q[j];
      specular += plan.weight * (plan.term.spec ?? 1) * (1 - enter);
    }
  }
  const sn = inp.surface?.n ?? 0;
  const cosAir = Array.from(nd.mu, (m) =>
    sn > 1 ? Math.sqrt(Math.max(0, 1 - sn * sn * (1 - m * m))) : m,
  );
  return { cosAir, flux: Array.from(flux), specular };
}

function evalPlan(plan: Plan, nd: Nodes, ri: number, init: number): number {
  if (plan.surf > 0) return evalPlanSurf(plan, nd, init);
  const N = nd.N;
  const n = nd.n;
  const comp = composePlan(plan, nd, init);
  // top surface: arrivals u = (I - ri R)^-1 R e_c; a fraction ri goes back down, the rest leaves
  const K = nd.K;
  const Rc = new Float64Array(N * K);
  for (let i = 0; i < N; i++)
    for (let k = 0; k < K; k++) Rc[i * K + k] = comp.R[i * N + n + k];
  const U = solve(iMinus(comp.R, ri, N), Rc, N, K);
  let value = 0;
  for (let k = 0; k < K; k++) {
    let f = 0;
    if (!plan.trans) {
      for (let i = 0; i < N; i++) f += U[i * K + k];
      f *= 1 - ri;
    } else {
      // down-going at the top plane: e_c + ri u; transmitted = 1^T T (that)
      for (let i = 0; i < N; i++) {
        let s = comp.T[i * N + n + k];
        for (let j = 0; j < N; j++) s += comp.T[i * N + j] * ri * U[j * K + k];
        f += s;
      }
    }
    value += nd.cw[k] * f;
  }
  return value;
}

/** Deterministic value of one channel of a kernel input (see the header for what is exact). */
export function adValue(inp: KernelInput, opts: ADOptions = {}): ADResult {
  const notes: string[] = [];
  const nd = getNodes(
    opts.n ?? 16,
    opts.cone ?? 6,
    inp.geometry.psi,
    inp.surface?.n ?? 0,
  );
  const plans = plansOf(inp, notes);
  const init = opts.init ?? 0.01;
  let value = 0;
  let diffuser: ADResult['diffuser'];
  for (const p of plans) {
    let v = evalPlan(p, nd, inp.ri, init);
    if (p.term.kind === 'diffuser') {
      const rs = diffuserReturn(p, nd, inp.ri, init);
      diffuser = { ts: v, rs };
      v = v / (1 - p.term.r * rs);
    }
    value += p.weight * v;
  }
  const uniq = [...new Set(notes)];
  return {
    value,
    exact: uniq.length === 0,
    notes: uniq,
    ...(diffuser && { diffuser }),
  };
}

/**
 * The exit-direction distribution of the first arrival of a transmit slab (stage 3C, the window factor of the
 * diffuser terminal, viewFactor.ts): per angular state i of the adding-doubling grid (the real nodes and the camera
 * cone's extra states), the cosine of the direction in air (Snell's law when the input has a refracting surface,
 * else the node's own cosine) and the flux that leaves the underside in it. The fluxes sum to T_s, which is what
 * `adValue` gives for the same input with the diffuser's r = 0 (or `escape`): a test pins that.
 */
export function adExitDistribution(
  inp: KernelInput,
  opts: ADOptions = {},
): { cosAir: number[]; flux: number[] } {
  const nd = getNodes(
    opts.n ?? 16,
    opts.cone ?? 6,
    inp.geometry.psi,
    inp.surface?.n ?? 0,
  );
  const plans = plansOf(inp, []);
  const N = nd.N;
  const n = nd.n;
  const K = nd.K;
  const flux = new Float64Array(N);
  for (const plan of plans) {
    if (!plan.trans) throw new Error('adExitDistribution: a transmit slab');
    const comp = composePlan(plan, nd, opts.init ?? 0.01);
    let D: Float64Array;
    let U: Float64Array;
    if (plan.surf > 0) {
      D = faceR(nd, plan.surf);
      U = arrivals(
        comp.R,
        D,
        N,
        Array.from({ length: K }, (_, k) => n + k),
      );
    } else {
      D = new Float64Array(N).fill(inp.ri);
      const Rc = new Float64Array(N * K);
      for (let i = 0; i < N; i++)
        for (let k = 0; k < K; k++) Rc[i * K + k] = comp.R[i * N + n + k];
      U = solve(iMinus(comp.R, inp.ri, N), Rc, N, K);
    }
    for (let k = 0; k < K; k++)
      for (let i = 0; i < N; i++) {
        let s = comp.T[i * N + n + k];
        for (let j = 0; j < N; j++)
          s += comp.T[i * N + j] * D[j] * U[j * K + k];
        flux[i] += plan.weight * nd.cw[k] * s;
      }
  }
  const sn = inp.surface?.n ?? 0;
  const cosAir = Array.from(nd.mu, (m) =>
    sn > 1 ? Math.sqrt(Math.max(0, 1 - sn * sn * (1 - m * m))) : m,
  );
  return { cosAir, flux: Array.from(flux) };
}

/**
 * Transmittance of a transmit slab for diffuse (cosine weighted) light from the front, to everything behind: the
 * quantity that is the same for a slab and the slab turned over (reciprocity). With a refracting surface the diffuse
 * light enters with the Snell density and the entry loss; without it, directly. A test oracle (stage 3C).
 */
export function adDiffuseTransmittance(
  inp: KernelInput,
  opts: ADOptions = {},
): number {
  const nd = getNodes(
    opts.n ?? 16,
    opts.cone ?? 6,
    inp.geometry.psi,
    inp.surface?.n ?? 0,
  );
  const plan = plansOf(inp, [])[0];
  if (!plan.trans) throw new Error('adDiffuseTransmittance: a transmit slab');
  const N = nd.N;
  const n = nd.n;
  const comp = composePlan(plan, nd, opts.init ?? 0.01);
  const D =
    plan.surf > 0 ? faceR(nd, plan.surf) : new Float64Array(N).fill(inp.ri);
  const cols = Array.from({ length: n }, (_, j) => j);
  const U = arrivals(comp.R, D, N, cols);
  const q =
    plan.surf > 0
      ? airEntry(nd, plan.surf)
      : Float64Array.from({ length: n }, (_, j) => 2 * nd.mu[j] * nd.w[j]);
  let total = 0;
  for (let j = 0; j < n; j++) {
    let f = 0;
    for (let i = 0; i < N; i++) {
      let s = comp.T[i * N + j];
      for (let l = 0; l < N; l++) s += comp.T[i * N + l] * D[l] * U[l * n + j];
      f += s;
    }
    total += q[j] * f;
  }
  return total;
}

/** Whether the input is a stack of parallel layers (so AD is exact), without solving it. */
export function adIsExact(inp: KernelInput): boolean {
  const notes: string[] = [];
  plansOf(inp, notes);
  return notes.length === 0;
}

/** Drop the layer cache (speed measurements, memory). */
export function clearADCache(): void {
  layerCache.clear();
}

/** First solid region of a chain and whether only solids (and the terminal) follow it. */
function homogeneousTail(b: Backing): boolean {
  const regions = compileChain(b, 1).regions;
  const i = regions.findIndex((r) => r.type === 'solid');
  return i >= 0 && regions.slice(i).every((r) => r.type === 'solid');
}

/** The material of the first solid region of a geometry's backing (a window: its own side), or -1. */
export function tailMaterial(geo: ObsGeometry): number {
  const win = geo.window;
  let b: Backing;
  if (win && 'xEdge' in win)
    b = (win.x0 + win.x1) / 2 < win.xEdge ? win.left : win.right;
  else b = isZCore(geo.backing) ? geo.backing.above : geo.backing;
  return compileChain(b, 1).regions.find((r) => r.type === 'solid')?.mat ?? -1;
}

/**
 * Reflection operators of the homogeneous tails of an input's layouts (kernel `tail`), or undefined when it has none
 * (a gap or far wall behind the first solid, a staircase, transmit mode). Windows give one per side.
 */
export function adTail(
  inp: KernelInput,
  opts: ADOptions = {},
): KernelInput['tail'] | undefined {
  const geo = inp.geometry;
  const top = geo.mode === 'top' || geo.theta <= 0;
  if (geo.mode === 'transmit' || (!top && geo.theta < 89.999)) return undefined;
  const n = opts.n ?? 16;
  const nd = getNodes(n, 1, 0);
  const one = (b: Backing): TailOp | undefined => {
    if (!homogeneousTail(b)) return undefined;
    const plan = planFor(inp, b, 1, [], true);
    const comp = composePlan(plan, nd, opts.init ?? 0.01);
    const N = nd.N;
    const R = new Float64Array(n * n);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) R[i * n + j] = comp.R[i * N + j];
    const edge = new Float64Array(n + 1);
    const cq = new Float64Array(n);
    let acc = 0;
    let qa = 0;
    for (let i = 0; i < n; i++) {
      edge[i] = acc;
      acc += nd.w[i];
      qa += nd.w[i];
      cq[i] = qa;
    }
    edge[n] = 1;
    for (let i = 0; i < n; i++) cq[i] /= qa;
    return {
      n,
      mu: nd.mu.slice(0, n),
      w: nd.w.slice(0, n),
      edge,
      cq,
      R,
    };
  };
  const win = geo.window;
  if (win && 'xEdge' in win) {
    const a = one(win.left);
    const b = one(win.right);
    return a || b ? { a, b } : undefined;
  }
  if (isZCore(geo.backing)) {
    if (top) {
      const a = one(geo.backing.above);
      return a ? { a } : undefined;
    }
    const a = one(geo.backing.below);
    const b = one(geo.backing.above);
    return a || b ? { a, b } : undefined;
  }
  const a = one(geo.backing);
  return a ? { a } : undefined;
}
