// Reference renderer for see-through parts of any convex shape, with opaque parts: 3D Monte Carlo backwards from the
// camera, even light from everywhere, Fresnel and Snell (total reflection included) at every plastic-air surface. The
// same light transport as `mc` of peelReference.ts (peel_edge_check.sim.ts compares them on boxes).
import type { RGB } from '../../src/lib/color';
import { INFILL, NN, O, type Vec, WALL } from './peelReference';

/** Where a ray is inside a convex body: distances and outward normals. */
export interface Span {
  t0: number;
  t1: number;
  n0: Vec;
  n1: Vec;
}
export interface Shape {
  span(p: readonly number[], d: readonly number[]): Span | null;
  inside(p: number[]): boolean;
  /** the same body with every face moved in */
  shrink(by: number): Shape | null;
  volume: number;
  area: number;
}

/** Convex body from half spaces n.x <= h (n outward, unit). `volume` and `area` are given by the maker. */
function planes(
  list: { n: Vec; h: number }[],
  size: (by: number) => { volume: number; area: number } | null,
  by = 0,
): Shape {
  const own = list.map((q) => ({ n: q.n, h: q.h - by }));
  const s = size(by)!;
  return {
    ...s,
    inside: (p) =>
      own.every((q) => p[0] * q.n[0] + p[1] * q.n[1] + p[2] * q.n[2] < q.h),
    shrink: (more) => (size(by + more) ? planes(list, size, by + more) : null),
    span(p, d) {
      let t0 = -Infinity;
      let t1 = Infinity;
      let n0 = own[0].n;
      let n1 = own[0].n;
      for (const q of own) {
        const dn = d[0] * q.n[0] + d[1] * q.n[1] + d[2] * q.n[2];
        const g = q.h - (p[0] * q.n[0] + p[1] * q.n[1] + p[2] * q.n[2]);
        if (Math.abs(dn) < 1e-12) {
          if (g < 0) return null;
          continue;
        }
        const t = g / dn;
        if (dn < 0) {
          if (t > t0) [t0, n0] = [t, q.n];
        } else if (t < t1) [t1, n1] = [t, q.n];
      }
      return t1 > t0 ? { t0, t1, n0, n1 } : null;
    },
  };
}
const flip = (n: Vec): Vec => [-n[0], -n[1], -n[2]];
export function boxShape(lo: Vec, size: Vec, turn = 0): Shape {
  const c = Math.cos((turn * Math.PI) / 180);
  const s = Math.sin((turn * Math.PI) / 180);
  const mid = lo.map((v, i) => v + size[i] / 2);
  const ax: Vec[] = [
    [c, s, 0],
    [-s, c, 0],
    [0, 0, 1],
  ];
  const list = ax.flatMap((n, i) => {
    const m = mid[0] * n[0] + mid[1] * n[1] + mid[2] * n[2];
    return [
      { n, h: m + size[i] / 2 },
      { n: flip(n), h: -m + size[i] / 2 },
    ];
  });
  return planes(list, (by) => {
    const [a, b, e] = size.map((v) => v - 2 * by);
    return Math.min(a, b, e) > 0
      ? { volume: a * b * e, area: 2 * (a * b + b * e + a * e) }
      : null;
  });
}
/** Upright prism with a regular polygon of `k` sides and inner radius r. */
export function prismShape(
  c: Vec,
  r: number,
  h: number,
  k: number,
  turn = 0,
): Shape {
  const list: { n: Vec; h: number }[] = [
    { n: [0, 0, 1], h: c[2] + h },
    { n: [0, 0, -1], h: -c[2] },
  ];
  for (let i = 0; i < k; i++) {
    const a = (2 * Math.PI * i) / k + (turn * Math.PI) / 180;
    const n: Vec = [Math.cos(a), Math.sin(a), 0];
    list.push({ n, h: c[0] * n[0] + c[1] * n[1] + r });
  }
  return planes(list, (by) => {
    const q = r - by;
    const z = h - 2 * by;
    if (q <= 0 || z <= 0) return null;
    const base = k * q * q * Math.tan(Math.PI / k);
    return {
      volume: base * z,
      area: 2 * base + 2 * k * q * Math.tan(Math.PI / k) * z,
    };
  });
}
export function cylinderShape(c: Vec, r: number, h: number): Shape {
  return {
    volume: Math.PI * r * r * h,
    area: 2 * Math.PI * r * (r + h),
    inside: (p) =>
      p[2] > c[2] &&
      p[2] < c[2] + h &&
      (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 < r * r,
    shrink: (b) =>
      r > b && h > 2 * b
        ? cylinderShape([c[0], c[1], c[2] + b], r - b, h - 2 * b)
        : null,
    span(p, d) {
      const x = p[0] - c[0];
      const y = p[1] - c[1];
      const a = d[0] ** 2 + d[1] ** 2;
      let t0 = -Infinity;
      let t1 = Infinity;
      let n0: Vec = [0, 0, 1];
      let n1: Vec = [0, 0, 1];
      if (a > 1e-14) {
        const b = x * d[0] + y * d[1];
        const q = b * b - a * (x * x + y * y - r * r);
        if (q <= 0) return null;
        const s = Math.sqrt(q);
        t0 = (-b - s) / a;
        t1 = (-b + s) / a;
        n0 = [(x + d[0] * t0) / r, (y + d[1] * t0) / r, 0];
        n1 = [(x + d[0] * t1) / r, (y + d[1] * t1) / r, 0];
      } else if (x * x + y * y > r * r) return null;
      if (Math.abs(d[2]) > 1e-12) {
        const u = (c[2] - p[2]) / d[2];
        const v = (c[2] + h - p[2]) / d[2];
        const [e, f] = d[2] > 0 ? [u, v] : [v, u];
        const up: Vec = [0, 0, Math.sign(d[2])];
        if (e > t0) [t0, n0] = [e, flip(up)];
        if (f < t1) [t1, n1] = [f, up];
      } else if (p[2] < c[2] || p[2] > c[2] + h) return null;
      return t1 > t0 ? { t0, t1, n0, n1 } : null;
    },
  };
}
export function sphereShape(c: Vec, r: number): Shape {
  return {
    volume: (4 / 3) * Math.PI * r ** 3,
    area: 4 * Math.PI * r * r,
    inside: (p) => p.reduce((s, v, i) => s + (v - c[i]) ** 2, 0) < r * r,
    shrink: (b) => (r > b ? sphereShape(c, r - b) : null),
    span(p, d) {
      const x = p.map((v, i) => v - c[i]);
      const b = x[0] * d[0] + x[1] * d[1] + x[2] * d[2];
      const q = b * b - (x[0] ** 2 + x[1] ** 2 + x[2] ** 2 - r * r);
      if (q <= 0) return null;
      const s = Math.sqrt(q);
      const n = (t: number) => x.map((v, i) => (v + d[i] * t) / r) as Vec;
      return { t0: -b - s, t1: -b + s, n0: n(-b - s), n1: n(-b + s) };
    },
  };
}

/** A part: see-through (`m` a tint of peelReference.ts) or opaque (`paint`, a Lambert colour). */
export interface Body {
  shape: Shape;
  m?: string;
  solid?: boolean;
  paint?: RGB;
  /** area of a painted body fused to the face of a solid part, mm2 (default: it lies inside, its whole area) */
  touch?: number;
}
export interface World {
  bodies: Body[];
  floor: number;
  /** side of a black-and-white check of the floor, mm; `floor` and `dark` alternate */
  check?: number;
  dark?: number;
}
export const floorAt = (w: World, x: number, y: number) =>
  w.check && (Math.floor(x / w.check) + Math.floor(y / w.check)) & 1
    ? (w.dark ?? 0.02)
    : w.floor;

type Region = { shape: Shape; m: string; rho: number; paint?: RGB };
export function regions(w: World): Region[] {
  return w.bodies.flatMap((b) => {
    if (b.paint) return [{ shape: b.shape, m: '', rho: 2, paint: b.paint }];
    const whole = { shape: b.shape, m: b.m!, rho: 1 };
    const core = b.solid ? null : b.shape.shrink(WALL);
    return core ? [whole, { shape: core, m: b.m!, rho: INFILL }] : [whole];
  });
}

let state = 1;
export const reseedShapes = (s: number) => {
  state = s;
};
const rnd = () => {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  let z = state;
  z = Math.imul(z ^ (z >>> 15), z | 1);
  z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
  return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
};
/** Lambert direction about n. */
function lambert(n: Vec): number[] {
  const u = rnd();
  const f = 2 * Math.PI * rnd();
  const r = Math.sqrt(u);
  const z = Math.sqrt(1 - u);
  const a: Vec = Math.abs(n[0]) > 0.7 ? [0, 1, 0] : [1, 0, 0];
  let e = [
    n[1] * a[2] - n[2] * a[1],
    n[2] * a[0] - n[0] * a[2],
    n[0] * a[1] - n[1] * a[0],
  ];
  const l = Math.hypot(...e);
  e = e.map((v) => v / l);
  const g = [
    n[1] * e[2] - n[2] * e[1],
    n[2] * e[0] - n[0] * e[2],
    n[0] * e[1] - n[1] * e[0],
  ];
  return [0, 1, 2].map(
    (i) => r * Math.cos(f) * e[i] + r * Math.sin(f) * g[i] + z * n[i],
  );
}
const GAP = 0.01;

/** Radiance toward the camera along `dir` from `cam`, one channel; an even sky is 1. */
export function render(
  w: World,
  cam: readonly number[],
  dir: readonly number[],
  ch: number,
  photons: number,
  opt: { n?: number; scatter?: number } = {},
): number {
  const NI = opt.n ?? NN;
  const list = regions(w);
  const at = (p: number[]) => {
    for (let i = list.length - 1; i >= 0; i--)
      if (list[i].shape.inside(p)) return list[i];
    return null;
  };
  let sum = 0;
  for (let k = 0; k < photons; k++) {
    let p = [...cam];
    let d = [...dir];
    let weight = 1;
    let cur = at(p);
    let first = true;
    for (let it = 0; it < 4000; it++) {
      let t = Infinity;
      let n: Vec = [0, 0, 1];
      for (const q of list) {
        const s = q.shape.span(p, d);
        if (!s) continue;
        if (s.t0 > 1e-7 && s.t0 < t) [t, n] = [s.t0, s.n0];
        else if (s.t1 > 1e-7 && s.t1 < t) [t, n] = [s.t1, s.n1];
      }
      const tf = d[2] < 0 ? -(p[2] + GAP) / d[2] : Infinity;
      const o = cur ? O[cur.m] : null;
      const mus = o ? o.mut[ch] * o.alb[ch] * (opt.scatter ?? 1) : 0;
      const mu1 = o ? o.mut[ch] * (1 - o.alb[ch]) + mus : 0;
      const mu = cur ? mu1 * cur.rho : 0;
      const tc = mu > 0 ? -Math.log(1 - rnd()) / mu : Infinity;
      const tm = Math.min(t, tf, tc);
      if (tm === Infinity) {
        sum += weight;
        break;
      }
      p = [p[0] + d[0] * tm, p[1] + d[1] * tm, p[2] + d[2] * tm];
      if (tm === tc) {
        weight *= mus / mu1;
        const z = 2 * rnd() - 1;
        const f = 2 * Math.PI * rnd();
        const r = Math.sqrt(1 - z * z);
        d = [r * Math.cos(f), r * Math.sin(f), z];
      } else if (tm === tf) {
        weight *= floorAt(w, p[0], p[1]);
        d = lambert([0, 0, 1]);
        p[2] = -GAP + 1e-6;
        cur = at(p);
      } else {
        let dn = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
        if (dn > 0) {
          n = flip(n);
          dn = -dn;
        }
        // n now looks back along the ray
        const nx = at([
          p[0] - n[0] * 1e-5,
          p[1] - n[1] * 1e-5,
          p[2] - n[2] * 1e-5,
        ]);
        if (nx?.paint) {
          weight *= nx.paint[ch];
          d = lambert(n);
          p = [p[0] + n[0] * 1e-6, p[1] + n[1] * 1e-6, p[2] + n[2] * 1e-6];
          if (!cur) first = false;
        } else {
          const s1 = cur?.rho === 1;
          const s2 = nx?.rho === 1;
          if (s1 === s2) cur = nx;
          else {
            const m = s1 ? NI : 1 / NI;
            const st2 = m * m * (1 - dn * dn);
            const ci = -dn;
            let R = 1;
            let ct = 0;
            if (st2 < 1) {
              ct = Math.sqrt(1 - st2);
              const rs = (m * ci - ct) / (m * ci + ct);
              const rp = (m * ct - ci) / (m * ct + ci);
              R = (rs * rs + rp * rp) / 2;
            }
            if (rnd() < R) {
              if (!s1 && first) break;
              d = [
                d[0] - 2 * dn * n[0],
                d[1] - 2 * dn * n[1],
                d[2] - 2 * dn * n[2],
              ];
            } else {
              d = d.map((v, i) => m * v + (m * ci - ct) * n[i]);
              cur = nx;
              first = false;
            }
          }
        }
      }
      if (weight < 0.02) {
        if (rnd() < 0.5) break;
        weight *= 2;
      }
    }
  }
  return sum / photons;
}
