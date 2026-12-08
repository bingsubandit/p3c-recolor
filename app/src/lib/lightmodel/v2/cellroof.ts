/**
 * Boundary operators of the roof cell (cell2d.ts, step 3 of project/research/deterministic-rte-nonflat.md).
 *
 * Geometry (kernel.ts, face mode, theta < 90): layer j (z in [jP, (j+1)P)) is solid for depth d = x - j w, with
 * w = P / tan(theta); the structure is invariant under (x, z) -> (x + w, z + P). The cell is one layer strip
 * (z in [0, P)) in its own frame: a printed wall S1 = [0, D), a free gap [D, D + G), a far wall S2 = [D + G, X) and
 * an absorbing terminal beyond X. Crossing the top of the strip lands at the bottom of the next frame at x - w
 * (crossing the bottom: x + w). The macro plane is the line x = (w / P)(z - P); a void ray that crosses it outward
 * escapes (it counts), inward it is the camera beam.
 *
 * Faces of the solid: risers and gap faces (normal along x) and the strip's top and bottom (normal along z). A
 * z-face element is a contact (the neighbour across the strip boundary is solid: the trace continues, shifted by w),
 * exposed (void across it: Fresnel ri, specular, else a void ray), or absorbing (terminal).
 *
 * The void rays are traced exactly (`march`). Inflow data of an exposed face = (1 - ri) x the L2 projection of the
 * traces of the faces its backward rays hit (radiance is invariant along a ray) + ri x the mirror ordinate's outflow
 * at the same face; rays that reach the macro plane carry the camera beam amplitude. The value J is the energy that
 * leaves exposed faces on rays that escape through the plane.
 */
import { gaussLegendre01 } from './ad';

export const F_F = 0; // riser, left face of S1
export const F_G1 = 1; // right face of S1 (gap side)
export const F_G2 = 2; // left face of S2 (gap side)
export const F_T = 3; // top of the strip
export const F_B = 4; // bottom of the strip

export interface RoofOrd {
  ux: number;
  uz: number;
  /** camera beam amplitude on rays that arrive from outside (0: none) */
  src: number;
  /** ordinate with ux flipped / with uz flipped */
  mirX: number;
  mirZ: number;
  /** weight of the ordinate in the energy flux */
  wout: number;
}

export interface RoofInput {
  P: number;
  w: number;
  D: number;
  G: number;
  X: number;
  xLo: ArrayLike<number>;
  xHi: ArrayLike<number>;
  ze: ArrayLike<number>;
  ords: RoofOrd[];
  /** trace layout of one ordinate (see cell2d.ts) */
  TS: number;
  tF: number;
  tG1: number;
  tG2: number;
  tT: number;
  tB: number;
  /** length of the macro plane per period */
  Lplane: number;
  /** y index of slot 1 of ordinate m; slot 2 is S1 further, the wrap slot 2 S1 further */
  slotOff: (m: number) => number;
  S1: number;
}

export interface RoofOps {
  bRow: Int32Array;
  bCol: Int32Array;
  bVal: Float64Array;
  /** 0: coefficient 1, 1: ri, 2: 1 - ri */
  bKind: Uint8Array;
  sRow: Int32Array;
  sVal: Float64Array;
  jCol: Int32Array;
  jVal: Float64Array;
  /** first entry of ordinate m in bRow/bCol/bVal and in jCol/jVal (length M + 1; entries are grouped by ordinate) */
  bStart: Int32Array;
  jStart: Int32Array;
}

type Hit =
  | { kind: 'face'; face: number; pos: number }
  | { kind: 'out' }
  | { kind: 'abs' };

const GQ = gaussLegendre01(4);

export function buildRoofOps(g: RoofInput): RoofOps {
  const { P, w, D, G, X } = g;
  const nx = g.xLo.length;
  const nz = g.ze.length - 1;
  const slope = w / P;
  const hxOf = (i: number) => g.xHi[i] - g.xLo[i];
  const hzOf = (i: number) => g.ze[i + 1] - g.ze[i];
  const inS1 = (x: number) => x >= 0 && x < D;
  const inS2 = (x: number) => x >= D + G && x < X;
  const hasGap = G > 0;
  const solid = (x: number) => inS1(x) || inS2(x);

  const march = (x0: number, z0: number, dx: number, dz: number): Hit => {
    let x = x0;
    let z = z0;
    for (let it = 0; it < 4_000_000; it++) {
      const tz = dz > 0 ? (P - z) / dz : dz < 0 ? -z / dz : Infinity;
      let tx = Infinity;
      let fx = -1;
      if (x < 0) {
        if (dx > 0) {
          tx = -x / dx;
          fx = F_F;
        }
      } else if (x >= D && x < D + G) {
        if (dx > 0) {
          tx = (D + G - x) / dx;
          fx = F_G2;
        } else if (dx < 0) {
          tx = (D - x) / dx;
          fx = F_G1;
        }
      }
      let tp = Infinity;
      if (x < 0) {
        const den = slope * dz - dx;
        const f = x - slope * (z - P);
        if (den > 1e-15 && f > 0) tp = f / den;
      }
      if (tp < tx && tp < tz) return { kind: 'out' };
      if (tx <= tz && tx < Infinity) {
        return { kind: 'face', face: fx, pos: z + dz * tx };
      }
      if (tz === Infinity) return { kind: 'abs' };
      x += dx * tz;
      if (dz > 0) {
        z = 0;
        x -= w;
      } else {
        z = P;
        x += w;
      }
      if (x >= X) return { kind: 'abs' };
      if (inS1(x) || inS2(x))
        return { kind: 'face', face: dz > 0 ? F_B : F_T, pos: x };
    }
    return { kind: 'abs' };
  };

  const locate = (edges: ArrayLike<number>, n: number, v: number) => {
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (edges[mid] <= v) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };

  const bRow: number[] = [];
  const bCol: number[] = [];
  const bVal: number[] = [];
  const bKind: number[] = [];
  const sRow: number[] = [];
  const sVal: number[] = [];
  const jCol: number[] = [];
  const jVal: number[] = [];

  /** trace offset of a face's data of ordinate m */
  const tOff = (f: number) =>
    f === F_F
      ? g.tF
      : f === F_G1
        ? g.tG1
        : f === F_G2
          ? g.tG2
          : f === F_T
            ? g.tT
            : g.tB;
  const faceEdges = (f: number) => (f === F_T || f === F_B ? g.xLo : g.ze);
  const faceN = (f: number) => (f === F_T || f === F_B ? nx : nz);

  /** projection entries of a target element onto the traces of a source reached at positions `src(q)` */
  const addTarget = (
    m: number,
    row0: number,
    h: number,
    a: number,
    kind: number,
    srcFn: (pos: number) => Hit,
    srcAmp: number,
    coefMul: number,
  ) => {
    // L2 projection with the inverse face mass (2/h) [[2, -1], [-1, 2]]
    const minv = [
      [4 / h, -2 / h],
      [-2 / h, 4 / h],
    ];
    const bsrc = [0, 0];
    const acc = new Map<number, number[]>(); // col -> contribution per target basis i'
    for (let q = 0; q < 4; q++) {
      const t = a + h * GQ.x[q];
      const wq = h * GQ.w[q];
      const ph = [1 - GQ.x[q], GQ.x[q]];
      const hit = srcFn(t);
      if (hit.kind === 'out') {
        if (srcAmp > 0)
          for (let i = 0; i < 2; i++) bsrc[i] += wq * ph[i] * srcAmp;
      } else if (hit.kind === 'face') {
        const ed = faceEdges(hit.face);
        const n = faceN(hit.face);
        const e = Math.min(n - 1, Math.max(0, locate(ed, n, hit.pos)));
        const he = hit.face === F_T || hit.face === F_B ? hxOf(e) : hzOf(e);
        const xi = Math.min(1, Math.max(0, (hit.pos - ed[e]) / he));
        const sh = [1 - xi, xi];
        for (let j = 0; j < 2; j++) {
          const col = m * g.TS + tOff(hit.face) + 2 * e + j;
          let v = acc.get(col);
          if (!v) {
            v = [0, 0];
            acc.set(col, v);
          }
          for (let i = 0; i < 2; i++) v[i] += wq * ph[i] * sh[j];
        }
      }
    }
    for (const [col, v] of acc)
      for (let i = 0; i < 2; i++) {
        const val = minv[i][0] * v[0] + minv[i][1] * v[1];
        if (val !== 0) {
          bRow.push(row0 + i);
          bCol.push(col);
          bVal.push(coefMul * val);
          bKind.push(kind);
        }
      }
    if (bsrc[0] !== 0 || bsrc[1] !== 0)
      for (let i = 0; i < 2; i++) {
        const val = minv[i][0] * bsrc[0] + minv[i][1] * bsrc[1];
        sRow.push(row0 + i);
        sVal.push(val);
      }
  };

  const EPS = 1e-12;
  const bStart: number[] = [];
  const jStart: number[] = [];
  for (let m = 0; m < g.ords.length; m++) {
    bStart.push(bRow.length);
    jStart.push(jCol.length);
    const o = g.ords[m];
    const s1 = g.slotOff(m);
    const s2 = s1 + g.S1;
    const sw = s2 + g.S1;
    const bx = -o.ux;
    const bz = -o.uz;
    const mx = o.mirX * g.TS;
    const mz = o.mirZ * g.TS;
    // x faces: inflow of ux > 0 at F and G2, of ux < 0 at G1
    if (o.ux > 0) {
      for (let cz = 0; cz < nz; cz++) {
        const a = g.ze[cz];
        const h = hzOf(cz);
        // riser (F): reflection from the mirror's outflow, void rays from backward tracing
        for (let i = 0; i < 2; i++) {
          bRow.push(s1 + 2 * cz + i);
          bCol.push(mx + g.tF + 2 * cz + i);
          bVal.push(1);
          bKind.push(1);
        }
        addTarget(
          m,
          s1 + 2 * cz,
          h,
          a,
          2,
          (t) => march(-EPS, t, bx, bz),
          o.src,
          1,
        );
        if (hasGap) {
          for (let i = 0; i < 2; i++) {
            bRow.push(s2 + 2 * cz + i);
            bCol.push(mx + g.tG2 + 2 * cz + i);
            bVal.push(1);
            bKind.push(1);
          }
          addTarget(
            m,
            s2 + 2 * cz,
            h,
            a,
            2,
            (t) => march(D + G - EPS, t, bx, bz),
            o.src,
            1,
          );
        }
      }
    } else if (hasGap) {
      for (let cz = 0; cz < nz; cz++) {
        const a = g.ze[cz];
        const h = hzOf(cz);
        for (let i = 0; i < 2; i++) {
          bRow.push(s2 + 2 * cz + i);
          bCol.push(mx + g.tG1 + 2 * cz + i);
          bVal.push(1);
          bKind.push(1);
        }
        addTarget(
          m,
          s2 + 2 * cz,
          h,
          a,
          2,
          (t) => march(D + EPS, t, bx, bz),
          o.src,
          1,
        );
      }
    }
    // z faces
    for (let cx = 0; cx < nx; cx++) {
      const a = g.xLo[cx];
      const h = hxOf(cx);
      const xm = a + 0.5 * h;
      if (o.uz > 0) {
        // bottom inflow
        const xs = xm + w;
        if (solid(xm) && solid(xs)) {
          // contact: the top trace of the same ordinate, shifted by w
          addTarget(
            m,
            sw + 2 * cx,
            h,
            a,
            0,
            (t) => ({ kind: 'face', face: F_T, pos: t + w }),
            0,
            1,
          );
        } else if (solid(xm) && xs >= X) {
          // terminal: no inflow
        } else {
          for (let i = 0; i < 2; i++) {
            bRow.push(sw + 2 * cx + i);
            bCol.push(mz + g.tB + 2 * cx + i);
            bVal.push(1);
            bKind.push(1);
          }
          addTarget(
            m,
            sw + 2 * cx,
            h,
            a,
            2,
            (t) => march(t, 0, bx, bz),
            o.src,
            1,
          );
        }
      } else if (o.uz < 0) {
        const xs = xm - w;
        if (solid(xm) && solid(xs)) {
          addTarget(
            m,
            sw + 2 * cx,
            h,
            a,
            0,
            (t) => ({ kind: 'face', face: F_B, pos: t - w }),
            0,
            1,
          );
        } else {
          for (let i = 0; i < 2; i++) {
            bRow.push(sw + 2 * cx + i);
            bCol.push(mz + g.tT + 2 * cx + i);
            bVal.push(1);
            bKind.push(1);
          }
          addTarget(
            m,
            sw + 2 * cx,
            h,
            a,
            2,
            (t) => march(t, P, bx, bz),
            o.src,
            1,
          );
        }
      }
    }
    // J: energy that leaves exposed faces on rays that escape
    const jAdd = (
      face: number,
      e: number,
      h: number,
      a: number,
      startFn: (t: number) => Hit,
      wgt: number,
    ) => {
      for (let q = 0; q < 4; q++) {
        const t = a + h * GQ.x[q];
        const hit = startFn(t);
        if (hit.kind !== 'out') continue;
        const wq = h * GQ.w[q];
        const ph = [1 - GQ.x[q], GQ.x[q]];
        for (let j = 0; j < 2; j++) {
          jCol.push(m * g.TS + tOff(face) + 2 * e + j);
          jVal.push((wgt * wq * ph[j]) / g.Lplane);
        }
      }
    };
    if (o.ux < 0) {
      const wgt = o.wout * -o.ux;
      for (let cz = 0; cz < nz; cz++) {
        jAdd(
          F_F,
          cz,
          hzOf(cz),
          g.ze[cz],
          (t) => march(-EPS, t, o.ux, o.uz),
          wgt,
        );
        if (hasGap)
          jAdd(
            F_G2,
            cz,
            hzOf(cz),
            g.ze[cz],
            (t) => march(D + G - EPS, t, o.ux, o.uz),
            wgt,
          );
      }
    } else if (hasGap) {
      const wgt = o.wout * o.ux;
      for (let cz = 0; cz < nz; cz++)
        jAdd(
          F_G1,
          cz,
          hzOf(cz),
          g.ze[cz],
          (t) => march(D + EPS, t, o.ux, o.uz),
          wgt,
        );
    }
    for (let cx = 0; cx < nx; cx++) {
      const a = g.xLo[cx];
      const h = hxOf(cx);
      const xm = a + 0.5 * h;
      if (o.uz > 0) {
        // outflow at the top, exposed when the next frame's x - w is void
        const xs = xm - w;
        if (!(solid(xm) && solid(xs)))
          jAdd(F_T, cx, h, a, (t) => march(t, P, o.ux, o.uz), o.wout * o.uz);
      } else if (o.uz < 0) {
        const xs = xm + w;
        const contact = solid(xm) && solid(xs);
        const term = solid(xm) && xs >= X;
        if (!contact && !term)
          jAdd(F_B, cx, h, a, (t) => march(t, 0, o.ux, o.uz), o.wout * -o.uz);
      }
    }
  }
  return {
    bRow: Int32Array.from(bRow),
    bCol: Int32Array.from(bCol),
    bVal: Float64Array.from(bVal),
    bKind: Uint8Array.from(bKind),
    sRow: Int32Array.from(sRow),
    sVal: Float64Array.from(sVal),
    jCol: Int32Array.from(jCol),
    jVal: Float64Array.from(jVal),
    bStart: Int32Array.from([...bStart, bRow.length]),
    jStart: Int32Array.from([...jStart, jCol.length]),
  };
}
