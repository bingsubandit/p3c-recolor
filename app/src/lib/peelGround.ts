// What opaque surfaces printed into or onto a solid see-through part (painted faces of it among them) do to the light inside it (peelLight.ts,
// `LightPart`): the area of each, weighted by what it does not give back, over the part's free surface; and the mean
// chord 4 V / S of what is left of the body. Found once per model from the opaque triangles.
import type { RGB } from './color';
import { CONTACT } from './peelTrace';
import type { Shells } from './peelParts';
import type { LoadedModel } from './types';

/** An opaque triangle counts by pieces no longer than this, mm (resolution: a face it covers in part counts in part). */
export const PIECE_MM = 1;

type V = [number, number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const at = (a: V, d: V, s: number): V => [
  a[0] + d[0] * s,
  a[1] + d[1] * s,
  a[2] + d[2] * s,
];
const cross = (a: V, b: V): V => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Squared distance from p to the triangle abc (Ericson, Real-Time Collision Detection, 5.1.5). */
function distance2(p: V, a: V, b: V, c: V): number {
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = sub(p, a);
  const to = (q: V) => dot(sub(p, q), sub(p, q));
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return to(a);
  const bp = sub(p, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return to(b);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return to(at(a, ab, d1 / (d1 - d3)));
  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return to(c);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return to(at(a, ac, d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0)
    return to(at(b, sub(c, b), (d4 - d3) / (d4 - d3 + (d5 - d6))));
  const k = 1 / (va + vb + vc);
  return to(at(at(a, ab, vb * k), ac, vc * k));
}

const corner = (p: Float32Array, t: number, k: number): V => {
  const i = t * 9 + k * 3;
  return [p[i], p[i + 1], p[i + 2]];
};

/** Where a point is to a closed shell: on it (within CONTACT), in it, or outside. */
function locator(p: Float32Array, tris: number[]) {
  const lo: V = [Infinity, Infinity, Infinity];
  const hi: V = [-Infinity, -Infinity, -Infinity];
  for (const t of tris)
    for (let k = 0; k < 3; k++)
      corner(p, t, k).forEach((v, a) => {
        lo[a] = Math.min(lo[a], v - CONTACT);
        hi[a] = Math.max(hi[a], v + CONTACT);
      });
  // triangles by the cell of the x-y plane they reach: a point and the ray up from it meet only its cell's
  const side = Math.max(1, Math.round(Math.sqrt(tris.length)));
  const cell = (v: number, a: number) =>
    Math.min(
      side - 1,
      Math.max(0, Math.floor(((v - lo[a]) / (hi[a] - lo[a] || 1)) * side)),
    );
  const cells: number[][] = Array.from({ length: side * side }, () => []);
  for (const t of tris) {
    const c = [0, 1, 2].map((k) => corner(p, t, k));
    const range = (a: number) =>
      [
        cell(Math.min(c[0][a], c[1][a], c[2][a]) - CONTACT, a),
        cell(Math.max(c[0][a], c[1][a], c[2][a]) + CONTACT, a),
      ] as const;
    const [x0, x1] = range(0);
    const [y0, y1] = range(1);
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) cells[x * side + y].push(t);
  }
  const reaches = (q: V) => q.every((v, a) => v >= lo[a] && v <= hi[a]);
  const where = (q: V): 'on' | 'in' | 'out' => {
    if (!reaches(q)) return 'out';
    const list = cells[cell(q[0], 0) * side + cell(q[1], 1)];
    let odd = false;
    // beside the point by less than any edge matters, so that the ray up does not run along one
    const x = q[0] + 1.3e-6;
    const y = q[1] + 2.9e-6;
    for (const t of list) {
      const a = corner(p, t, 0);
      const b = corner(p, t, 1);
      const c = corner(p, t, 2);
      if (distance2(q, a, b, c) < CONTACT * CONTACT) return 'on';
      const d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (d === 0) continue;
      const u = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / d;
      const v = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / d;
      if (u < 0 || v < 0 || u + v > 1) continue;
      if (a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]) > q[2]) odd = !odd;
    }
    return odd ? 'in' : 'out';
  };
  return { lo, hi, where };
}

export interface ShellGround {
  /** 4 V / S over the free surface, mm; 0 when open */
  chord: number;
  /** what opaque surfaces take of the light, per channel */
  ground: RGB;
}

/**
 * Per shell. `solid`: the shells that are 100 % infill; `opaque`: the reflectance of a triangle drawn opaque, null for
 * one that is see-through or hidden.
 */
export function shellGrounds(
  model: Pick<LoadedModel, 'positions'>,
  shells: Shells,
  solid: readonly boolean[],
  opaque: (triangle: number) => RGB | null,
): ShellGround[] {
  const p = model.positions;
  const tris: number[][] = shells.closed.map(() => []);
  shells.of.forEach((s, t) => tris[s].push(t));
  const painted = tris.map((list) => list.filter((t) => opaque(t)));
  return tris.map((list, s) => {
    const whole = {
      chord: shells.area[s] ? (4 * shells.volume[s]) / shells.area[s] : 0,
      ground: [0, 0, 0] as RGB,
    };
    if (!solid[s] || !shells.closed[s]) return whole;
    const shell = locator(p, list);
    let fused = 0;
    let core = 0;
    const taken: RGB = [0, 0, 0];
    painted.forEach((others, o) => {
      if (!others.length) return;
      // every piece of the other shell inside this one: its volume is not the body's
      let within = shells.closed[o] && others.length === tris[o].length;
      for (const t of others) {
        const a = corner(p, t, 0);
        const b = corner(p, t, 1);
        const c = corner(p, t, 2);
        if (
          [0, 1, 2].some(
            (k) =>
              Math.min(a[k], b[k], c[k]) > shell.hi[k] ||
              Math.max(a[k], b[k], c[k]) < shell.lo[k],
          )
        ) {
          within = false;
          continue;
        }
        const e = sub(b, a);
        const f = sub(c, a);
        const longest = Math.sqrt(
          Math.max(dot(e, e), dot(f, f), dot(sub(c, b), sub(c, b))),
        );
        const n = Math.max(1, Math.ceil(longest / PIECE_MM));
        const piece = Math.hypot(...cross(e, f)) / 2 / (n * n);
        const rho = opaque(t)!;
        // the centroids of the n * n equal pieces
        for (let i = 0; i < n; i++)
          for (let j = 0; j < n - i; j++)
            for (const third of j < n - i - 1 ? [1, 2] : [1]) {
              const q = at(
                at(a, e, (i + third / 3) / n),
                f,
                (j + third / 3) / n,
              );
              const is = shell.where(q);
              if (is !== 'in') within = false;
              if (is === 'out') continue;
              if (is === 'on') fused += piece;
              for (let ch = 0; ch < 3; ch++) taken[ch] += (1 - rho[ch]) * piece;
            }
      }
      if (within) core += shells.volume[o];
    });
    const free = shells.area[s] - fused;
    if (free <= 0) return whole;
    return {
      chord: (4 * Math.max(0, shells.volume[s] - core)) / free,
      ground: taken.map((v) => v / free) as RGB,
    };
  });
}
