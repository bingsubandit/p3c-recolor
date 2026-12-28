// Second analysis of the see-through test (project/research/s3c-finite-tile-registration-2026-12-28.md): the registered
// readings and scoring with a tile of real size instead of an endless slab. Backward Monte Carlo from the camera, one
// index, isotropic scattering, smooth faces. Fits nothing here; not imported by the app. Lengths mm.
import type { RGB } from '../color';
import { PLA_INDEX } from '../genericOptics';
import { MASK_T, WINDOW_MM } from './s3cPlate';

/** Layers from the bed up: upper end of each (mm above the tile's underside), absorption and scattering (1/mm). */
export interface Layers {
  top: number[];
  mua: number[];
  mus: number[];
}
export interface Scene {
  /** footprint */
  w: number;
  h: number;
  layers: Layers;
  /**
   * board: a lit room, uniform sky, on an endless board of reflectance r. mask: a dark room, the tile on a black mask
   * whose square window (side `hole`, depth `deep`) opens on a Lambert screen of radiance 1.
   */
  floor:
    { kind: 'board'; r: number } | { kind: 'mask'; hole: number; deep: number };
  /** air between the tile and what it lies on */
  gap: number;
  /** side of the central square the reading averages */
  read: number;
  /** what-if, not in the registered model: Beckmann roughness of the faces (0 or absent: smooth) */
  rough?: { top?: number; bottom?: number; side?: number };
  /** what-if, not in the registered model: the sides bonded to a Lambert wall of this reflectance */
  wall?: number;
}
/** Assumed air gap under a loose tile (registration: 0.01 and 0.2 are reported as a sensitivity). */
export const GAP_MM = 0.05;
export const READ_MM = 8;
/** Returns to the screen kept apart, so that a measured screen reflectance can be put in afterwards. */
export const ORDERS = 10;

export function rng(seed: number): () => number {
  // sfc32 (Doty-Humphrey, PractRand), 32-bit output
  let [a, b, c, d] = [0x9e3779b9, 0x243f6a88, seed | 0, 1];
  const next = () => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = ((c << 21) | (c >>> 11)) + t;
    c |= 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 20; i++) next();
  return next;
}

const cosT = { v: 0 };
/** Unpolarised Fresnel reflectance at cosine ci going from index n1 to n2; the refracted cosine in cosT. */
function fresnel(ci: number, n1: number, n2: number): number {
  const s = (n1 / n2) ** 2 * (1 - ci * ci);
  if (s >= 1) return 1;
  const ct = Math.sqrt(1 - s);
  cosT.v = ct;
  const a = (n1 * ci - n2 * ct) / (n1 * ci + n2 * ct);
  const b = (n1 * ct - n2 * ci) / (n1 * ct + n2 * ci);
  return (a * a + b * b) / 2;
}

/** Error function (Abramowitz and Stegun 7.1.26, error below 1.5e-7). */
function erf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const p =
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
      t +
      0.254829592) *
    t;
  return Math.sign(x) * (1 - p * Math.exp(-x * x));
}
/** Height of the next facet met from height h along a direction of cosine c to the outward normal; Infinity: none. */
function nextHeight(c: number, h: number, alpha: number, u: number): number {
  const here = Math.min(1, Math.max(0, 0.5 * (h + 1)));
  if (c > 0.9999) return Infinity;
  if (c < -0.9999) return 2 * u * here - 1;
  if (Math.abs(c) < 1e-4) return h;
  const a = c / Math.sqrt(1 - c * c) / alpha;
  const smith =
    0.5 * (erf(a) - 1) + Math.exp(-a * a) / (2 * Math.sqrt(Math.PI) * a);
  if (c > 0 && u > 1 - here ** smith) return Infinity;
  return 2 * Math.min(1, here / (1 - u) ** (1 / smith)) - 1;
}

const out = { n: 0, a: 0, b: 0, inside: false };
/**
 * A rough face: direction (dn along the outward normal, da, db) after the random walk of Heitz et al. 2016 over
 * Beckmann facets of roughness alpha, uniform heights; result in `out`.
 */
function roughFace(
  dn: number,
  da: number,
  db: number,
  inside: boolean,
  alpha: number,
  n: number,
  u: () => number,
) {
  const sd = alpha / Math.SQRT2;
  let h = 1;
  for (;;) {
    const side = inside ? 1 : -1;
    h = nextHeight(-side * dn, h, alpha, u());
    if (h === Infinity) break;
    const bound = Math.abs(dn) + 4 * sd * Math.hypot(da, db);
    let sa = 0;
    let sb = 0;
    let q = 0;
    do {
      const m = sd * Math.sqrt(-2 * Math.log(1 - u()));
      const p = 2 * Math.PI * u();
      sa = m * Math.cos(p);
      sb = m * Math.sin(p);
      q = side * (dn - sa * da - sb * db);
    } while (u() * bound >= q);
    const l = Math.hypot(1, sa, sb);
    const ci = q / l;
    const [mn, ma, mb] = [side / l, (-side * sa) / l, (-side * sb) / l];
    const [n1, n2] = inside ? [n, 1] : [1, n];
    if (u() < fresnel(ci, n1, n2)) {
      dn -= 2 * ci * mn;
      da -= 2 * ci * ma;
      db -= 2 * ci * mb;
    } else {
      const e = n1 / n2;
      const k = cosT.v - e * ci;
      dn = e * dn + k * mn;
      da = e * da + k * ma;
      db = e * db + k * mb;
      inside = !inside;
      h = -h;
    }
  }
  out.n = dn;
  out.a = da;
  out.b = db;
  out.inside = inside;
}

/**
 * Traces `paths` paths and calls `score(length inside, absorption along it, weight, returns to the screen)` for each
 * contribution of a source; the value is the mean over the paths. The mirror image of the room on the top face is left
 * out, as in the endless model.
 */
export function trace(
  s: Scene,
  paths: number,
  seed: number,
  score: (length: number, tau: number, weight: number, order: number) => void,
  n = PLA_INDEX,
): void {
  const u = rng(seed);
  const { top: roughTop = 0, bottom = 0, side = 0 } = s.rough ?? {};
  const enter = roughTop ? 1 : 1 - ((n - 1) / (n + 1)) ** 2;
  const { top, mua, mus } = s.layers;
  const nl = top.length;
  const t = top[nl - 1];
  const [hx, hy] = [s.w / 2, s.h / 2];
  const board = s.floor.kind === 'board' ? s.floor : null;
  const mask = s.floor.kind === 'mask' ? s.floor : null;
  let [x, y, z, dx, dy, dz] = [0, 0, 0, 0, 0, 0];
  const lambertUp = () => {
    const r = u();
    const p = 2 * Math.PI * u();
    dz = Math.sqrt(1 - r);
    dx = Math.sqrt(r) * Math.cos(p);
    dy = Math.sqrt(r) * Math.sin(p);
  };
  for (let i = 0; i < paths; i++) {
    x = (u() - 0.5) * s.read;
    y = (u() - 0.5) * s.read;
    z = t;
    [dx, dy, dz] = [0, 0, -1];
    let length = 0;
    let tau = 0;
    let weight = enter;
    let order = 0;
    let layer = nl - 1;
    let free = -Math.log(1 - u());
    let inside = true;
    if (roughTop) {
      roughFace(-1, 0, 0, false, roughTop, n, u);
      if (!out.inside) continue;
      [dx, dy, dz] = [out.a, out.b, out.n];
    }
    path: for (;;) {
      if (inside) {
        const zt = dz > 0 ? top[layer] : layer ? top[layer - 1] : 0;
        const az = dz === 0 ? Infinity : (zt - z) / dz;
        const ax = dx === 0 ? Infinity : ((dx > 0 ? hx : -hx) - x) / dx;
        const ay = dy === 0 ? Infinity : ((dy > 0 ? hy : -hy) - y) / dy;
        const ac = mus[layer] > 0 ? free / mus[layer] : Infinity;
        const a = Math.max(0, Math.min(ax, ay, az, ac));
        x += a * dx;
        y += a * dy;
        z += a * dz;
        length += a;
        tau += a * mua[layer];
        if (tau > 30) break;
        if (a === ac) {
          dz = 2 * u() - 1;
          const p = 2 * Math.PI * u();
          const q = Math.sqrt(1 - dz * dz);
          dx = q * Math.cos(p);
          dy = q * Math.sin(p);
          free = -Math.log(1 - u());
          continue;
        }
        free -= a * mus[layer];
        // which face: 0 x, 1 y, 2 z
        const face = a === az ? 2 : a === ax ? 0 : 1;
        if (face === 2) {
          z = zt;
          const next = layer + (dz > 0 ? 1 : -1);
          if (next >= 0 && next < nl) {
            layer = next;
            continue;
          }
        }
        if (face !== 2 && s.wall !== undefined) {
          weight *= s.wall;
          if (weight < 0.01) {
            if (u() > 0.1) break;
            weight *= 10;
          }
          const into = face === 0 ? -Math.sign(dx) : -Math.sign(dy);
          lambertUp();
          if (face === 0) [dx, dz] = [into * dz, dx];
          else [dy, dz] = [into * dz, dy];
          continue;
        }
        const alpha = face !== 2 ? side : dz > 0 ? roughTop : bottom;
        if (alpha) {
          if (face === 2) {
            const o = Math.sign(dz);
            roughFace(Math.abs(dz), dx, dy, true, alpha, n, u);
            [dx, dy, dz] = [out.a, out.b, o * out.n];
          } else if (face === 0) {
            const o = Math.sign(dx);
            roughFace(Math.abs(dx), dy, dz, true, alpha, n, u);
            [dx, dy, dz] = [o * out.n, out.a, out.b];
          } else {
            const o = Math.sign(dy);
            roughFace(Math.abs(dy), dx, dz, true, alpha, n, u);
            [dx, dy, dz] = [out.a, o * out.n, out.b];
          }
          if (out.inside) continue;
          inside = false;
        }
        const ci = Math.abs(face === 2 ? dz : face === 0 ? dx : dy);
        if (alpha) {
          // already outside
        } else if (u() < fresnel(ci, n, 1)) {
          if (face === 2) dz = -dz;
          else if (face === 0) dx = -dx;
          else dy = -dy;
          continue;
        }
        const ct = cosT.v;
        if (alpha) {
          // already turned
        } else if (face === 2) {
          [dx, dy, dz] = [dx * n, dy * n, Math.sign(dz) * ct];
        } else if (face === 0) {
          [dx, dy, dz] = [Math.sign(dx) * ct, dy * n, dz * n];
        } else {
          [dx, dy, dz] = [dx * n, Math.sign(dy) * ct, dz * n];
        }
        inside = false;
      }
      // outside: up to the sky (or the dark room), or down to the board or the mask; the tile is convex
      if (dz >= 0) {
        if (board) score(length, tau, weight, 0);
        break;
      }
      const a = (z + s.gap) / -dz;
      x += a * dx;
      y += a * dy;
      z = -s.gap;
      if (board) {
        weight *= board.r;
        if (weight < 0.01) {
          if (u() > 0.1) break;
          weight *= 10;
        }
        lambertUp();
      } else {
        const m = mask!;
        const half = m.hole / 2;
        if (Math.abs(x) >= half || Math.abs(y) >= half) break;
        x += (m.deep * dx) / -dz;
        y += (m.deep * dy) / -dz;
        if (Math.abs(x) >= half || Math.abs(y) >= half) break;
        score(length, tau, weight, order);
        order++;
        lambertUp();
        x += (m.deep * dx) / dz;
        y += (m.deep * dy) / dz;
        if (Math.abs(x) >= half || Math.abs(y) >= half) break;
      }
      // going up from the floor: does it meet the tile?
      for (;;) {
        const b = (0 - z) / dz;
        const [bx, by] = [x + b * dx, y + b * dy];
        let hit = -1;
        let d = b;
        if (Math.abs(bx) < hx && Math.abs(by) < hy) hit = 2;
        else {
          for (const f of [0, 1]) {
            const [p, v, half] = f === 0 ? [x, dx, hx] : [y, dy, hy];
            const e = v > 0 ? (-half - p) / v : v < 0 ? (half - p) / v : -1;
            if (e <= 0) continue;
            const zz = z + e * dz;
            const o = f === 0 ? y + e * dy : x + e * dx;
            if (zz > 0 && zz < t && Math.abs(o) < (f === 0 ? hy : hx)) {
              hit = f;
              d = e;
            }
          }
        }
        if (hit < 0) {
          if (board) score(length, tau, weight, 0);
          break path;
        }
        x += d * dx;
        y += d * dy;
        z = hit === 2 ? 0 : z + d * dz;
        if (s.wall !== undefined && hit !== 2) break path; // the wall stands there
        const alpha = hit === 2 ? bottom : side;
        if (alpha) {
          if (hit === 2) {
            roughFace(-dz, dx, dy, false, alpha, n, u);
            [dx, dy, dz] = [out.a, out.b, -out.n];
          } else if (hit === 0) {
            const o = -Math.sign(dx);
            roughFace(-Math.abs(dx), dy, dz, false, alpha, n, u);
            [dx, dy, dz] = [o * out.n, out.a, out.b];
          } else {
            const o = -Math.sign(dy);
            roughFace(-Math.abs(dy), dx, dz, false, alpha, n, u);
            [dx, dy, dz] = [out.a, o * out.n, out.b];
          }
          if (!out.inside) continue path;
          layer = 0;
          while (layer < nl - 1 && z >= top[layer]) layer++;
          inside = true;
          continue path;
        }
        const ci = Math.abs(hit === 2 ? dz : hit === 0 ? dx : dy);
        if (u() < fresnel(ci, 1, n)) {
          if (hit === 0) dx = -dx;
          else if (hit === 1) dy = -dy;
          else {
            dz = -dz;
            continue path; // down to the floor again
          }
          if (board) score(length, tau, weight, 0);
          break path;
        }
        const ct = cosT.v;
        [dx, dy, dz] =
          hit === 2
            ? [dx / n, dy / n, ct]
            : hit === 0
              ? [Math.sign(dx) * ct, dy / n, dz / n]
              : [dx / n, Math.sign(dy) * ct, dz / n];
        layer = 0;
        while (layer < nl - 1 && z >= top[layer]) layer++;
        inside = true;
        continue path;
      }
    }
  }
}

export const floorOf = (bg: 'W' | 'K' | 'T', rW: number, rK: number) =>
  bg === 'T'
    ? { kind: 'mask' as const, hole: WINDOW_MM, deep: MASK_T }
    : { kind: 'board' as const, r: bg === 'W' ? rW : rK };

/** Value per order of return to the screen (a board has order 0 only). */
export function values(s: Scene, paths: number, seed: number): number[] {
  const sum = new Array<number>(ORDERS).fill(0);
  trace(s, paths, seed, (_, tau, w, k) => {
    if (k < ORDERS) sum[k] += w * Math.exp(-tau);
  });
  return sum.map((v) => v / paths);
}
/** Value at a screen reflectance. */
export const atScreen = (orders: number[], rd: number) =>
  orders.reduceRight((a, v) => a * rd + v, 0);

// ---- table of the pure pieces: every absorption from one trace per scattering ----------------------------------------

export interface Grid {
  mua: number[];
  mus: number[];
}
const logGrid = (lo: number, hi: number, n: number) =>
  Array.from({ length: n }, (_, i) => lo * (hi / lo) ** (i / (n - 1)));
export const GRID: Grid = {
  mua: [0, ...logGrid(0.002, 4, 23)],
  mus: logGrid(0.004, 5, 15),
};
/** ln-values [mus][mua][order]; order 0 only for boards. */
export type PieceTable = Record<'W' | 'K' | 'T', number[][][]>;
export type Table = Record<string, PieceTable>;

export function pieceTable(
  size: [number, number],
  t: number,
  rW: number,
  rK: number,
  paths: number,
  seed: number,
): PieceTable {
  const of = (bg: 'W' | 'K' | 'T', k: number) =>
    GRID.mus.map((mus, i) => {
      const orders = bg === 'T' ? ORDERS : 1;
      const sum = GRID.mua.map(() => new Array<number>(orders).fill(0));
      trace(
        {
          w: size[0],
          h: size[1],
          layers: { top: [t], mua: [0], mus: [mus] },
          floor: floorOf(bg, rW, rK),
          gap: GAP_MM,
          read: READ_MM,
        },
        paths,
        seed + 100 * k + i,
        (length, _, w, order) => {
          if (order < orders)
            for (let j = 0; j < sum.length; j++)
              sum[j][order] += w * Math.exp(-GRID.mua[j] * length);
        },
      );
      return sum.map((row) =>
        row.map((v) => Math.log(Math.max(1e-12, v / paths))),
      );
    });
  return { W: of('W', 0), K: of('K', 1), T: of('T', 2) };
}

/** Natural cubic spline through (xs, ys) at x (clamped to the range). */
export function spline(xs: number[], ys: number[], x: number): number {
  const n = xs.length;
  const at = Math.min(xs[n - 1], Math.max(xs[0], x));
  const m = new Array<number>(n).fill(0);
  const c = new Array<number>(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const [h0, h1] = [xs[i] - xs[i - 1], xs[i + 1] - xs[i]];
    const rhs = 6 * ((ys[i + 1] - ys[i]) / h1 - (ys[i] - ys[i - 1]) / h0);
    const den = 2 * (h0 + h1) - h0 * c[i - 1];
    c[i] = h1 / den;
    m[i] = (rhs - h0 * m[i - 1]) / den;
  }
  for (let i = n - 2; i > 0; i--) m[i] -= c[i] * m[i + 1];
  let k = 0;
  while (k < n - 2 && at > xs[k + 1]) k++;
  const h = xs[k + 1] - xs[k];
  const [a, b] = [(xs[k + 1] - at) / h, (at - xs[k]) / h];
  return (
    a * ys[k] +
    b * ys[k + 1] +
    (((a ** 3 - a) * m[k] + (b ** 3 - b) * m[k + 1]) * h * h) / 6
  );
}

// ln(mua + 0.01) spreads the grid evenly and keeps mua = 0 on it
const warp = (mua: number) => Math.log(mua + 0.01);
const XA = GRID.mua.map(warp);
const XS = GRID.mus.map(Math.log);

/** Value of one channel of a pure piece from its table, at a screen reflectance (boards: ignored). */
export function lookup(
  table: number[][][],
  mua: number,
  mus: number,
  rd = 0,
): number {
  const orders = table[0][0].map((_, k) =>
    Math.exp(
      spline(
        XS,
        table.map((row) =>
          spline(
            XA,
            row.map((v) => v[k]),
            warp(mua),
          ),
        ),
        Math.log(mus),
      ),
    ),
  );
  return atScreen(orders, rd);
}

export const lookupRgb = (
  table: number[][][],
  mua: RGB,
  mus: number,
  rd: RGB = [0, 0, 0],
) => [0, 1, 2].map((c) => lookup(table, mua[c], mus, rd[c])) as RGB;
