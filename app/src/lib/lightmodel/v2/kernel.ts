/**
 * Reciprocal Monte Carlo kernel v2 (WS2). Port of tools cpk.py::run and kern.py::top, extended with a
 * backing chain, a z-dependent core, a lateral K|W boundary for tops, Henyey-Greenstein g, a transmit
 * mode and likelihood-ratio gradients from the same run.
 *
 * Estimator: photons enter inside the camera cone (projected-solid-angle weighted about the face normal,
 * cone axis tilted by psi) and every escape through the macro surface is counted. By reciprocity this
 * equals diffuse-in / cone-out radiance with the same normalisation as the legacy kernel.
 *
 * Differences from cpk.py (deliberate):
 *  - Flights that meet the outer surface are cut at the facet. A photon that is internally reflected
 *    restarts from the facet (the exponential is memoryless), not from the start of its flight, and a
 *    transmitted photon is traced exactly through the void (it may re-enter a lower step).
 *  - A back-reflector fold keeps the pending collision test (commit 3de9d6f).
 *  - Hard weight cut-off is replaced by unbiased Russian roulette (survival 0.1).
 *
 * Geometry, face mode: x is depth into the part, z is the build direction. Layer j occupies
 * z in [jP,(j+1)P) and is solid for x >= j*w, w = P/tan(theta). Depth within the column is d = x - j*w:
 * d < depth is the sub-layer stack (by z in layer), then the backing chain. Region boundaries inside the
 * solid are handled Woodcock-style (the material at the end of a flight decides the collision test), as
 * in cpk.py. Top mode: z is depth, the shell stack is indexed by depth below the top face with the last
 * printed sub-layer on top; a lateral window gives a K|W boundary in x.
 *
 * Planar approximation: a cavity backing is a planar gap between two parallel walls; the side walls of
 * the tower are ignored.
 *
 * Sloped faces (theta < 90): every boundary behind the surface is a sawtooth like the surface itself. A ray in solid
 * that reaches a gap meets a riser or the underside or top of a block; it is cut there, reflects with probability Ri
 * about that face's normal, and otherwise crosses the gap in a straight line to the first solid face (entry is free).
 * A mirror backing (term 0) of a sloped face is the same sawtooth offset by the wall depth: the flight is cut at the
 * first back riser or back tread (the underside of the layer above) and reflects there with probability rback (riser
 * flips ux, tread flips uz), otherwise the photon is absorbed. Before Dec 13 the mirror was folded about x = j w + D in
 * the layer where the flight ended, which moves a flight that crossed a back tread up to 2 w sideways: not reciprocal
 * (verify/oracle.ts has both). Walls (w = 0) keep the plane fold, which is exact there.
 *
 * Interface planes (opt-in, KernelInput.interfaces; absent or zero gives the exact legacy path, no plane logic runs):
 * layer planes are horizontal, at multiples of the layer height (z in face mode, depth from the region start in top
 * mode); loop planes are vertical, at multiples of the line width (depth from the region start in face mode, lateral
 * y with a random offset in top mode). They exist in every printed region (main wall, far wall, solid cores and
 * bases, infill) but not in air gaps, paper or mirror backings; loop planes only where the region is wall loops
 * (main and far wall), infill and solid cores carry layer planes only. At a plane the photon is reflected with
 * probability R (specular: the component along the plane normal flips, the tangential components are kept) and
 * otherwise continues undeflected. Assumption: R is a constant per crossing, with no angle dependence and no
 * refraction (a Fresnel law would need an index step; the data cannot yet tell). A flight is stopped at the nearest
 * boundary of any kind: an interface plane, the end of the printed region it is in, or a change of backing layout
 * (K|W split); a stop at a region or layout boundary draws a fresh flight in the new region. Cutting a flight and
 * drawing a new one is exact by memorylessness (constant majorant), so results do not depend on how regions are
 * split. With the staircase (face mode, theta < 90) the depth frame shifts at each layer boundary, so a flight is
 * also stopped there when loop planes are on.
 *
 * Gradients (score function): each sampled decision that survives to a counted escape adds its
 * d log p / d param to the photon's score; value and gradient tally w and w*score. mu_t uses the
 * null-collision form (accept +1/mu, reject -scale/(mumax - scale*mu)); albedo is +1/alb per real
 * collision; Ri is +1/Ri per reflection and -1/(1-Ri) per transmission (the same for each plane's R); g is
 * d log p_HG / dg.
 *
 * The photon loop is Rust compiled to WebAssembly (wasm/kernel.rs, built by wasm/build.mjs into kernel.wasm.ts).
 * This file compiles the backing layouts, writes the input into the module's memory and turns the tallies into the
 * result. The two sides share the order of the numbers and of the flag bits.
 */
import { COSC } from '../mc';
import { KERNEL_WASM } from './kernel.wasm';
import type { Backing, KernelInput, KernelOutput, ZCore } from './types';

const SIN2 = 1 - COSC * COSC;
const HEADER = 32;

const R_MAIN = 0;
const R_FREE = 1;
const R_SOLID = 2;
const R_FAR = 3;

interface Layout {
  n: number;
  start: Float64Array;
  end: Float64Array;
  type: Int8Array;
  mat: Int32Array;
  scale: Float64Array;
  /** 1 where the region is wall loops (loop planes apply); 0 for solid cores, infill (layer planes only) */
  loop: Uint8Array;
  /** 0 mirror, 1 escape, 2 lambert, 3 air gap over a Lambert paper, 4 diffuser (transmit) */
  term: number;
  termR: number;
  /** mirror reflectance is the interior rback (gradient flag 'rback' applies) */
  termFlag: boolean;
  /** terminal 4 (diffuser): share of a specular round trip that lands on the diffuser again */
  termX: number;
}

function compileLayout(backing: Backing, depth: number, rback: number): Layout {
  const start: number[] = [0];
  const end: number[] = [depth];
  const type: number[] = [R_MAIN];
  const mat: number[] = [-1];
  const scale: number[] = [1];
  const loop: number[] = [1];
  let pos = depth;
  const push = (len: number, t: number, m: number, s: number, lp = 0) => {
    start.push(pos);
    pos += len;
    end.push(pos);
    type.push(t);
    mat.push(m);
    scale.push(s);
    loop.push(lp);
  };
  let b = backing;
  let term = 1;
  let termR = 0;
  let termFlag = false;
  let termX = 1;
  for (let guard = 0; guard < 32; guard++) {
    if (b.kind === 'mirror') {
      term = 0;
      termR = b.r ?? rback;
      termFlag = b.r === undefined;
      break;
    }
    if (b.kind === 'escape') {
      term = 1;
      break;
    }
    if (b.kind === 'lambert') {
      term = 2;
      termR = b.r;
      break;
    }
    if (b.kind === 'air') {
      if (b.then.kind !== 'lambert')
        throw new Error("the 'air' backing lies over a lambert backing");
      term = 3;
      termR = b.then.r;
      break;
    }
    if (b.kind === 'diffuser') {
      term = 4;
      termR = b.r;
      termX = b.specular ?? 1;
      break;
    }
    if (b.kind === 'solid') {
      push(b.thickness, R_SOLID, b.material, 1);
      b = b.then;
    } else if (b.kind === 'cavity') {
      push(b.gap, R_FREE, -1, 0);
      push(b.farWall.depth, R_FAR, -1, 1, 1);
      b = b.then;
    } else if (b.kind === 'infill') {
      push(b.thickness, R_FAR, -1, b.density);
      b = b.then;
    } else
      throw new Error(
        "the 'enclosure' backing is solved by adding-doubling only (ad.ts)",
      );
  }
  return {
    n: type.length,
    start: Float64Array.from(start),
    end: Float64Array.from(end),
    type: Int8Array.from(type),
    mat: Int32Array.from(mat),
    scale: Float64Array.from(scale),
    loop: Uint8Array.from(loop),
    term,
    termR,
    termFlag,
    termX,
  };
}

interface Wasm {
  memory: WebAssembly.Memory;
  arena(len: number): number;
  run(): number;
}
let wasm: Wasm | undefined;
/** Compiled on first use, synchronously: the module is far below any engine's limit for that. */
function load(): Wasm {
  if (!wasm) {
    const bytes = Uint8Array.from(atob(KERNEL_WASM), (c) => c.charCodeAt(0));
    const mod = new WebAssembly.Module(bytes);
    wasm = new WebAssembly.Instance(mod).exports as unknown as Wasm;
  }
  return wasm;
}

function isZCore(b: Backing | ZCore): b is ZCore {
  return 'zSplit' in b;
}

/**
 * The prepared run: the flat input of the photon loop (header, then the arrays, as wasm/kernel.rs reads them) and
 * the function that turns its tallies into the result. Shared by the WebAssembly and the WebGPU kernels.
 */
export interface PreparedKernel {
  /** input in doubles (see wasm/kernel.rs) */
  input: Float64Array;
  nm: number;
  /** tallies (scalars at 0..13, then tMut, tAlb, tG, cvU, cvA, cvB at 16..., then 6 diffuser tallies) to the result */
  finish(t: Float64Array): KernelOutput;
}

/** Test and benchmark hook: called with the input of every `runKernel` (to record the kernel calls of a prediction). */
export const kernelRecorder: { sink?: (inp: KernelInput) => void } = {};

export function runKernel(inp: KernelInput): KernelOutput {
  kernelRecorder.sink?.(inp);
  return runPrepared(prepareKernel(inp));
}

/** Runs a prepared input on the WebAssembly kernel. */
export function runPrepared(prep: PreparedKernel): KernelOutput {
  const w = load();
  const input = w.arena(prep.input.length);
  // views are taken after each call into the module: its memory may have grown
  new Float64Array(w.memory.buffer, input, prep.input.length).set(prep.input);
  const output = w.run();
  return prep.finish(
    new Float64Array(w.memory.buffer, output, tallyLength(prep.nm)),
  );
}

/** Number of doubles of the tallies of a run with `nm` materials. */
export function tallyLength(nm: number): number {
  // + 8: the diffuser tallies (6 used)
  return 16 + 3 * nm + 3 * (2 * nm + 1) + 8;
}

export function prepareKernel(inp: KernelInput): PreparedKernel {
  const geo = inp.geometry;
  const mats = inp.materials;
  const stack = inp.stack;
  const farStack = inp.farStack ?? stack;
  const ri = inp.ri;
  const N = inp.photons;
  const nm = mats.mut.length;
  const gf = inp.grad;
  const wantMut = !!gf?.mut;
  const wantAlb = !!gf?.alb;
  const wantG = !!gf?.g;
  const wantRi = !!gf?.ri;
  const wantRb = !!gf?.rback;
  const wantLam = !!gf?.lambert;
  const lamWeight = !!inp.lambertWeight;
  const rLay = Math.min(1, Math.max(0, inp.interfaces?.rLayer ?? 0));
  const rLoo = Math.min(1, Math.max(0, inp.interfaces?.rLoop ?? 0));
  const wantRl = !!gf?.rLayer;
  const wantRp = !!gf?.rLoop;
  // plane logic runs only for R > 0 (and the derivative is then the score function of the reflect / pass draws)
  const layOn = rLay > 0 || (!!inp.anchor && inp.anchor.rLayer > 0);
  const looOn = rLoo > 0 || (!!inp.anchor && inp.anchor.rLoop > 0);
  const wantAny =
    wantMut ||
    wantAlb ||
    wantG ||
    wantRi ||
    wantRb ||
    wantLam ||
    wantRl ||
    wantRp;
  const lw = inp.interfaces?.loopWidth ?? 0.42;
  const rback = inp.rback ?? 1;
  const mut = mats.mut;
  const alb = mats.alb;
  const gg = mats.g;
  let mumax = inp.mumax ?? 60;
  if (inp.mumax === undefined)
    for (let m = 0; m < nm; m++) if (mut[m] > mumax) mumax = mut[m];
  const P = geo.layer;
  const D = geo.depth;
  const trans = geo.mode === 'transmit';
  const topMode = geo.mode === 'top' || geo.theta <= 0;
  const cps = Math.cos((geo.psi * Math.PI) / 180);
  const sps = Math.sin((geo.psi * Math.PI) / 180);

  // Backing layouts: A when the selector (z for faces, x for tops) is below `split`, else B.
  let layA: Layout;
  let layB: Layout;
  let split = -Infinity;
  const win = geo.window;
  let xLo = 0;
  let xHi = 0;
  let zLo = NaN;
  let zHi = NaN;
  if (win && 'xEdge' in win) {
    layA = compileLayout(win.left, D, rback);
    layB = compileLayout(win.right, D, rback);
    split = win.xEdge;
    xLo = win.x0;
    xHi = win.x1;
  } else if (isZCore(geo.backing)) {
    layA = compileLayout(geo.backing.below, D, rback);
    layB = compileLayout(geo.backing.above, D, rback);
    split = geo.backing.zSplit;
    if (topMode) layA = layB;
  } else {
    layA = layB = compileLayout(geo.backing, D, rback);
  }
  if (win && 'z0' in win) {
    zLo = win.z0;
    zHi = win.z1;
  }

  // Control variate of the score-function estimators (mu_t, Ri, g): the score of a whole path has zero mean
  // whatever the path's fate, so sum_i (w_i - b wgt_i) s_i estimates the same gradient for any constant b.
  // u tallies sum_i wgt_i s_i over every photon that entered; b is the variance-minimising constant
  // sum w wgt s^2 / sum wgt^2 s^2 (from the same photons: an O(1/N) bias, far below the noise). Albedo
  // derivatives are pathwise (w carries prod a), so they have no such baseline; nor has rback, whose
  // absorption score is not tallied.
  const cv = inp.baseline !== false;
  const nb = 2 * nm + 1;
  const hasDiffuser = layA.term === 4 || layB.term === 4;
  const diffuserR = layA.term === 4 ? layA.termR : layB.termR;

  // homogeneous tail operators (opt-in): the first solid region of a layout swallows the photon
  const tailA = inp.tail?.a;
  const tailB = inp.tail && 'b' in inp.tail ? inp.tail.b : tailA;
  const tailOn =
    !!(tailA || tailB) && !trans && (geo.theta >= 89.999 || topMode);
  const firstSolid = (Lx: Layout): number => {
    for (let q = 1; q < Lx.n; q++) if (Lx.type[q] === R_SOLID) return q;
    return -1;
  };
  const tkA = tailOn ? firstSolid(layA) : -1;
  const tkB = tailOn ? firstSolid(layB) : -1;
  // Anchored importance sampling (the fit): every random decision that depends on a fitted parameter (collision,
  // Fresnel, plane reflection) is drawn with the anchor's probability and the weight carries the likelihood ratio of
  // the true parameters against it, so a fixed-seed value is smooth in them.
  const anc = inp.anchor;

  // Refracting surface (opt-in): top-mode slabs only. The legacy internal reflection ri is not used by it.
  const surf = inp.surface;
  if (surf) {
    if (!(surf.n >= 1)) throw new Error('surface: the index n must be >= 1');
    if (!topMode) throw new Error('surface: top and transmit slabs only');
    if (inp.anchor) throw new Error('surface: not combined with anchoring');
  }
  const usesTerm = (Lx: Layout, t: number) => Lx.term === t;
  if ([layA, layB].some((Lx) => usesTerm(Lx, 3))) {
    if (!surf) throw new Error("the 'air' backing needs surface: {n}");
    if (trans) throw new Error("the 'air' backing is for reflected light");
  }
  if ([layA, layB].some((Lx) => usesTerm(Lx, 4)) && (!trans || !topMode))
    throw new Error("the 'diffuser' terminal is for a transmit slab");

  // Face geometry constants.
  const wst =
    geo.theta >= 89.999 || geo.theta <= 0
      ? 0
      : P / Math.tan((geo.theta * Math.PI) / 180);
  const L = Math.sqrt(P * P + wst * wst);

  // bit order of wasm/kernel.rs
  const flags = [
    topMode,
    trans,
    wantAny,
    wantMut,
    wantAlb,
    wantG,
    wantRi,
    wantRb,
    wantLam,
    wantRl,
    wantRp,
    lamWeight,
    layOn,
    looOn,
    !!anc,
    tailOn,
    cv,
    layA === layB,
    !!surf,
  ].reduce((bits, on, i) => (on ? bits | (1 << i) : bits), 0);

  const header = [
    N,
    inp.seed | 0,
    ri,
    mumax,
    P,
    cps,
    sps,
    split,
    xLo,
    xHi,
    zLo,
    zHi,
    wst,
    -P / L, // facet normal (x, z)
    wst / L,
    wst / L, // facet tangent (x, z)
    P / L,
    L,
    lw,
    rLay,
    rLoo,
    flags,
    nm,
    tkA,
    tkB,
    anc?.ri ?? ri,
    anc ? Math.min(1, Math.max(0, anc.rLayer)) : 0,
    anc ? Math.min(1, Math.max(0, anc.rLoop)) : 0,
    SIN2,
    surf ? surf.n : 1,
  ];

  // the arrays, in the order wasm/kernel.rs reads them: [offset in doubles, values]
  const parts: [number, ArrayLike<number>][] = [];
  let len = HEADER;
  const put = (a: ArrayLike<number>, count = a.length) => {
    parts.push([len, a]);
    len += count;
  };
  put(mut, nm);
  put(alb, nm);
  put(gg, nm);
  put(anc?.mut ?? [], nm);
  for (const st of [stack, farStack]) {
    put([st.mat.length]);
    put(st.mat);
    put(st.zend, st.mat.length);
  }
  for (const Lx of [layA, layB]) {
    put([
      Lx.n,
      Lx.term,
      Lx.termR,
      Lx.term >= 3 ? Lx.termX : Lx.termFlag ? 1 : 0,
    ]);
    // start and type have one entry past the last region (NaN and -1)
    put(Lx.start);
    put([NaN]);
    put(Lx.end);
    put(Lx.type);
    put([-1]);
    put(Lx.mat);
    put(Lx.scale);
    put(Lx.loop);
  }
  for (const tp of [tailA, tailB]) {
    put([tp?.n ?? 0]);
    if (!tp) continue;
    put(tp.mu, tp.n);
    put(tp.w, tp.n);
    put(tp.edge, tp.n + 1);
    put(tp.cq, tp.n);
    put(tp.R, tp.n * tp.n);
  }

  const mem = new Float64Array(len);
  mem.set(header);
  for (const [at, a] of parts) mem.set(a, at);
  const finish = (t: Float64Array): KernelOutput => {
    const [
      tot,
      norm,
      sWW,
      sWG,
      sGG,
      steps,
      lrS,
      lrS2,
      nEnt,
      tRi,
      tRb,
      tLam,
      tRl,
      tRp,
    ] = t;
    const slice = (at: number, n: number) => t.slice(at, at + n);
    const tMut = slice(16, nm);
    const tAlb = slice(16 + nm, nm);
    const tG = slice(16 + 2 * nm, nm);
    const cvU = slice(16 + 3 * nm, nb);
    const cvA = slice(16 + 3 * nm + nb, nb);
    const cvB = slice(16 + 3 * nm + 2 * nb, nb);
    const dT = slice(16 + 3 * nm + 3 * nb, 6);

    const nrm = Math.max(norm, 1e-12);
    const value = tot / nrm;
    // delta-method variance of a ratio of sums: sum (w_i - value wgt_i)^2 / norm^2
    const variance = Math.max(
      (sWW - 2 * value * sWG + value * value * sGG) / (nrm * nrm),
      0,
    );
    const out: KernelOutput = { value, variance, steps };
    if (hasDiffuser) {
      // T(r) = T_s / (1 - r R_s) for the diffuser's reflectance r: T_s is the first arrival (what `escape` scores),
      // R_s the arrival, per unit of weight returned from the diffuser, of a Lambert return into the slab. Each
      // return starts afresh (cosine in air), so the arrivals form a geometric series. R_s needs r > 0.
      const [a1, a1a1, a1w, bb, bbb, bAcc] = dT;
      const ts = a1 / nrm;
      const tsVar = Math.max(
        (a1a1 - 2 * ts * a1w + ts * ts * sGG) / (nrm * nrm),
        0,
      );
      const rd = diffuserR;
      const rs = rd > 0 && tot > 0 ? bb / (rd * tot) : NaN;
      // ratio estimator bb / (rd tot): residual b_i - rs rd A_i, with sum A_i = tot, sum A_i^2 = sWW
      const rsVar =
        rd > 0 && tot > 0
          ? Math.max(
              (bbb - 2 * rs * rd * bAcc + rs * rs * rd * rd * sWW) /
                (rd * tot) ** 2,
              0,
            )
          : NaN;
      out.diffuser = { ts, tsVar, rs, rsVar };
    }
    if (anc) out.ess = lrS2 > 0 ? (lrS * lrS) / (nEnt * lrS2) : 1;
    if (wantAny) {
      // t - b u for control-variate slot q
      const corr = (t: number, q: number) =>
        cv && cvB[q] > 0 ? t - (cvA[q] / cvB[q]) * cvU[q] : t;
      if (wantMut) out.dMut = tMut.map((v, m) => corr(v, m) / nrm);
      if (wantAlb) out.dAlb = tAlb.map((v) => v / nrm);
      if (wantG) out.dG = tG.map((v, m) => corr(v, nm + m) / nrm);
      if (wantRi) out.dRi = corr(tRi, 2 * nm) / nrm;
      if (wantRb) out.dRback = tRb / nrm;
      if (wantLam) out.dLambert = tLam / nrm;
      if (wantRl) out.dRLayer = tRl / nrm;
      if (wantRp) out.dRLoop = tRp / nrm;
    }
    return out;
  };
  return { input: mem, nm, finish };
}
