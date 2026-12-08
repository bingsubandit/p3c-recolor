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
 */
import { COSC, Rng } from '../src/lib/lightmodel/mc';
import type {
  Backing,
  KernelInput,
  KernelOutput,
  KernelStack,
  ZCore,
} from '../src/lib/lightmodel/v2/types';

const SIN2 = 1 - COSC * COSC;
const TWO_PI = 2 * Math.PI;
const EPS = 1e-9;
const MAX_STEPS = 400000;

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
  /** 0 mirror, 1 escape, 2 lambert */
  term: number;
  termR: number;
  /** mirror reflectance is the interior rback (gradient flag 'rback' applies) */
  termFlag: boolean;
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
    if (b.kind === 'solid') {
      push(b.thickness, R_SOLID, b.material, 1);
      b = b.then;
    } else if (b.kind === 'cavity') {
      push(b.gap, R_FREE, -1, 0);
      push(b.farWall.depth, R_FAR, -1, 1, 1);
      b = b.then;
    } else {
      push(b.thickness, R_FAR, -1, b.density);
      b = b.then;
    }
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
  };
}

function regionOf(L: Layout, d: number): number {
  for (let k = 0; k < L.n; k++) if (d < L.end[k]) return k;
  return L.n;
}

function matAt(st: KernelStack, zz: number): number {
  const n = st.mat.length;
  for (let k = 0; k < n; k++) if (zz < st.zend[k]) return st.mat[k];
  return st.mat[n - 1];
}

const HG = new Float64Array(3);
/** Henyey-Greenstein scatter. Writes the new direction into HG and returns the scattering cosine. */
function hg(ux: number, uy: number, uz: number, gg: number, rng: Rng): number {
  const xi = rng.random();
  let ct: number;
  if (Math.abs(gg) < 1e-3) ct = 2 * xi - 1;
  else {
    const t = (1 - gg * gg) / (1 - gg + 2 * gg * xi);
    ct = (1 + gg * gg - t * t) / (2 * gg);
  }
  if (ct > 1) ct = 1;
  if (ct < -1) ct = -1;
  const st = Math.sqrt(1 - ct * ct);
  const ph = TWO_PI * rng.random();
  const cp = Math.cos(ph);
  const sp = Math.sin(ph);
  if (Math.abs(uz) > 0.99999) {
    HG[0] = st * cp;
    HG[1] = st * sp;
    HG[2] = ct * (uz > 0 ? 1 : -1);
  } else {
    const d = Math.sqrt(1 - uz * uz);
    HG[0] = (st * (ux * uz * cp - uy * sp)) / d + ux * ct;
    HG[1] = (st * (uy * uz * cp + ux * sp)) / d + uy * ct;
    HG[2] = -st * cp * d + uz * ct;
  }
  return ct;
}

/** d log p_HG(ct; g) / dg. */
function hgScore(ct: number, g: number): number {
  const den = 1 + g * g - 2 * g * ct;
  return (-2 * g) / (1 - g * g) - (3 * (g - ct)) / den;
}

const FC = new Int8Array(1);
/**
 * Distance along the ray to the next change between solid and void of the staircase (solid iff
 * x >= floor(z/P)*w), or Infinity if none within tmax. FC[0] = 1 for a riser (normal along x),
 * 2 for a tread (normal along z).
 */
function firstChange(
  x: number,
  z: number,
  ux: number,
  uz: number,
  inside: boolean,
  tmax: number,
  P: number,
  w: number,
): number {
  if (w === 0) {
    if (inside ? ux < 0 : ux > 0) {
      let tw = -x / ux;
      if (tw < 0) tw = 0;
      if (tw <= tmax) {
        FC[0] = 1;
        return tw;
      }
    }
    return Infinity;
  }
  let t = 0;
  let cx = x;
  let cz = z;
  for (let g = 0; g < 600; g++) {
    const j = Math.floor(cz / P);
    let tLay =
      uz > 0 ? ((j + 1) * P - cz) / uz : uz < 0 ? (j * P - cz) / uz : Infinity;
    if (tLay < 0) tLay = 0;
    const tw = ux !== 0 ? (j * w - cx) / ux : Infinity;
    if (inside) {
      if (ux < 0 && tw <= tLay) {
        const tt = t + (tw < 0 ? 0 : tw);
        if (tt > tmax) return Infinity;
        FC[0] = 1;
        return tt;
      }
      if (uz > 0 && cx + ux * tLay < (j + 1) * w) {
        const tt = t + tLay;
        if (tt > tmax) return Infinity;
        FC[0] = 2;
        return tt;
      }
    } else {
      if (ux > 0 && tw <= tLay) {
        const tt = t + (tw < 0 ? 0 : tw);
        if (tt > tmax) return Infinity;
        FC[0] = 1;
        return tt;
      }
      if (uz < 0 && cx + ux * tLay >= (j - 1) * w) {
        const tt = t + tLay;
        if (tt > tmax) return Infinity;
        FC[0] = 2;
        return tt;
      }
    }
    if (tLay === Infinity || t + tLay > tmax) return Infinity;
    t += tLay;
    cx += ux * tLay;
    cz += uz * tLay + (uz > 0 ? EPS : -EPS);
  }
  return Infinity;
}

function isZCore(b: Backing | ZCore): b is ZCore {
  return 'zSplit' in b;
}

export function runKernel(inp: KernelInput): KernelOutput {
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
  const anyPlane = layOn || looOn;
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

  const sMut = new Float64Array(nm);
  const sAlb = new Float64Array(nm);
  const sG = new Float64Array(nm);
  let sRi = 0;
  let sRb = 0;
  let sLam = 0;
  // pathwise derivatives of the photon weight w.r.t. rLayer / rLoop (see the plane step)
  let dwL = 0;
  let dwP = 0;
  const tMut = new Float64Array(nm);
  const tAlb = new Float64Array(nm);
  const tG = new Float64Array(nm);
  let tRi = 0;
  let tRb = 0;
  let tLam = 0;
  let tRl = 0;
  let tRp = 0;
  // Control variate of the score-function estimators (mu_t, Ri, g): the score of a whole path has zero mean
  // whatever the path's fate, so sum_i (w_i - b wgt_i) s_i estimates the same gradient for any constant b.
  // u tallies sum_i wgt_i s_i over every photon that entered; b is the variance-minimising constant
  // sum w wgt s^2 / sum wgt^2 s^2 (from the same photons: an O(1/N) bias, far below the noise). Albedo
  // derivatives are pathwise (w carries prod a), so they have no such baseline; nor has rback, whose
  // absorption score is not tallied.
  const cv = inp.baseline !== false;
  const nb = 2 * nm + 1;
  const cvU = new Float64Array(nb);
  const cvA = new Float64Array(nb);
  const cvB = new Float64Array(nb);
  let tot = 0;
  let norm = 0;
  // second moments for the variance of the ratio estimator tot / norm
  let sWW = 0;
  let sWG = 0;
  let sGG = 0;
  let steps = 0;

  const rng = new Rng(inp.seed);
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
  // the true parameters against it, so a fixed-seed value is smooth in them. lr is the ratio part of the weight alone.
  const anc = inp.anchor;
  const ri0 = anc?.ri ?? ri;
  const r0Lay = anc ? Math.min(1, Math.max(0, anc.rLayer)) : 0;
  const r0Loo = anc ? Math.min(1, Math.max(0, anc.rLoop)) : 0;
  let lr = 1;
  let frf = 1; // factor of the last fres() draw
  const fres = (): boolean => {
    if (!anc) return rng.random() < ri;
    if (rng.random() < ri0) {
      frf = ri / ri0;
      lr *= frf;
      return true;
    }
    frf = (1 - ri) / (1 - ri0);
    lr *= frf;
    return false;
  };
  let lrS = 0;
  let lrS2 = 0;
  let nEnt = 0;
  const base = (rng.random() * 4294967296) | 0;

  // Face geometry constants.
  const wst =
    geo.theta >= 89.999 || geo.theta <= 0
      ? 0
      : P / Math.tan((geo.theta * Math.PI) / 180);
  const L = Math.sqrt(P * P + wst * wst);
  const nx = -P / L;
  const nz = wst / L;
  const tx = wst / L;
  const tz = P / L;

  for (let it = 0; it < N; it++) {
    rng.reseed(base + Math.imul(it + 1, 0x9e3779b1));
    const s2 = SIN2 * rng.random();
    const c0 = Math.sqrt(1 - s2);
    const r0 = Math.sqrt(s2);
    const ph0 = TWO_PI * rng.random();
    let ux: number;
    let uy: number;
    let uz: number;
    let x: number;
    let z: number;
    let wgt: number;
    let inside: boolean;
    if (topMode) {
      const ax = r0 * Math.cos(ph0);
      uy = r0 * Math.sin(ph0);
      ux = ax * cps + c0 * sps;
      uz = -ax * sps + c0 * cps;
      if (uz <= 1e-6) continue;
      wgt = uz / c0;
      x = xLo + (xHi - xLo) * rng.random();
      z = 0;
      inside = true;
    } else {
      const an = c0;
      const at = r0 * Math.cos(ph0);
      uy = r0 * Math.sin(ph0);
      const bn = an * cps - at * sps;
      const bt = an * sps + at * cps;
      if (bn <= 1e-6) continue;
      wgt = bn / c0;
      ux = -bn * nx + bt * tx;
      uz = -bn * nz + bt * tz;
      let s0: number;
      if (!Number.isNaN(zLo)) s0 = (zLo + (zHi - zLo) * rng.random() - P) / tz;
      else if (Number.isFinite(split)) s0 = (2 * split * rng.random() - P) / tz;
      else s0 = rng.random() * L;
      x = tx * s0 + nx * 1e-4;
      z = P + tz * s0 + nz * 1e-4;
      inside = false;
    }
    norm += wgt;
    let w = wgt;
    lr = 1;
    nEnt++;
    // lateral coordinate for the top-mode loop planes (random offset; no rng draw unless loop planes are on)
    let y = topMode && looOn ? rng.random() * lw : 0;
    if (wantAny) {
      sMut.fill(0);
      sAlb.fill(0);
      sG.fill(0);
      sRi = 0;
      sRb = 0;
      sLam = 0;
      dwL = 0;
      dwP = 0;
    }
    let escaped = false;
    for (let step = 0; step < MAX_STEPS; step++) {
      steps++;
      if (!inside) {
        // Void flight after leaving the solid through a facet (face mode only).
        const h = x * nx + (z - P) * nz;
        const dn = ux * nx + uz * nz;
        const tmax = dn > 0 ? (h < 0 ? -h / dn : 0) : 1e3;
        const tc = firstChange(x, z, ux, uz, false, tmax, P, wst);
        if (tc === Infinity) {
          if (dn > 0 && !trans) escaped = true;
          break;
        }
        x += ux * (tc + EPS);
        z += uz * (tc + EPS);
        y += uy * (tc + EPS);
        inside = true;
        continue;
      }
      // Current region and layout.
      const sel = topMode ? x : z;
      const Lc = sel < split ? layA : layB;
      let d: number;
      let j = 0;
      if (topMode) d = z;
      else {
        j = Math.floor(z / P);
        d = x - j * wst;
      }
      const k = regionOf(Lc, d);
      if (k < Lc.n && Lc.type[k] === R_FREE) {
        // Free gap: fly straight to its boundary.
        const u = topMode ? uz : ux;
        if (u === 0) break;
        const bd = u > 0 ? Lc.end[k] : Lc.start[k];
        const t = (bd - d) / u;
        x += ux * t;
        z += uz * t;
        y += uy * t;
        if (u > 0) {
          if (topMode) z += EPS;
          else x += EPS;
        } else if (topMode) z -= EPS;
        else x -= EPS;
        continue;
      }
      let s = -Math.log(1 - rng.random()) / mumax;
      // Interface planes: stop the flight at the nearest boundary of any kind (see the header): a layer plane, a
      // loop plane, the end of the current printed region, or the change of layout at the K|W split.
      let plane = 0; // 0 none, 1 layer plane, 2 loop plane, 3 region or layout boundary
      let bSel = false; // plane 3: the boundary is the layout split (selector axis), not a region end
      let bSign = 1; // plane 3: direction of travel across the boundary
      if (anyPlane && k < Lc.n) {
        const r0d = Lc.start[k];
        const r1d = Lc.end[k];
        const dd = d - r0d;
        const ud = topMode ? uz : ux;
        // end of the current printed region along the depth axis (the outer surface is handled elsewhere)
        if (ud > 0) {
          const t = (r1d - d) / ud;
          if (t < s) {
            s = t;
            plane = 3;
            bSel = false;
            bSign = 1;
          }
        } else if (ud < 0 && k > 0) {
          const t = (r0d - d) / ud;
          if (t < s) {
            s = t;
            plane = 3;
            bSel = false;
            bSign = -1;
          }
        }
        // change of layout at the split
        if (Number.isFinite(split)) {
          const sel1 = topMode ? x : z;
          const us = topMode ? ux : uz;
          if (us !== 0 && (sel1 < split ? us > 0 : us < 0)) {
            const t = (split - sel1) / us;
            if (t < s) {
              s = t;
              plane = 3;
              bSel = true;
              bSign = us > 0 ? 1 : -1;
            }
          }
        }
        if (layOn || (looOn && !topMode && wst > 0)) {
          // layer planes: horizontal, multiples of P (z in face mode, depth from the region start in top mode)
          const c = topMode ? dd : z;
          const un = uz;
          if (un !== 0) {
            const jj = Math.floor(c / P);
            const pl = un > 0 ? (jj + 1) * P : jj * P;
            const t = (pl - c) / un;
            // the crossing must lie inside the region: the depth axis is bounded above by the boundary stop, below
            // by the outer surface (top mode: the plane at depth 0 is the surface, not a plane)
            if (t > 0 && t < s && (topMode ? pl > 0 : d + ud * t > r0d)) {
              s = t;
              plane = 1;
            }
          }
        }
        if (looOn && Lc.loop[k] === 1) {
          const c = topMode ? y : dd;
          const un = topMode ? uy : ux;
          if (un !== 0) {
            const m0 = c / lw;
            const pm = un > 0 ? Math.floor(m0) + 1 : Math.ceil(m0) - 1;
            const t = (pm * lw - c) / un;
            // face mode: planes at depth m*lw with 0 < m*lw < region depth; top mode: any lateral plane
            if (
              t > 0 &&
              t < s &&
              (topMode || (pm >= 1 && pm * lw < r1d - r0d))
            ) {
              s = t;
              plane = 2;
            }
          }
        }
      }
      let x1: number;
      let z1: number;
      if (topMode) {
        z1 = z + uz * s;
        if (z1 < 0) {
          const tt = -z / uz;
          x += ux * tt;
          y += uy * tt;
          z = 0;
          const rfl1 = fres();
          if (anc) {
            w *= frf;
            dwL *= frf;
            dwP *= frf;
          }
          if (rfl1) {
            uz = -uz;
            if (wantRi) sRi += 1 / ri;
            continue;
          }
          if (wantRi) sRi -= 1 / (1 - ri);
          if (!trans) escaped = true;
          break;
        }
        x1 = x + ux * s;
      } else {
        // Facet test (outer staircase surface).
        let hit = false;
        if (wst === 0) hit = ux < 0 && x + ux * s < 0;
        else hit = x - s <= Math.floor((z + s) / P) * wst;
        if (hit) {
          const tc = firstChange(x, z, ux, uz, true, s, P, wst);
          if (tc !== Infinity) {
            x += ux * tc;
            z += uz * tc;
            y += uy * tc;
            const riser = FC[0] === 1;
            const rfl2 = fres();
            if (anc) {
              w *= frf;
              dwL *= frf;
              dwP *= frf;
            }
            if (rfl2) {
              if (riser) {
                ux = -ux;
                x += EPS;
              } else {
                uz = -uz;
                z -= EPS;
              }
              if (wantRi) sRi += 1 / ri;
              continue;
            }
            if (wantRi) sRi -= 1 / (1 - ri);
            x += ux * EPS;
            z += uz * EPS;
            y += uy * EPS;
            inside = false;
            continue;
          }
        }
        x1 = x + ux * s;
        z1 = z + uz * s;
      }
      // End of the flight.
      y += uy * s;
      let stairPass = false;
      if (plane === 1 || plane === 2) {
        // The flight was cut at an interface plane: reflect (specular) or pass, then draw a new flight.
        x = x1;
        z = z1;
        const rr = plane === 1 ? rLay : rLoo;
        const wantD = plane === 1 ? wantRl : wantRp;
        let reflected = false;
        if (anc) {
          // anchored: draw with the anchor's reflectance q, weight by the likelihood ratio, and carry the pathwise
          // derivative of the weight (finite at rr = 0, where the score 1 / rr is not)
          const q = plane === 1 ? r0Lay : r0Loo;
          const refl = q > 0 && rng.random() < q;
          reflected = refl;
          const f = refl ? rr / q : (1 - rr) / (1 - q);
          const d = refl ? 1 / q : -1 / (1 - q);
          if (refl) {
            if (plane === 1) uz = -uz;
            else if (topMode) uy = -uy;
            else ux = -ux;
          }
          if (plane === 1) {
            dwL = dwL * f + (wantRl ? w * d : 0);
            dwP *= f;
          } else {
            dwP = dwP * f + (wantRp ? w * d : 0);
            dwL *= f;
          }
          w *= f;
          lr *= f;
        } else {
          const refl = rr > 0 && rng.random() < rr;
          reflected = refl;
          // pathwise derivative of the weight by the score function of the reflect / pass decision (valid for R > 0)
          let dw = plane === 1 ? dwL : dwP;
          if (refl) {
            if (plane === 1) uz = -uz;
            else if (topMode) uy = -uy;
            else ux = -ux;
            if (wantD) dw += w / rr;
          } else if (wantD) dw -= w / (1 - rr);
          if (plane === 1) dwL = dw;
          else dwP = dw;
        }
        // nudge off the plane along the (new) direction of the plane's normal axis
        if (plane === 1) z += uz > 0 ? EPS : -EPS;
        else if (topMode) y += uy > 0 ? EPS : -EPS;
        else x += ux > 0 ? EPS : -EPS;
        // Staircase (face mode, theta < 90): a layer boundary shifts the depth frame by wst, so the photon that passes
        // it may be in another region (a gap, the terminal) in its new frame. It then takes the same boundary
        // handling as a flight that ends there (gap Fresnel, terminal); a plain `continue` would let it slip across.
        if (!(plane === 1 && !reflected && !topMode && wst > 0)) continue;
        x1 = x;
        z1 = z;
        stairPass = true;
      }
      const cutB = plane === 3 || stairPass;
      if (plane === 3) {
        // stopped at a region end or the layout split: step just across it, then the usual boundary handling
        // (gap Fresnel, terminal, new layout) runs at the new point and a fresh flight starts there
        // top mode: depth axis z, selector axis x; face mode: depth axis x, selector axis z
        if (bSel === topMode) x1 += bSign * EPS;
        else z1 += bSign * EPS;
      }
      let j1 = 0;
      let d1: number;
      if (topMode) d1 = z1;
      else {
        j1 = Math.floor(z1 / P);
        d1 = x1 - j1 * wst;
      }
      const L1 = (topMode ? x1 : z1) < split ? layA : layB;
      let k1 = regionOf(L1, d1);
      let fx = x1;
      let fz = z1;
      let fd = d1;
      if (k1 !== k && L1 === Lc) {
        if (k1 < Lc.n && Lc.type[k1] === R_FREE && Lc.type[k] !== R_FREE) {
          // medium -> free gap: Fresnel reflection at the boundary plane.
          const rfl3 = fres();
          if (anc) {
            w *= frf;
            dwL *= frf;
            dwP *= frf;
          }
          if (rfl3) {
            const bd = k1 > k ? Lc.end[k] : Lc.start[k];
            if (topMode) {
              fz = 2 * bd - z1;
              uz = -uz;
            } else {
              fx = 2 * (j1 * wst + bd) - x1;
              ux = -ux;
            }
            fd = topMode ? fz : fx - j1 * wst;
            k1 = regionOf(Lc, fd);
            if (wantRi) sRi += 1 / ri;
          } else {
            if (wantRi) sRi -= 1 / (1 - ri);
          }
        }
      }
      if (k1 >= L1.n) {
        // Terminal beyond the last region.
        const bd = L1.end[L1.n - 1];
        if (trans) {
          escaped = true;
          break;
        }
        if (L1.term === 1) break;
        const refl = L1.termR;
        if (L1.term === 2 && lamWeight) {
          // Lambert paper, weighted: the reflectance multiplies the photon weight (no roulette), so the value is
          // smooth in it at fixed seeds and its derivative is pathwise, w * (number of paper bounces) / r.
          if (refl <= 0) break;
          w *= refl;
          dwL *= refl;
          dwP *= refl;
          if (wantLam) sLam += 1 / refl;
        } else {
          if (rng.random() >= refl) break;
          // roulette: likelihood-ratio score of a survived paper bounce (absorbed photons tally nothing)
          if (L1.term === 2 && wantLam) sLam += 1 / refl;
        }
        if (L1.term === 0) {
          if (L1.termFlag && wantRb) sRb += 1 / refl;
          if (topMode) {
            fz = 2 * bd - z1;
            uz = -uz;
            fd = fz;
          } else {
            fx = 2 * (j1 * wst + bd) - x1;
            ux = -ux;
            fd = fx - j1 * wst;
          }
        } else {
          // Lambertian return: cosine-weighted about the inward (-depth) axis.
          const cc = Math.sqrt(rng.random());
          const ss = Math.sqrt(1 - cc * cc);
          const pp = TWO_PI * rng.random();
          if (topMode) {
            fz = bd - EPS;
            uz = -cc;
            ux = ss * Math.cos(pp);
          } else {
            fx = j1 * wst + bd - EPS;
            ux = -cc;
            uz = ss * Math.cos(pp);
          }
          uy = ss * Math.sin(pp);
          // The flight that crossed the plane is discarded and a fresh one starts from the plane (exact by
          // memorylessness). Falling through would test a collision at the unfolded endpoint, which is only
          // legitimate for a mirror fold, and add a spurious zero-length collision per return.
          x = fx;
          z = fz;
          continue;
        }
        k1 = regionOf(L1, fd);
        if (k1 >= L1.n) {
          x = fx;
          z = fz;
          continue;
        }
      }
      x = fx;
      z = fz;
      if (
        tailOn &&
        k1 !== k &&
        k1 >= 1 &&
        L1.type[k1] === R_SOLID &&
        k1 === (L1 === layA ? tkA : tkB)
      ) {
        const ud0 = topMode ? uz : ux;
        const tp = L1 === layA ? tailA : tailB;
        if (tp && ud0 > 0) {
          // homogeneous tail: back to the plane, then weight by its reflection operator and draw a new direction
          const t0 = (fd - L1.start[k1]) / ud0;
          x -= ux * t0;
          z -= uz * t0;
          y -= uy * t0;
          const nn = tp.n;
          // 4-point Lagrange interpolation of the columns of R in the incident cosine
          let j0 = 0;
          while (j0 + 1 < nn && tp.mu[j0 + 1] < ud0) j0++;
          j0 = Math.min(Math.max(j0 - 1, 0), Math.max(nn - 4, 0));
          const jn = Math.min(4, nn);
          let rtot = 0;
          const lw: number[] = [];
          for (let a = 0; a < jn; a++) {
            let l = 1;
            for (let b = 0; b < jn; b++)
              if (b !== a)
                l *= (ud0 - tp.mu[j0 + b]) / (tp.mu[j0 + a] - tp.mu[j0 + b]);
            lw.push(l);
          }
          const colAt = (i: number) => {
            let v = 0;
            for (let a = 0; a < jn; a++) v += lw[a] * tp.R[i * nn + j0 + a];
            return v;
          };
          for (let i = 0; i < nn; i++) rtot += Math.max(colAt(i), 0);
          if (!(rtot > 0)) break;
          const xi = rng.random();
          let ii = 0;
          while (ii < nn - 1 && xi >= tp.cq[ii]) ii++;
          const qi = tp.w[ii];
          const f = Math.max(colAt(ii), 0) / qi;
          w *= f;
          dwL *= f;
          dwP *= f;
          if (!(w > 0)) break;
          const e0 = tp.edge[ii];
          const e1 = tp.edge[ii + 1];
          const mo = e0 + rng.random() * (e1 - e0);
          const sn = Math.sqrt(Math.max(0, 1 - mo * mo));
          const ph = TWO_PI * rng.random();
          uy = sn * Math.sin(ph);
          if (topMode) {
            uz = -mo;
            ux = sn * Math.cos(ph);
            z = L1.start[k1] - EPS;
          } else {
            ux = -mo;
            uz = sn * Math.cos(ph);
            x = j1 * wst + L1.start[k1] - EPS;
            // the core spreads light sideways over many layers: the photon returns at a uniform height in its layer
            z = Math.floor(z / P) * P + P * rng.random();
          }
          continue;
        }
      }
      if (L1.type[k1] === R_FREE || cutB) continue;
      // Material at the flight end.
      let m: number;
      let scale = 1;
      const ty = L1.type[k1];
      if (ty === R_SOLID) m = L1.mat[k1];
      else {
        const st = ty === R_MAIN ? stack : farStack;
        let zz: number;
        if (topMode) {
          const dd = ty === R_MAIN ? fd : fd - L1.start[k1];
          zz = P - (dd % P);
          if (zz >= P) zz = P * 0.999999;
        } else {
          zz = z - Math.floor(z / P) * P;
        }
        m = matAt(st, zz);
        if (ty === R_FAR) scale = L1.scale[k1];
      }
      const mue = scale * mut[m];
      // anchored: the accept / reject draw uses the anchor's collision probability, and the likelihood ratio of the
      // true one against it multiplies the weight (smooth in mut at fixed seeds)
      const mue0 = anc ? scale * anc.mut[m] : mue;
      if (rng.random() * mumax > mue0) {
        if (anc) {
          const f = (mumax - mue) / (mumax - mue0);
          w *= f;
          lr *= f;
          dwL *= f;
          dwP *= f;
        }
        if (wantMut && mue > 0) sMut[m] -= scale / (mumax - mue);
        continue;
      }
      if (anc) {
        const f = mue / mue0;
        w *= f;
        lr *= f;
        dwL *= f;
        dwP *= f;
      }
      if (wantMut) sMut[m] += 1 / mut[m];
      const a = alb[m];
      if (a <= 0) break;
      w *= a;
      dwL *= a;
      dwP *= a;
      if (wantAlb) sAlb[m] += 1 / a;
      if (w < 1e-3 * wgt) {
        if (rng.random() < 0.1) {
          w *= 10;
          dwL *= 10;
          dwP *= 10;
        } else break;
      }
      const ct = hg(ux, uy, uz, gg[m], rng);
      if (wantG) sG[m] += hgScore(ct, gg[m]);
      ux = HG[0];
      uy = HG[1];
      uz = HG[2];
    }
    if (cv && wantAny) {
      const we = escaped ? w : 0;
      const wl = wgt * lr;
      for (let q = 0; q < nb; q++) {
        const sc = q < nm ? sMut[q] : q < 2 * nm ? sG[q - nm] : sRi;
        if (sc === 0) continue;
        cvU[q] += wl * sc;
        cvA[q] += we * wl * sc * sc;
        cvB[q] += wl * wl * sc * sc;
      }
    }
    lrS += lr;
    lrS2 += lr * lr;
    sGG += wgt * wgt;
    if (escaped) {
      sWW += w * w;
      sWG += w * wgt;
      tot += w;
      if (wantAny) {
        for (let m = 0; m < nm; m++) {
          tMut[m] += w * sMut[m];
          tAlb[m] += w * sAlb[m];
          tG[m] += w * sG[m];
        }
        tRi += w * sRi;
        tRb += w * sRb;
        tLam += w * sLam;
        tRl += dwL;
        tRp += dwP;
      }
    }
  }
  const nrm = Math.max(norm, 1e-12);
  const value = tot / nrm;
  // delta-method variance of a ratio of sums: sum (w_i - value wgt_i)^2 / norm^2
  const variance = Math.max(
    (sWW - 2 * value * sWG + value * value * sGG) / (nrm * nrm),
    0,
  );
  const out: KernelOutput = { value, variance, steps };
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
}
