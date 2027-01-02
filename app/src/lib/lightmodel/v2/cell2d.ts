/**
 * Deterministic 2D discrete-ordinates (S_N) solver on one periodic unit cell of the wall cross-section, for the
 * face rows at 90 degrees (plan steps 1-2 of project/research/deterministic-rte-nonflat.md). It evaluates what
 * `runKernel` estimates for a face row (wall, skin over a K or W core, wall facing a far wall across a gap), as a
 * noise-free function of the same `KernelInput`, together with exact derivatives of the discrete solution with
 * respect to every material's mu_t and albedo and to ri from one adjoint solve.
 *
 * Geometry (kernel.ts, face mode, theta = 90): x is depth, z is the build direction, the medium is invariant along y
 * and periodic in z with period P = layer. The printed region is a stack of sub-layers (z) over the depth [0, D),
 * then a chain of backings: a solid core (homogeneous), a free gap and a far wall (a second laminate) before an
 * escape, or (vertical walls only) a specular mirror of reflectance r directly behind the printed region (the fit's
 * interior: ux -> -ux at x = D, weight r). The outer plane x = 0 reflects with probability ri (specular, ux -> -ux), else the photon escapes and is
 * counted. A medium -> gap boundary reflects with ri from the printed side only (both walls); the gap moves a ray by
 * G uz / ux along z (modulo P), an exact shift of each ordinate's face data. No entry loss.
 *
 * Method: isotropic scattering (g = 0 only; other g throws), upwind discontinuous Galerkin with bilinear (Q1, nodal)
 * elements on a conforming tensor mesh whose z faces follow the sub-layers and whose x faces follow the regions.
 * Ordinates: product quadrature, Gauss-Legendre nodes of mu = |ux| (the same nodes as ad.ts, so the AD tail operator
 * couples directly) times midpoint azimuths over (0, pi) (y symmetry doubles them). The camera cone is a set of
 * beam ordinates (like AD's extra states): they carry the unscattered input and its reflections, receive no
 * scattering and add their amplitude to the scalar flux. By linearity their cone weights are applied in one solve.
 * Beams only feed beams (outer plane, mirror, wrap), so behind a mirror and on roofs they are solved once outside
 * the iteration of the scattering ordinates and their scalar flux enters it as a fixed source.
 * A homogeneous tail (the core beyond a buffer of the backing) enters as the AD reflection operator at the end of
 * the cell (lateral mode 0): flux leaving through the end plane returns uniformly in z and azimuth.
 *
 * Solution: unknowns are the nodal scalar flux and every lagged inflow boundary datum (periodic z wrap, outer
 * plane, gap, tail); one fixed-point map G = (sweeps of all ordinates, boundary maps), solved as (I - G) y = s by
 * GMRES. Adjoint: (I - G)^T mu = c with transposed sweeps (reverse order, transposed element blocks); then one
 * more reverse pass accumulates dJ/dp = mu^T dG/dp y + ... for mu_t, albedo and ri. The tail's own dependence on
 * its material is added by central differences of the (cheap) AD operator.
 */
import { gaussLegendre01, adTail } from './ad';
import { buildRoofOps, type RoofOps } from './cellroof';
import { COSC } from '../mc';
import type { Backing, KernelInput, KernelStack, TailOp, ZCore } from './types';

const SIN2 = 1 - COSC * COSC;
const FOUR_PI = 4 * Math.PI;
const TWO_PI = 2 * Math.PI;

export interface CellOptions {
  /** Polar nodes (Gauss-Legendre in |ux|) per hemisphere; also the tail operator's size. Default 10. */
  n?: number;
  /** Azimuths over (0, pi) per polar node. Default 10. */
  nPhi?: number;
  /** Clustering exponent of the azimuth rule at uz = 0 (1 = plain Gauss-Legendre in phi). Default 3. */
  phiP?: number;
  /** Cone quadrature: nodes in sin^2 and in azimuth over (0, pi). Default 4 x 8. */
  coneNs?: number;
  conePh?: number;
  /** Thickness of the core meshed behind the printed region before the AD tail takes over, mm. Default 0.3. */
  buffer?: number;
  /** z elements: at most hz mm (default 0.03) and at most tauZ optical depths (default 0.1) per sub-layer element. */
  hz?: number;
  tauZ?: number;
  /** growth of the z elements from both faces of a sub-layer inward (tauZ: the first element); absent: uniform */
  rhoZ?: number;
  /**
   * camera cone in disk coordinates (v = uz, y = uy) instead of polar ones, split at uz = 0: conePh / 2 nodes in v on
   * each side (conePh even), coneNs in y >= 0. Vertical walls seen at psi = 0 only; anything else throws.
   */
  coneDisk?: boolean;
  /**
   * x cells: the first cell of every region has at most tau0 optical depths (default 0.1), cells grow by rho
   * (default 1.3) up to tauX optical depths (default none) and hx mm (default 0.1).
   */
  tau0?: number;
  tauX?: number;
  rho?: number;
  hx?: number;
  /** GMRES relative tolerance (default 1e-6), restart length (40) and maximum matvecs (400). */
  tol?: number;
  restart?: number;
  maxIter?: number;
  /** mu_t per material used for the mesh sizing only (default the input's): freezes the mesh for finite differences. */
  meshMut?: ArrayLike<number>;
  /** Roofs and mirror: solve the passive camera beams once outside the S_N iteration (default true). */
  decouple?: boolean;
  /** Also solve the adjoint and return derivatives. */
  grad?: boolean;
}

export interface CellResult {
  value: number;
  /** d value / d mut and d albedo of each kernel material (index = material id). */
  dMut?: Float64Array;
  dAlb?: Float64Array;
  dRi?: number;
  /** GMRES matvecs of the forward and adjoint solves. */
  iters: number;
  itersAdj: number;
  /** wall time, ms */
  msSetup: number;
  msFwd: number;
  msAdj: number;
  /** mesh and ordinate counts */
  nx: number;
  nz: number;
  nOrd: number;
}

function isZCore(b: Backing | ZCore): b is ZCore {
  return 'zSplit' in b;
}

/** Cell edges of a slab of length L: first cell h0, growing by rho up to hmax, the last cells rescaled to fit. */
function gradedEdges(
  L: number,
  h0: number,
  rho: number,
  hmax: number,
): number[] {
  const hs: number[] = [];
  let acc = 0;
  let h = Math.min(h0, hmax);
  while (acc + h < L - 1e-12 && hs.length < 2000) {
    hs.push(h);
    acc += h;
    h = Math.min(h * rho, hmax);
  }
  // distribute what is left over the cells so that none is below half of its neighbour
  const left = L - acc;
  if (left < 0.5 * (hs[hs.length - 1] ?? left) && hs.length)
    hs[hs.length - 1] += left;
  else hs.push(left);
  const out = [0];
  let c = 0;
  for (const v of hs) {
    c += v;
    out.push(c);
  }
  out[out.length - 1] = L;
  return out;
}

function matAtStack(st: KernelStack, zz: number): number {
  const n = st.mat.length;
  for (let k = 0; k < n; k++) if (zz < st.zend[k]) return st.mat[k];
  return st.mat[n - 1];
}

interface Slab {
  kind: 'main' | 'far' | 'solid';
  len: number;
  mat: number;
  stack?: KernelStack;
}

interface Parsed {
  slabs: Slab[];
  gapBefore: number; // index of the slab that follows the gap, -1 if none
  gap: number;
  /** reflectance of the mirror behind the printed region, 0 without one */
  mirrorR: number;
  tailBacking?: Backing;
  tailMats: number[];
}

function parse(inp: KernelInput, buffer: number): Parsed {
  const geo = inp.geometry;
  if (geo.mode !== 'face') throw new Error('cell2d: face rows only');
  if (isZCore(geo.backing) || geo.window)
    throw new Error('cell2d: z-split cores and windows are not supported');
  const stack = inp.stack;
  const slabs: Slab[] = [{ kind: 'main', len: geo.depth, mat: -1, stack }];
  let gapBefore = -1;
  let gap = 0;
  let mirrorR = 0;
  const solids: { mat: number; len: number }[] = [];
  let b: Backing = geo.backing;
  for (let guard = 0; guard < 32; guard++) {
    if (b.kind === 'escape') break;
    if (b.kind === 'mirror') {
      if (solids.length) throw new Error('cell2d: a mirror behind a solid');
      mirrorR = b.r ?? inp.rback ?? 1;
      break;
    }
    if (b.kind === 'solid') {
      solids.push({ mat: b.material, len: b.thickness });
      b = b.then;
    } else if (b.kind === 'cavity') {
      if (solids.length) throw new Error('cell2d: cavity behind a solid');
      gap = b.gap;
      gapBefore = slabs.length;
      slabs.push({
        kind: 'far',
        len: b.farWall.depth,
        mat: -1,
        stack: inp.farStack ?? stack,
      });
      if (b.then.kind !== 'escape')
        throw new Error('cell2d: only an escape behind a far wall');
      break;
    } else throw new Error(`cell2d: backing ${b.kind} not supported`);
  }
  let rem = buffer;
  const rest: { mat: number; len: number }[] = [];
  for (const s of solids) {
    const take = Math.min(s.len, Math.max(rem, 0));
    if (take > 1e-9) slabs.push({ kind: 'solid', len: take, mat: s.mat });
    rem -= take;
    if (s.len - take > 1e-9) rest.push({ mat: s.mat, len: s.len - take });
  }
  let tailBacking: Backing | undefined;
  if (rest.length) {
    let t: Backing = { kind: 'escape' };
    for (let i = rest.length - 1; i >= 0; i--)
      t = {
        kind: 'solid',
        material: rest[i].mat,
        thickness: rest[i].len,
        then: t,
      };
    tailBacking = t;
  }
  return {
    slabs,
    gapBefore,
    gap,
    mirrorR,
    tailBacking,
    tailMats: [...new Set(rest.map((r) => r.mat))],
  };
}

/** 4x4 inverse by Gauss-Jordan with partial pivoting; a is read at offset ao (row-major), the inverse written at oo. */
const WORK = new Float64Array(32);
function invert4(a: Float64Array, ao: number, out: Float64Array, oo: number) {
  const w = WORK;
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      w[i * 8 + j] = a[ao + i * 4 + j];
      w[i * 8 + 4 + j] = i === j ? 1 : 0;
    }
  }
  for (let c = 0; c < 4; c++) {
    let p = c;
    let best = Math.abs(w[c * 8 + c]);
    for (let r = c + 1; r < 4; r++) {
      const v = Math.abs(w[r * 8 + c]);
      if (v > best) {
        best = v;
        p = r;
      }
    }
    if (p !== c)
      for (let j = 0; j < 8; j++) {
        const t = w[c * 8 + j];
        w[c * 8 + j] = w[p * 8 + j];
        w[p * 8 + j] = t;
      }
    const d = 1 / w[c * 8 + c];
    for (let j = 0; j < 8; j++) w[c * 8 + j] *= d;
    for (let r = 0; r < 4; r++) {
      if (r === c) continue;
      const f = w[r * 8 + c];
      if (f === 0) continue;
      for (let j = 0; j < 8; j++) w[r * 8 + j] -= f * w[c * 8 + j];
    }
  }
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) out[oo + i * 4 + j] = w[i * 8 + 4 + j];
}

interface Ord {
  ux: number;
  uy: number;
  uz: number;
  /** weight in the scalar flux */
  wphi: number;
  /** weight in energy flux through a plane */
  wout: number;
  scat: number;
  mirror: number;
  /** ordinate with uz flipped (roofs) */
  mirZ: number;
  /** inflow amplitude at the outer plane (beams, ux > 0) */
  src: number;
  /** polar node index (S_N ordinates), -1 for a beam */
  node: number;
}

/** Sparse matrix in coordinate form. */
interface Coo {
  row: Int32Array;
  col: Int32Array;
  val: Float64Array;
}

export interface Cell {
  /** forward solve and value */
  run(): CellResult;
}

/** Solve A x = b by restarted GMRES, x0 = 0. Returns the matvec count. */
function gmres(
  matvec: (x: Float64Array, out: Float64Array) => void,
  b: Float64Array,
  x: Float64Array,
  tol: number,
  restart: number,
  maxIter: number,
): number {
  const n = b.length;
  x.fill(0);
  const bn = Math.sqrt(b.reduce((a, v) => a + v * v, 0));
  if (bn === 0) return 0;
  const V: Float64Array[] = [];
  for (let i = 0; i <= restart; i++) V.push(new Float64Array(n));
  const H = new Float64Array((restart + 1) * restart);
  const cs = new Float64Array(restart);
  const sn = new Float64Array(restart);
  const g = new Float64Array(restart + 1);
  const w = new Float64Array(n);
  let total = 0;
  const r = new Float64Array(n);
  for (;;) {
    // residual
    matvec(x, w);
    total++;
    let beta = 0;
    for (let i = 0; i < n; i++) {
      r[i] = b[i] - w[i];
      beta += r[i] * r[i];
    }
    beta = Math.sqrt(beta);
    if (beta <= tol * bn || total >= maxIter) return total;
    for (let i = 0; i < n; i++) V[0][i] = r[i] / beta;
    g.fill(0);
    g[0] = beta;
    let k = 0;
    for (; k < restart && total < maxIter; k++) {
      matvec(V[k], w);
      total++;
      for (let j = 0; j <= k; j++) {
        let h = 0;
        const vj = V[j];
        for (let i = 0; i < n; i++) h += w[i] * vj[i];
        H[j * restart + k] = h;
        for (let i = 0; i < n; i++) w[i] -= h * vj[i];
      }
      let hn = 0;
      for (let i = 0; i < n; i++) hn += w[i] * w[i];
      hn = Math.sqrt(hn);
      H[(k + 1) * restart + k] = hn;
      if (hn > 0) for (let i = 0; i < n; i++) V[k + 1][i] = w[i] / hn;
      for (let j = 0; j < k; j++) {
        const t = cs[j] * H[j * restart + k] + sn[j] * H[(j + 1) * restart + k];
        H[(j + 1) * restart + k] =
          -sn[j] * H[j * restart + k] + cs[j] * H[(j + 1) * restart + k];
        H[j * restart + k] = t;
      }
      const a = H[k * restart + k];
      const bb = H[(k + 1) * restart + k];
      const rr = Math.hypot(a, bb);
      cs[k] = rr > 0 ? a / rr : 1;
      sn[k] = rr > 0 ? bb / rr : 0;
      H[k * restart + k] = rr;
      H[(k + 1) * restart + k] = 0;
      g[k + 1] = -sn[k] * g[k];
      g[k] = cs[k] * g[k];
      if (Math.abs(g[k + 1]) <= tol * bn) {
        k++;
        break;
      }
    }
    // back substitution
    const yv = new Float64Array(k);
    for (let i = k - 1; i >= 0; i--) {
      let s = g[i];
      for (let j = i + 1; j < k; j++) s -= H[i * restart + j] * yv[j];
      yv[i] = s / H[i * restart + i];
    }
    for (let j = 0; j < k; j++) {
      const vj = V[j];
      const c = yv[j];
      for (let i = 0; i < n; i++) x[i] += c * vj[i];
    }
    if (total >= maxIter) {
      matvec(x, w);
      return total;
    }
  }
}

/**
 * Build the discrete problem of one kernel input (one channel) and return a solver. The mesh, ordinates and
 * element inverses are built once; `run` solves forward (and adjoint with `grad`).
 */
export function buildCell(inp: KernelInput, opts: CellOptions = {}): Cell {
  // roofs: fewer polar nodes, same azimuths (project/research/cell-gate/roof-adjoint-cost.md)
  const roofDefault =
    inp.geometry.mode === 'face' && inp.geometry.theta < 89.999;
  const n = opts.n ?? (roofDefault ? 6 : 10);
  const nPhi = opts.nPhi ?? 10;
  const geo = inp.geometry;
  const P = geo.layer;
  const ri = inp.ri;
  const mats = inp.materials;
  const nm = mats.mut.length;
  const meshMut = opts.meshMut ?? mats.mut;
  const parsed = parse(inp, opts.buffer ?? 0.3);
  const roof = geo.theta < 89.999;
  const mirrorR = parsed.mirrorR;
  if (roof && mirrorR > 0)
    throw new Error('cell2d: roofs: no mirror end plane');
  const wst = roof ? P / Math.tan((geo.theta * Math.PI) / 180) : 0;
  const Lpl = Math.sqrt(P * P + wst * wst);
  if (
    roof &&
    parsed.gapBefore >= 0 &&
    parsed.slabs.some((q) => q.kind === 'solid')
  )
    throw new Error('cell2d: roofs: a cavity or a solid core, not both');

  // ---- mesh
  const xe: number[] = [0];
  const slabStartCell: number[] = [];
  let gapCol = -1;
  let xpos = 0;
  const colSlab: number[] = [];
  const sigmaMaxOf = (sl: Slab): number => {
    if (sl.kind === 'solid') return meshMut[sl.mat];
    let v = 0;
    for (const k of (sl.stack as KernelStack).mat) v = Math.max(v, meshMut[k]);
    return v;
  };
  parsed.slabs.forEach((sl, si) => {
    const sg = Math.max(sigmaMaxOf(sl), 1e-3);
    const ed = gradedEdges(
      sl.len,
      (opts.tau0 ?? 0.1) / sg,
      opts.rho ?? 1.3,
      Math.min((opts.tauX ?? Infinity) / sg, opts.hx ?? 0.1),
    );
    if (si === parsed.gapBefore) gapCol = xe.length - 1;
    slabStartCell.push(xe.length - 1);
    for (let k = 1; k < ed.length; k++) {
      xe.push(xpos + ed[k]);
      colSlab.push(si);
    }
    xpos += sl.len;
  });
  if (roof) {
    // the strip's top and bottom change between contact and exposed at w and (end of a solid block) - w
    const dMain = parsed.slabs[0].len;
    const blocks: [number, number][] =
      parsed.gapBefore >= 0
        ? [
            [0, dMain],
            [dMain, dMain + parsed.slabs[1].len],
          ]
        : [[0, parsed.slabs.reduce((q, sl) => q + sl.len, 0)]];
    const extra: number[] = [];
    const extra2: number[] = [];
    if (parsed.gapBefore >= 0 && parsed.gap < wst) {
      // a block over the far wall (and the far wall under the block) is still contact: cuts where it starts
      extra.push(dMain + parsed.gap - wst);
      extra2.push(dMain + wst - parsed.gap);
    }
    for (const [lo, hi] of blocks)
      for (const c of [lo + wst, hi - wst, ...(lo === 0 ? extra : extra2)]) {
        if (c <= lo + 1e-4 || c >= hi - 1e-4) continue;
        const cx = xe.findIndex(
          (e, i) => i < xe.length - 1 && e <= c && c < xe[i + 1],
        );
        if (
          cx < 0 ||
          Math.abs(c - xe[cx]) < 1e-4 ||
          Math.abs(c - xe[cx + 1]) < 1e-4
        )
          continue;
        xe.splice(cx + 1, 0, c);
        colSlab.splice(cx, 0, colSlab[cx]);
        if (gapCol > cx) gapCol++;
      }
  }
  const nx = xe.length - 1;
  // z edges: sub-layer boundaries of every stack, refined to at most hz
  const cuts = new Set<number>([0]);
  const addStack = (st: KernelStack) => {
    for (let k = 0; k < st.zend.length; k++)
      cuts.add(Math.min(P, Math.round(st.zend[k] * 1e12) / 1e12));
  };
  for (const s of parsed.slabs) if (s.stack) addStack(s.stack);
  cuts.add(P);
  const cl = [...cuts].sort((a, b) => a - b);
  const hzMax = opts.hz ?? 0.03;
  const tauZ = opts.tauZ ?? 0.1;
  const ze: number[] = [0];
  for (let k = 1; k < cl.length; k++) {
    const len = cl[k] - cl[k - 1];
    const zm = 0.5 * (cl[k] + cl[k - 1]);
    let sg = 0;
    for (const sl of parsed.slabs)
      sg = Math.max(
        sg,
        sl.kind === 'solid'
          ? 0
          : meshMut[matAtStack(sl.stack as KernelStack, zm)],
      );
    if (opts.rhoZ) {
      const half = gradedEdges(
        len / 2,
        tauZ / Math.max(sg, 1e-3),
        opts.rhoZ,
        hzMax,
      );
      for (let q = 1; q < half.length; q++) ze.push(cl[k - 1] + half[q]);
      for (let q = half.length - 2; q >= 0; q--) ze.push(cl[k] - half[q]);
      continue;
    }
    const m = Math.max(
      1,
      Math.ceil(len / hzMax - 1e-9),
      Math.ceil((sg * len) / tauZ - 1e-9),
    );
    for (let q = 1; q <= m; q++) ze.push(cl[k - 1] + (len * q) / m);
  }
  const nz = ze.length - 1;
  const nc = nx * nz;
  const hxC = new Float64Array(nx);
  const hzC = new Float64Array(nz);
  for (let i = 0; i < nx; i++) hxC[i] = xe[i + 1] - xe[i];
  for (let i = 0; i < nz; i++) hzC[i] = ze[i + 1] - ze[i];

  // materials per cell
  const matC = new Int32Array(nc);
  const sigT = new Float64Array(nc);
  const albC = new Float64Array(nc);
  for (let cx = 0; cx < nx; cx++) {
    const s = parsed.slabs[colSlab[cx]];
    for (let cz = 0; cz < nz; cz++) {
      const k =
        s.kind === 'solid'
          ? s.mat
          : matAtStack(s.stack as KernelStack, 0.5 * (ze[cz] + ze[cz + 1]));
      const e = cx * nz + cz;
      matC[e] = k;
      sigT[e] = mats.mut[k];
      albC[e] = mats.alb[k];
      if (Math.abs(mats.g[k]) > 1e-9)
        throw new Error('cell2d: g != 0 is not supported');
    }
  }
  const zw = new Float64Array(2 * nz); // z-average weights of a face trace
  for (let cz = 0; cz < nz; cz++)
    zw[2 * cz] = zw[2 * cz + 1] = hzC[cz] / (2 * P);

  // ---- ordinates
  const ords: Ord[] = [];
  const gl = gaussLegendre01(n);
  const idx = (s: number, i: number, k: number) => (s * n + i) * nPhi + k;
  // azimuth rule over (0, pi): Gauss-Legendre in s with phi = pi/2 (1 + sgn(s) |s|^p), clustering nodes at uz = 0,
  // where strips make the angular flux vary fastest
  const phiP = opts.phiP ?? 3;
  const pg = gaussLegendre01(nPhi);
  const phiK = new Float64Array(nPhi);
  const phiA = new Float64Array(nPhi);
  let phiSum = 0;
  for (let k = 0; k < nPhi; k++) {
    const sv = 2 * pg.x[k] - 1;
    phiK[k] = (Math.PI / 2) * (1 + Math.sign(sv) * Math.abs(sv) ** phiP);
    phiA[k] = pg.w[k] * phiP * Math.abs(sv) ** (phiP - 1);
    phiSum += phiA[k];
  }
  for (let k = 0; k < nPhi; k++) phiA[k] /= phiSum;
  for (const s of [1, -1])
    for (let i = 0; i < n; i++)
      for (let k = 0; k < nPhi; k++) {
        const mu = gl.x[i];
        const st = Math.sqrt(Math.max(0, 1 - mu * mu));
        const ph = phiK[k];
        const wp = gl.w[i] * TWO_PI * phiA[k];
        ords.push({
          ux: s * mu,
          uy: st * Math.sin(ph),
          uz: st * Math.cos(ph),
          wphi: wp,
          wout: wp,
          scat: 1,
          mirror: idx(s > 0 ? 1 : 0, i, k),
          mirZ: idx(s > 0 ? 0 : 1, i, nPhi - 1 - k),
          src: 0,
          node: i,
        });
      }
  const nSN = ords.length;
  // beams (camera cone)
  const cps = Math.cos((geo.psi * Math.PI) / 180);
  const sps = Math.sin((geo.psi * Math.PI) / 180);
  const cg = gaussLegendre01(opts.coneNs ?? 4);
  const np = opts.conePh ?? 8;
  const beams: {
    ux: number;
    uy: number;
    uz: number;
    wt: number;
    bn: number;
  }[] = [];
  if (opts.coneDisk) {
    if (roof || geo.psi !== 0 || np % 2)
      throw new Error(
        'cell2d: the disk cone needs a vertical wall, psi = 0 and an even conePh',
      );
    const hv = gaussLegendre01(np / 2);
    const R = Math.sqrt(SIN2);
    for (const sg of [1, -1])
      for (let b = 0; b < np / 2; b++) {
        const th = (hv.x[b] * Math.PI) / 2;
        const v = R * Math.sin(th);
        const half = R * Math.cos(th);
        for (let a = 0; a < cg.x.length; a++) {
          const uy = half * cg.x[a];
          const ux = Math.sqrt(1 - v * v - uy * uy);
          // area of the disk: dv dy
          beams.push({
            ux,
            uy,
            uz: sg * v,
            wt: hv.w[b] * half * half * cg.w[a],
            bn: ux,
          });
        }
      }
  } else {
    for (let a = 0; a < cg.x.length; a++) {
      const s2 = SIN2 * cg.x[a];
      const c0 = Math.sqrt(1 - s2);
      const r0 = Math.sqrt(s2);
      for (let b = 0; b < np; b++) {
        const ph = ((b + 0.5) * Math.PI) / np;
        const at = r0 * Math.cos(ph);
        const bn = c0 * cps - at * sps;
        const bt = c0 * sps + at * cps;
        if (bn <= 1e-6) continue;
        // face frame: normal (-P, w) / L pointing out, tangent (w, P) / L (kernel.ts launch)
        beams.push({
          ux: (P * bn + wst * bt) / Lpl,
          uy: r0 * Math.sin(ph),
          uz: (-wst * bn + P * bt) / Lpl,
          wt: (cg.w[a] * bn) / c0 / np,
          bn,
        });
      }
    }
  }
  const wsum = beams.reduce((a, b) => a + b.wt, 0);
  const tailEnabled = !!parsed.tailBacking;
  let tail: TailOp | undefined;
  if (parsed.tailBacking) {
    const t = adTail(
      {
        ...inp,
        geometry: { ...geo, backing: parsed.tailBacking, window: undefined },
      },
      { n },
    );
    tail = t?.a;
    if (!tail) throw new Error('cell2d: no tail operator');
    for (let i = 0; i < n; i++)
      if (Math.abs(tail.mu[i] - gl.x[i]) > 1e-12)
        throw new Error('cell2d: tail nodes differ from the ordinates');
  }
  const tailW: Float64Array[] = []; // beam -> node interpolation weights
  beams.forEach((bm, c) => {
    const wt = bm.wt / wsum;
    if (roof) {
      // closed under the reflections in x and in z: (+,+), (-,+), (+,-), (-,-) for the signs of (ux, uz)
      const i0 = nSN + 4 * c;
      const sg = [
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
      ];
      sg.forEach(([sx, sz], q) =>
        ords.push({
          ux: sx * bm.ux,
          uy: bm.uy,
          uz: sz * bm.uz,
          wphi: wt,
          wout: wt,
          scat: 0,
          mirror: i0 + (q ^ 1),
          mirZ: i0 + (q ^ 2),
          src: q === 0 ? 1 / bm.bn : 0,
          node: -1,
        }),
      );
      return;
    }
    const i0 = nSN + 2 * c;
    ords.push({
      ux: bm.ux,
      uy: bm.uy,
      uz: bm.uz,
      wphi: wt,
      wout: wt,
      scat: 0,
      mirror: i0 + 1,
      mirZ: i0,
      src: 1 / bm.ux,
      node: -1,
    });
    ords.push({
      ux: -bm.ux,
      uy: bm.uy,
      uz: bm.uz,
      wphi: wt,
      wout: wt,
      scat: 0,
      mirror: i0,
      mirZ: i0 + 1,
      src: 0,
      node: -1,
    });
    const wv = new Float64Array(n);
    let j0 = 0;
    while (j0 + 1 < n && gl.x[j0 + 1] < bm.ux) j0++;
    j0 = Math.min(Math.max(j0 - 1, 0), Math.max(n - 4, 0));
    const jn = Math.min(4, n);
    for (let a = 0; a < jn; a++) {
      let l = 1;
      for (let b = 0; b < jn; b++)
        if (b !== a)
          l *= (bm.ux - gl.x[j0 + b]) / (gl.x[j0 + a] - gl.x[j0 + b]);
      wv[j0 + a] = l;
    }
    tailW[i0] = wv;
  });
  const M = ords.length;
  /** active ordinates [wLo, wHi): the S_N ordinates, the camera beams, or all */
  let wLo = 0;
  let wHi = M;

  // ---- layout of vectors
  const S1 = 2 * nz;
  const SW = 2 * nx;
  const SB = 2 * S1 + SW; // slots per ordinate: outer/end, gap, wrap
  const ny = nc * 4 + M * SB;
  const bOff = (m: number) => nc * 4 + m * SB;
  // traces per ordinate: F (left face of column 0), G1 (right face of gapCol-1), G2 (left face of gapCol), E (right
  // face of last column), T (top face of last row), B (bottom face of row 0)
  const TS = 4 * S1 + 2 * SW;
  const tF = 0;
  const tG1 = S1;
  const tG2 = 2 * S1;
  const tE = 3 * S1;
  const tT = 4 * S1;
  const tB = 4 * S1 + SW;

  // ---- element data
  const Mel = new Float64Array(nc * 16);
  for (let cx = 0; cx < nx; cx++)
    for (let cz = 0; cz < nz; cz++) {
      const e = cx * nz + cz;
      const hx = hxC[cx];
      const hz = hzC[cz];
      for (let a = 0; a < 4; a++)
        for (let b = 0; b < 4; b++) {
          const mz = (hz / 6) * (a >> 1 === b >> 1 ? 2 : 1);
          const mx = (hx / 6) * ((a & 1) === (b & 1) ? 2 : 1);
          Mel[e * 16 + a * 4 + b] = mz * mx;
        }
    }
  // local inverses
  const Ainv = new Float64Array(M * nc * 16);
  const Atmp = new Float64Array(16);
  for (let m = 0; m < M; m++) {
    const o = ords[m];
    const ixIn = o.ux > 0 ? 0 : 1;
    const izIn = o.uz >= 0 ? 0 : 1;
    for (let cx = 0; cx < nx; cx++)
      for (let cz = 0; cz < nz; cz++) {
        const e = cx * nz + cz;
        const hx = hxC[cx];
        const hz = hzC[cz];
        for (let a = 0; a < 4; a++) {
          const iza = a >> 1;
          const ixa = a & 1;
          for (let b = 0; b < 4; b++) {
            const izb = b >> 1;
            const ixb = b & 1;
            const mz = (hz / 6) * (iza === izb ? 2 : 1);
            const mx = (hx / 6) * (ixa === ixb ? 2 : 1);
            const dx = ixb === 1 ? 0.5 : -0.5;
            const dz = izb === 1 ? 0.5 : -0.5;
            let v = sigT[e] * mz * mx + o.ux * mz * dx + o.uz * dz * mx;
            if (ixa === ixIn && ixb === ixIn) v += Math.abs(o.ux) * mz;
            if (iza === izIn && izb === izIn && o.uz !== 0)
              v += Math.abs(o.uz) * mx;
            Atmp[a * 4 + b] = v;
          }
        }
        invert4(Atmp, 0, Ainv, (m * nc + e) * 16);
      }
  }

  // ---- gap shift operators (L2 projection of a z-shifted periodic piecewise-linear trace)
  const shifts: (Coo | undefined)[] = new Array(M);
  if (gapCol >= 0) {
    const g2 = [0.5 - 0.5 / Math.sqrt(3), 0.5 + 0.5 / Math.sqrt(3)];
    for (let m = 0; m < M; m++) {
      const o = ords[m];
      if (o.ux === 0) continue;
      let s = (parsed.gap * o.uz) / o.ux;
      s -= Math.floor(s / P) * P;
      const row: number[] = [];
      const col: number[] = [];
      const val: number[] = [];
      for (let t = 0; t < nz; t++) {
        const at = ze[t];
        const ht = hzC[t];
        const bl = new Float64Array(2 * 2 * nz * 3); // accumulate S[(i), (e,j)] with offsets k
        const acc = new Map<number, number>();
        for (let eIdx = 0; eIdx < nz; eIdx++)
          for (let kk = -1; kk <= 1; kk++) {
            const ae = ze[eIdx] + s + kk * P;
            const he = hzC[eIdx];
            const lo = Math.max(at, ae);
            const hi = Math.min(at + ht, ae + he);
            if (hi - lo < 1e-14) continue;
            for (let q = 0; q < 2; q++) {
              const z = lo + (hi - lo) * g2[q];
              const wq = (hi - lo) * 0.5;
              const xt = (z - at) / ht;
              const xe2 = (z - ae) / he;
              const pt = [1 - xt, xt];
              const pe = [1 - xe2, xe2];
              for (let i = 0; i < 2; i++)
                for (let j = 0; j < 2; j++) {
                  const key = (i * nz + eIdx) * 2 + j;
                  acc.set(key, (acc.get(key) ?? 0) + wq * pt[i] * pe[j]);
                }
            }
          }
        void bl;
        // multiply by the inverse mass of the target element: (2/h) [2 -1; -1 2]
        const minv = [
          [4 / ht, -(2 / ht)],
          [-(2 / ht), 4 / ht],
        ];
        const tmp = new Map<number, number>();
        for (const [key, v] of acc) {
          const j = key & 1;
          const eIdx = (key >> 1) % nz;
          const i = Math.floor(key / 2 / nz);
          for (let i2 = 0; i2 < 2; i2++) {
            const rr = 2 * t + i2;
            const kk2 = rr * (2 * nz) + 2 * eIdx + j;
            tmp.set(kk2, (tmp.get(kk2) ?? 0) + minv[i2][i] * v);
          }
        }
        for (const [key, v] of tmp) {
          row.push(Math.floor(key / (2 * nz)));
          col.push(key % (2 * nz));
          val.push(v);
        }
      }
      shifts[m] = {
        row: Int32Array.from(row),
        col: Int32Array.from(col),
        val: Float64Array.from(val),
      };
    }
  }

  // ---- working arrays
  const psi = new Float64Array(M * nc * 4);
  const rbar = new Float64Array(M * nc * 4);
  const tr = new Float64Array(M * TS);
  const trb = new Float64Array(M * TS);
  const Ejn = new Float64Array(n);
  const Ejb = new Float64Array(n);
  const ERb = new Float64Array(n);
  const tmpv = new Float64Array(S1);
  const phiTmp = new Float64Array(nc * 4);
  const sVec = new Float64Array(ny);
  let rops: RoofOps | undefined;
  if (roof) {
    // physical x of the cells (the far wall sits behind the gap)
    const xLo = new Float64Array(nx);
    const xHi = new Float64Array(nx);
    for (let cx = 0; cx < nx; cx++) {
      const sh = gapCol >= 0 && cx >= gapCol ? parsed.gap : 0;
      xLo[cx] = xe[cx] + sh;
      xHi[cx] = xe[cx + 1] + sh;
    }
    const hasGap = parsed.gapBefore >= 0;
    const D = hasGap
      ? parsed.slabs[0].len
      : parsed.slabs.reduce((q, sl) => q + sl.len, 0);
    rops = buildRoofOps({
      P,
      w: wst,
      D,
      G: hasGap ? parsed.gap : 0,
      X: hasGap ? D + parsed.gap + parsed.slabs[1].len : D,
      xLo,
      xHi,
      ze,
      ords: ords.map((o) => ({
        ux: o.ux,
        uz: o.uz,
        src: o.src,
        mirX: o.mirror,
        mirZ: o.mirZ,
        wout: o.wout,
      })),
      TS,
      tF,
      tG1,
      tG2,
      tT,
      tB,
      Lplane: Lpl,
      slotOff: bOff,
      S1,
    });
    for (let k = 0; k < rops.sRow.length; k++)
      sVec[rops.sRow[k]] += rops.sVal[k];
  } else
    for (let m = 0; m < M; m++)
      if (ords[m].src > 0)
        for (let t = 0; t < S1; t++) sVec[bOff(m) + t] = ords[m].src;
  /** roof boundary maps: coefficients of the kinds (contact, reflect, transmit) */
  function roofBC(y: Float64Array, c0: number, cR: number, cT: number) {
    const o = rops as RoofOps;
    for (let m = wLo; m < wHi; m++) {
      const off = bOff(m);
      for (let t = 0; t < S1 * 2 + SW; t++) y[off + t] = 0;
    }
    const cf = [c0, cR, cT];
    for (let k = o.bStart[wLo]; k < o.bStart[wHi]; k++)
      y[o.bRow[k]] += cf[o.bKind[k]] * o.bVal[k] * tr[o.bCol[k]];
  }

  const downstreamGapCutX = (sx: number, cx: number): boolean =>
    gapCol >= 0 && (sx > 0 ? cx === gapCol : cx === gapCol - 1);

  /** transport sweeps of every ordinate with phi and the slots of y; fills psi and phi (out). */
  function sweepAll(y: Float64Array, phiOut: Float64Array) {
    phiOut.fill(0);
    for (let m = wLo; m < wHi; m++) {
      const o = ords[m];
      const sx = o.ux > 0 ? 1 : -1;
      const sz = o.uz > 0 ? 1 : o.uz < 0 ? -1 : 0;
      const aux = Math.abs(o.ux);
      const auz = Math.abs(o.uz);
      const ixIn = sx > 0 ? 0 : 1;
      const ixOut = 1 - ixIn;
      const izIn = sz >= 0 ? 0 : 1;
      const ixOutN = sx > 0 ? 1 : 0;
      const izOutN = sz > 0 ? 1 : 0;
      const off = bOff(m);
      const base = m * nc * 4;
      const ab = m * nc * 16;
      for (let ci = 0; ci < nx; ci++) {
        const cx = sx > 0 ? ci : nx - 1 - ci;
        const hx = hxC[cx];
        const cut = ci === 0 || downstreamGapCutX(sx, cx);
        const slotOff = off + (ci === 0 ? 0 : S1);
        for (let cj = 0; cj < nz; cj++) {
          const cz = sz >= 0 ? cj : nz - 1 - cj;
          const e = cx * nz + cz;
          const hz = hzC[cz];
          // scattering source
          let r0 = 0;
          let r1 = 0;
          let r2 = 0;
          let r3 = 0;
          if (o.scat) {
            const c = (sigT[e] * albC[e]) / FOUR_PI;
            const me = e * 16;
            const p0 = y[e * 4];
            const p1 = y[e * 4 + 1];
            const p2 = y[e * 4 + 2];
            const p3 = y[e * 4 + 3];
            r0 =
              c *
              (Mel[me] * p0 +
                Mel[me + 1] * p1 +
                Mel[me + 2] * p2 +
                Mel[me + 3] * p3);
            r1 =
              c *
              (Mel[me + 4] * p0 +
                Mel[me + 5] * p1 +
                Mel[me + 6] * p2 +
                Mel[me + 7] * p3);
            r2 =
              c *
              (Mel[me + 8] * p0 +
                Mel[me + 9] * p1 +
                Mel[me + 10] * p2 +
                Mel[me + 11] * p3);
            r3 =
              c *
              (Mel[me + 12] * p0 +
                Mel[me + 13] * p1 +
                Mel[me + 14] * p2 +
                Mel[me + 15] * p3);
          }
          // x inflow
          let u0: number;
          let u1: number;
          if (cut) {
            u0 = y[slotOff + 2 * cz];
            u1 = y[slotOff + 2 * cz + 1];
          } else {
            const e2 = base + ((cx - sx) * nz + cz) * 4;
            if (sx > 0) {
              u0 = psi[e2 + 1];
              u1 = psi[e2 + 3];
            } else {
              u0 = psi[e2];
              u1 = psi[e2 + 2];
            }
          }
          const fx = (aux * hz) / 6;
          const a0 = fx * (2 * u0 + u1);
          const a1 = fx * (u0 + 2 * u1);
          if (ixIn === 0) {
            r0 += a0;
            r2 += a1;
          } else {
            r1 += a0;
            r3 += a1;
          }
          // z inflow
          if (sz !== 0) {
            let v0: number;
            let v1: number;
            if (cj === 0) {
              v0 = y[off + 2 * S1 + 2 * cx];
              v1 = y[off + 2 * S1 + 2 * cx + 1];
            } else {
              const e3 = base + (cx * nz + cz - sz) * 4;
              if (sz > 0) {
                v0 = psi[e3 + 2];
                v1 = psi[e3 + 3];
              } else {
                v0 = psi[e3];
                v1 = psi[e3 + 1];
              }
            }
            const fz = (auz * hx) / 6;
            const b0 = fz * (2 * v0 + v1);
            const b1 = fz * (v0 + 2 * v1);
            if (izIn === 0) {
              r0 += b0;
              r1 += b1;
            } else {
              r2 += b0;
              r3 += b1;
            }
          }
          const ai = ab + e * 16;
          const q0 =
            Ainv[ai] * r0 +
            Ainv[ai + 1] * r1 +
            Ainv[ai + 2] * r2 +
            Ainv[ai + 3] * r3;
          const q1 =
            Ainv[ai + 4] * r0 +
            Ainv[ai + 5] * r1 +
            Ainv[ai + 6] * r2 +
            Ainv[ai + 7] * r3;
          const q2 =
            Ainv[ai + 8] * r0 +
            Ainv[ai + 9] * r1 +
            Ainv[ai + 10] * r2 +
            Ainv[ai + 11] * r3;
          const q3 =
            Ainv[ai + 12] * r0 +
            Ainv[ai + 13] * r1 +
            Ainv[ai + 14] * r2 +
            Ainv[ai + 15] * r3;
          const pi = base + e * 4;
          psi[pi] = q0;
          psi[pi + 1] = q1;
          psi[pi + 2] = q2;
          psi[pi + 3] = q3;
          const w = o.wphi;
          phiOut[e * 4] += w * q0;
          phiOut[e * 4 + 1] += w * q1;
          phiOut[e * 4 + 2] += w * q2;
          phiOut[e * 4 + 3] += w * q3;
        }
      }
      void ixOut;
      void ixOutN;
      void izOutN;
    }
  }

  /** copy the face traces of psi into tr */
  function extract() {
    for (let m = wLo; m < wHi; m++) {
      const pb = m * nc * 4;
      const tb = m * TS;
      for (let cz = 0; cz < nz; cz++) {
        const eF = pb + cz * 4; // column 0
        tr[tb + tF + 2 * cz] = psi[eF];
        tr[tb + tF + 2 * cz + 1] = psi[eF + 2];
        const eE = pb + ((nx - 1) * nz + cz) * 4;
        tr[tb + tE + 2 * cz] = psi[eE + 1];
        tr[tb + tE + 2 * cz + 1] = psi[eE + 3];
        if (gapCol >= 0) {
          const eG1 = pb + ((gapCol - 1) * nz + cz) * 4;
          tr[tb + tG1 + 2 * cz] = psi[eG1 + 1];
          tr[tb + tG1 + 2 * cz + 1] = psi[eG1 + 3];
          const eG2 = pb + (gapCol * nz + cz) * 4;
          tr[tb + tG2 + 2 * cz] = psi[eG2];
          tr[tb + tG2 + 2 * cz + 1] = psi[eG2 + 2];
        }
      }
      for (let cx = 0; cx < nx; cx++) {
        const eT = pb + (cx * nz + nz - 1) * 4;
        tr[tb + tT + 2 * cx] = psi[eT + 2];
        tr[tb + tT + 2 * cx + 1] = psi[eT + 3];
        const eB = pb + cx * nz * 4;
        tr[tb + tB + 2 * cx] = psi[eB];
        tr[tb + tB + 2 * cx + 1] = psi[eB + 1];
      }
    }
  }

  function applyShift(
    m: number,
    src: Float64Array,
    so: number,
    dst: Float64Array,
    c: number,
    transpose: boolean,
    dOff: number,
  ) {
    const sh = shifts[m] as Coo;
    const { row, col, val } = sh;
    if (!transpose)
      for (let k = 0; k < row.length; k++)
        dst[dOff + row[k]] += c * val[k] * src[so + col[k]];
    else
      for (let k = 0; k < row.length; k++)
        dst[dOff + col[k]] += c * val[k] * src[so + row[k]];
  }

  /**
   * boundary maps: traces -> slot data of y (forward). cR, cT: reflection and transmission coefficients of the
   * planes with ri; cE: of the mirror end plane.
   */
  function bcForward(
    y: Float64Array,
    cR: number,
    cT: number,
    cE: number,
    withTail: boolean,
    wrap = true,
  ) {
    if (rops) {
      roofBC(y, wrap ? 1 : 0, cR, cT);
      return;
    }
    for (let m = wLo; m < wHi; m++) {
      const o = ords[m];
      const off = bOff(m);
      for (let t = 0; t < S1 * 2 + SW; t++) y[off + t] = 0;
      const mt = o.mirror * TS;
      if (o.ux > 0) {
        for (let t = 0; t < S1; t++) y[off + t] = cR * tr[mt + tF + t];
        if (gapCol >= 0) {
          applyShift(m, tr, m * TS + tG1, y, cT, false, off + S1);
          for (let t = 0; t < S1; t++) y[off + S1 + t] += cR * tr[mt + tG2 + t];
        }
      } else if (gapCol >= 0) {
        applyShift(m, tr, m * TS + tG2, y, cT, false, off + S1);
        for (let t = 0; t < S1; t++) y[off + S1 + t] += cR * tr[mt + tG1 + t];
      } else if (cE !== 0) {
        for (let t = 0; t < S1; t++) y[off + t] = cE * tr[mt + tE + t];
      }
      if (wrap && o.uz > 0)
        for (let t = 0; t < SW; t++) y[off + 2 * S1 + t] = tr[m * TS + tT + t];
      else if (wrap && o.uz < 0)
        for (let t = 0; t < SW; t++) y[off + 2 * S1 + t] = tr[m * TS + tB + t];
    }
    if (withTail && tail) {
      Ejn.fill(0);
      for (let m = 0; m < M; m++) {
        const o = ords[m];
        if (o.ux <= 0) continue;
        let a = 0;
        const tb = m * TS + tE;
        for (let t = 0; t < S1; t++) a += zw[t] * tr[tb + t];
        a *= o.wout * o.ux;
        if (o.node >= 0) Ejn[o.node] += a;
        else {
          const wv = tailW[m];
          for (let j = 0; j < n; j++) Ejn[j] += wv[j] * a;
        }
      }
      for (let m = 0; m < M; m++) {
        const o = ords[m];
        if (o.ux >= 0 || o.node < 0) continue;
        const i = o.node;
        let er = 0;
        for (let j = 0; j < n; j++) er += tail.R[i * n + j] * Ejn[j];
        const v = er / (gl.x[i] * TWO_PI * gl.w[i]);
        const off = bOff(m);
        for (let t = 0; t < S1; t++) y[off + t] = v;
      }
    }
  }

  /** the forward map y -> G y (without the source); optionally leaves psi and tr for the adjoint */
  function applyG(y: Float64Array, out: Float64Array) {
    sweepAll(y, phiTmp);
    extract();
    out.set(phiTmp, 0);
    bcForward(out, ri, 1 - ri, mirrorR, true);
  }

  function jInner(): number {
    if (rops) {
      let jr = 0;
      for (let k = rops.jStart[wLo]; k < rops.jStart[wHi]; k++)
        jr += rops.jVal[k] * tr[rops.jCol[k]];
      return jr;
    }
    let j = 0;
    for (let m = wLo; m < wHi; m++) {
      const o = ords[m];
      if (o.ux >= 0) continue;
      let a = 0;
      for (let t = 0; t < S1; t++) a += zw[t] * tr[m * TS + tF + t];
      j += o.wout * -o.ux * a;
    }
    return j;
  }

  // ---- reverse pass
  const dMutA = new Float64Array(nm);
  const dAlbA = new Float64Array(nm);
  const ERbar = new Float64Array(n);
  const yIn = new Float64Array(ny);

  /**
   * (G^T ybar, Jbar): adjoint of the forward map for output adjoints ybar (phi and slots) and a scalar adjoint of
   * J. Writes the input adjoint into yIn. With `accum` also accumulates parameter derivatives (needs psi, tr and y of
   * the solution in place).
   */
  function reverse(
    ybar: Float64Array,
    Jbar: number,
    accum: boolean,
    yFwd?: Float64Array,
  ) {
    // trace adjoints from the boundary maps
    trb.fill(0);
    const cR = ri;
    const cT = 1 - ri;
    if (rops) {
      const cf = [1, cR, cT];
      for (let k = rops.bStart[wLo]; k < rops.bStart[wHi]; k++)
        trb[rops.bCol[k]] +=
          cf[rops.bKind[k]] * rops.bVal[k] * ybar[rops.bRow[k]];
      if (Jbar !== 0)
        for (let k = rops.jStart[wLo]; k < rops.jStart[wHi]; k++)
          trb[rops.jCol[k]] += Jbar * (1 - ri) * rops.jVal[k];
    }
    for (let m = wLo; m < (rops ? wLo : wHi); m++) {
      const o = ords[m];
      const off = bOff(m);
      const mt = o.mirror * TS;
      if (o.ux > 0) {
        for (let t = 0; t < S1; t++) trb[mt + tF + t] += cR * ybar[off + t];
        if (gapCol >= 0) {
          applyShift(m, ybar, off + S1, trb, cT, true, m * TS + tG1);
          for (let t = 0; t < S1; t++)
            trb[mt + tG2 + t] += cR * ybar[off + S1 + t];
        }
      } else if (gapCol >= 0) {
        applyShift(m, ybar, off + S1, trb, cT, true, m * TS + tG2);
        for (let t = 0; t < S1; t++)
          trb[mt + tG1 + t] += cR * ybar[off + S1 + t];
      } else if (mirrorR !== 0) {
        for (let t = 0; t < S1; t++)
          trb[mt + tE + t] += mirrorR * ybar[off + t];
      }
      if (o.uz > 0)
        for (let t = 0; t < SW; t++)
          trb[m * TS + tT + t] += ybar[off + 2 * S1 + t];
      else if (o.uz < 0)
        for (let t = 0; t < SW; t++)
          trb[m * TS + tB + t] += ybar[off + 2 * S1 + t];
      if (o.ux < 0 && Jbar !== 0) {
        const c = Jbar * (1 - ri) * o.wout * -o.ux;
        for (let t = 0; t < S1; t++) trb[m * TS + tF + t] += c * zw[t];
      }
    }
    if (tail) {
      ERb.fill(0);
      for (let m = 0; m < M; m++) {
        const o = ords[m];
        if (o.ux >= 0 || o.node < 0) continue;
        let a = 0;
        const off = bOff(m);
        for (let t = 0; t < S1; t++) a += ybar[off + t];
        ERb[o.node] += a / (gl.x[o.node] * TWO_PI * gl.w[o.node]);
      }
      for (let j = 0; j < n; j++) {
        let a = 0;
        for (let i = 0; i < n; i++) a += tail.R[i * n + j] * ERb[i];
        Ejb[j] = a;
      }
      if (accum) ERbar.set(ERb);
      for (let m = 0; m < M; m++) {
        const o = ords[m];
        if (o.ux <= 0) continue;
        let eb: number;
        if (o.node >= 0) eb = Ejb[o.node];
        else {
          eb = 0;
          const wv = tailW[m];
          for (let j = 0; j < n; j++) eb += wv[j] * Ejb[j];
        }
        const c = eb * o.wout * o.ux;
        for (let t = 0; t < S1; t++) trb[m * TS + tE + t] += c * zw[t];
      }
    }
    // psi adjoint = W phibar + extract^T trb, then reverse sweeps
    yIn.fill(0);
    for (let m = wLo; m < wHi; m++) {
      const o = ords[m];
      const sx = o.ux > 0 ? 1 : -1;
      const sz = o.uz > 0 ? 1 : o.uz < 0 ? -1 : 0;
      const aux = Math.abs(o.ux);
      const auz = Math.abs(o.uz);
      const ixIn = sx > 0 ? 0 : 1;
      const ixOutN = 1 - ixIn;
      const izIn = sz >= 0 ? 0 : 1;
      const izOutN = sz > 0 ? 1 : 0;
      const off = bOff(m);
      const pb = m * nc * 4;
      const ab = m * nc * 16;
      const tb = m * TS;
      // psibar (into rbar buffer, then solved in place)
      for (let e = 0; e < nc; e++)
        for (let a = 0; a < 4; a++)
          rbar[pb + e * 4 + a] = o.wphi * ybar[e * 4 + a];
      for (let cz = 0; cz < nz; cz++) {
        const eF = pb + cz * 4;
        rbar[eF] += trb[tb + tF + 2 * cz];
        rbar[eF + 2] += trb[tb + tF + 2 * cz + 1];
        const eE = pb + ((nx - 1) * nz + cz) * 4;
        rbar[eE + 1] += trb[tb + tE + 2 * cz];
        rbar[eE + 3] += trb[tb + tE + 2 * cz + 1];
        if (gapCol >= 0) {
          const eG1 = pb + ((gapCol - 1) * nz + cz) * 4;
          rbar[eG1 + 1] += trb[tb + tG1 + 2 * cz];
          rbar[eG1 + 3] += trb[tb + tG1 + 2 * cz + 1];
          const eG2 = pb + (gapCol * nz + cz) * 4;
          rbar[eG2] += trb[tb + tG2 + 2 * cz];
          rbar[eG2 + 2] += trb[tb + tG2 + 2 * cz + 1];
        }
      }
      for (let cx = 0; cx < nx; cx++) {
        const eT = pb + (cx * nz + nz - 1) * 4;
        rbar[eT + 2] += trb[tb + tT + 2 * cx];
        rbar[eT + 3] += trb[tb + tT + 2 * cx + 1];
        const eB = pb + cx * nz * 4;
        rbar[eB] += trb[tb + tB + 2 * cx];
        rbar[eB + 1] += trb[tb + tB + 2 * cx + 1];
      }
      // reverse sweep: downstream first
      for (let ci = nx - 1; ci >= 0; ci--) {
        const cx = sx > 0 ? ci : nx - 1 - ci;
        const hx = hxC[cx];
        const cutIn = ci === 0 || downstreamGapCutX(sx, cx);
        const lastCol = ci === nx - 1 || downstreamGapCutX(sx, cx + sx);
        for (let cj = nz - 1; cj >= 0; cj--) {
          const cz = sz >= 0 ? cj : nz - 1 - cj;
          const e = cx * nz + cz;
          const hz = hzC[cz];
          const pe = pb + e * 4;
          let t0 = rbar[pe];
          let t1 = rbar[pe + 1];
          let t2 = rbar[pe + 2];
          let t3 = rbar[pe + 3];
          // x-downstream cell
          if (!lastCol) {
            const pd = pb + ((cx + sx) * nz + cz) * 4;
            const d0 = rbar[pd + ixIn];
            const d1 = rbar[pd + 2 + ixIn];
            const fx = (aux * hz) / 6;
            const c0 = fx * (2 * d0 + d1);
            const c1 = fx * (d0 + 2 * d1);
            if (ixOutN === 0) {
              t0 += c0;
              t2 += c1;
            } else {
              t1 += c0;
              t3 += c1;
            }
          }
          // z-downstream cell
          if (sz !== 0 && cj < nz - 1) {
            const pd = pb + (cx * nz + cz + sz) * 4;
            const d0 = rbar[pd + 2 * izIn];
            const d1 = rbar[pd + 2 * izIn + 1];
            const fz = (auz * hx) / 6;
            const c0 = fz * (2 * d0 + d1);
            const c1 = fz * (d0 + 2 * d1);
            if (izOutN === 0) {
              t0 += c0;
              t1 += c1;
            } else {
              t2 += c0;
              t3 += c1;
            }
          }
          // r = Ainv^T t
          const ai = ab + e * 16;
          const r0 =
            Ainv[ai] * t0 +
            Ainv[ai + 4] * t1 +
            Ainv[ai + 8] * t2 +
            Ainv[ai + 12] * t3;
          const r1 =
            Ainv[ai + 1] * t0 +
            Ainv[ai + 5] * t1 +
            Ainv[ai + 9] * t2 +
            Ainv[ai + 13] * t3;
          const r2 =
            Ainv[ai + 2] * t0 +
            Ainv[ai + 6] * t1 +
            Ainv[ai + 10] * t2 +
            Ainv[ai + 14] * t3;
          const r3 =
            Ainv[ai + 3] * t0 +
            Ainv[ai + 7] * t1 +
            Ainv[ai + 11] * t2 +
            Ainv[ai + 15] * t3;
          rbar[pe] = r0;
          rbar[pe + 1] = r1;
          rbar[pe + 2] = r2;
          rbar[pe + 3] = r3;
          // inflow slot adjoints (first cells in sweep order)
          if (cutIn) {
            const so = off + (ci === 0 ? 0 : S1) + 2 * cz;
            const d0 = ixIn === 0 ? r0 : r1;
            const d1 = ixIn === 0 ? r2 : r3;
            const fx = (aux * hz) / 6;
            yIn[so] += fx * (2 * d0 + d1);
            yIn[so + 1] += fx * (d0 + 2 * d1);
          }
          if (sz !== 0 && cj === 0) {
            const so = off + 2 * S1 + 2 * cx;
            const d0 = izIn === 0 ? r0 : r2;
            const d1 = izIn === 0 ? r1 : r3;
            const fz = (auz * hx) / 6;
            yIn[so] += fz * (2 * d0 + d1);
            yIn[so + 1] += fz * (d0 + 2 * d1);
          }
          // scattering source adjoint: phibar_in += c * M r
          if (o.scat) {
            const c = (sigT[e] * albC[e]) / FOUR_PI;
            const me = e * 16;
            for (let b = 0; b < 4; b++)
              yIn[e * 4 + b] +=
                c *
                (Mel[me + b] * r0 +
                  Mel[me + 4 + b] * r1 +
                  Mel[me + 8 + b] * r2 +
                  Mel[me + 12 + b] * r3);
          }
          if (accum && yFwd) {
            const k = matC[e];
            const me = e * 16;
            // M r
            const mr0 =
              Mel[me] * r0 +
              Mel[me + 4] * r1 +
              Mel[me + 8] * r2 +
              Mel[me + 12] * r3;
            const mr1 =
              Mel[me + 1] * r0 +
              Mel[me + 5] * r1 +
              Mel[me + 9] * r2 +
              Mel[me + 13] * r3;
            const mr2 =
              Mel[me + 2] * r0 +
              Mel[me + 6] * r1 +
              Mel[me + 10] * r2 +
              Mel[me + 14] * r3;
            const mr3 =
              Mel[me + 3] * r0 +
              Mel[me + 7] * r1 +
              Mel[me + 11] * r2 +
              Mel[me + 15] * r3;
            const pf =
              mr0 * yFwd[e * 4] +
              mr1 * yFwd[e * 4 + 1] +
              mr2 * yFwd[e * 4 + 2] +
              mr3 * yFwd[e * 4 + 3];
            const ps =
              mr0 * psi[pe] +
              mr1 * psi[pe + 1] +
              mr2 * psi[pe + 2] +
              mr3 * psi[pe + 3];
            const sc = o.scat;
            dMutA[k] += (sc * albC[e] * pf) / FOUR_PI - ps;
            dAlbA[k] += (sc * sigT[e] * pf) / FOUR_PI;
          }
        }
      }
    }
  }

  function run(): CellResult {
    const tol = opts.tol ?? (rops ? 1e-4 : 1e-6);
    const restart = opts.restart ?? 40;
    const maxIter = opts.maxIter ?? 400;
    const t0 = performance.now();
    const t1 = performance.now();
    const y = new Float64Array(ny);
    const gy = new Float64Array(ny);
    const mv = (x: Float64Array, out: Float64Array) => {
      applyG(x, gy);
      for (let i = 0; i < ny; i++) out[i] = x[i] - gy[i];
    };
    // Decoupled camera beams (roofs, mirror): the beams only receive the input and their own reflections, so they are solved
    // once on their own; their scalar flux enters the S_N system as a fixed source and their J is added.
    const dec = (!!rops || mirrorR > 0) && opts.decouple !== false && nSN < M;
    let iters = 0;
    let jin = 0;
    if (dec) {
      wLo = nSN;
      wHi = M;
      const mvB = (x: Float64Array, out: Float64Array) => {
        sweepAll(x, phiTmp);
        extract();
        gy.fill(0);
        bcForward(gy, ri, 1 - ri, mirrorR, true);
        for (let i = 0; i < ny; i++) out[i] = x[i] - gy[i];
      };
      const yB = new Float64Array(ny);
      iters = gmres(mvB, sVec, yB, tol, restart, maxIter);
      sweepAll(yB, phiTmp);
      extract();
      const phiB = Float64Array.from(phiTmp.subarray(0, nc * 4));
      jin = jInner();
      wLo = 0;
      wHi = nSN;
      const rhs = new Float64Array(ny);
      rhs.set(phiB, 0);
      const mvS = (x: Float64Array, out: Float64Array) => {
        gy.fill(0);
        applyG(x, gy);
        for (let i = 0; i < ny; i++) out[i] = x[i] - gy[i];
      };
      iters += gmres(mvS, rhs, y, tol, restart, maxIter);
      gy.fill(0);
      applyG(y, gy);
      jin += jInner();
      for (let i = 0; i < ny; i++) y[i] += yB[i];
      wLo = 0;
      wHi = M;
    } else {
      iters = gmres(mv, sVec, y, tol, restart, maxIter);
      // final pass for psi and tr at the solution
      applyG(y, gy);
      jin = jInner();
    }
    const value = (1 - ri) * jin;
    const t2 = performance.now();
    const res: CellResult = {
      value,
      iters,
      itersAdj: 0,
      msSetup: t1 - t0,
      msFwd: t2 - t1,
      msAdj: 0,
      nx,
      nz,
      nOrd: M,
    };
    if (opts.grad) {
      // adjoint: (I - G^T) mu = c, c = G^T(0, Jbar = 1)
      const zero = new Float64Array(ny);
      const mu = new Float64Array(ny);
      const mvT = (x: Float64Array, out: Float64Array) => {
        reverse(x, 0, false);
        for (let i = 0; i < ny; i++) out[i] = x[i] - yIn[i];
      };
      if (dec) {
        // block back substitution: the S_N adjoint first, then the beams with the S_N phi adjoint as their output
        wLo = 0;
        wHi = nSN;
        reverse(zero, 1, false);
        const cS = Float64Array.from(yIn);
        res.itersAdj = gmres(mvT, cS, mu, tol, restart, maxIter);
        wLo = nSN;
        wHi = M;
        const yb = new Float64Array(ny);
        yb.set(mu.subarray(0, nc * 4), 0);
        reverse(yb, 1, false);
        const cB = Float64Array.from(yIn);
        const muB = new Float64Array(ny);
        res.itersAdj += gmres(mvT, cB, muB, tol, restart, maxIter);
        for (let i = nc * 4; i < ny; i++) mu[i] += muB[i];
        wLo = 0;
        wHi = M;
      } else {
        reverse(zero, 1, false);
        const c = Float64Array.from(yIn);
        res.itersAdj = gmres(mvT, c, mu, tol, restart, maxIter);
      }
      dMutA.fill(0);
      dAlbA.fill(0);
      reverse(mu, 1, true, y);
      // explicit ri dependence: J = (1 - ri) Jinner and the boundary coefficients (reflect +1, transmit -1)
      let dri = -jin;
      const save = Float64Array.from(y);
      bcForward(save, 1, -1, 0, false, false);
      for (let i = nc * 4; i < ny; i++) dri += mu[i] * save[i];
      res.dRi = dri;
      // tail material dependence through the AD operator, central differences
      if (tail && parsed.tailBacking) {
        for (const k of parsed.tailMats) {
          const gradFor = (kind: 'mut' | 'alb') => {
            const arr = kind === 'mut' ? mats.mut : mats.alb;
            const h = 1e-4 * Math.max(arr[k], 1e-3);
            const op = (sgn: number): TailOp => {
              const mm = {
                mut: Float64Array.from(mats.mut),
                alb: Float64Array.from(mats.alb),
                g: mats.g,
              };
              (kind === 'mut' ? mm.mut : mm.alb)[k] += sgn * h;
              const t = adTail(
                {
                  ...inp,
                  materials: mm,
                  geometry: {
                    ...geo,
                    backing: parsed.tailBacking as Backing,
                    window: undefined,
                  },
                },
                { n },
              );
              return t?.a as TailOp;
            };
            const hi = op(1);
            const lo = op(-1);
            let s = 0;
            for (let i = 0; i < n; i++)
              for (let j = 0; j < n; j++)
                s +=
                  ERbar[i] *
                  ((hi.R[i * n + j] - lo.R[i * n + j]) / (2 * h)) *
                  Ejn[j];
            return s;
          };
          dMutA[k] += gradFor('mut');
          dAlbA[k] += gradFor('alb');
        }
      }
      res.dMut = Float64Array.from(dMutA);
      res.dAlb = Float64Array.from(dAlbA);
      res.msAdj = performance.now() - t2;
    }
    void tailEnabled;
    void tmpv;
    void slabStartCell;
    return res;
  }
  return { run };
}

/** Value (and with `grad`, derivatives) of one channel of a kernel input. */
export function cellSolve(
  inp: KernelInput,
  opts: CellOptions = {},
): CellResult {
  const t0 = performance.now();
  const c = buildCell(inp, opts);
  const t1 = performance.now();
  const r = c.run();
  r.msSetup = t1 - t0;
  return r;
}
