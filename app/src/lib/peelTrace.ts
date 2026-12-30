/**
 * Where the light of a see-through part really comes from near its edges: the refracted ray is followed through the
 * peeled layers of the part, with total internal reflection (image-space refraction: Wyman 2005; with total
 * reflection: Davis and Wyman 2007). At an edge the straight ray leaves after no distance; the refracted one meets
 * the neighbouring face beyond the critical angle and stays inside.
 *
 * All a step needs is the crossings in the pixel it passes: part, distance, facing and normal.
 */
import type { RGB } from './color';
import { fresnelInside } from './internalReflectance';

export type V3 = readonly [number, number, number];
export interface Peeled {
  part: number;
  /** depth along the pixel's ray, mm, in the frame of `depth` */
  dist: number;
  front: boolean;
  /** outward normal of the shell */
  n: V3;
}
export interface PeelView {
  /** unit direction of the camera ray through a point */
  dir(p: V3): V3;
  /** distance of a point along its pixel's ray */
  depth(p: V3): number;
  /** the crossings in the pixel of a point, front to back, those behind an opaque surface included */
  layers(p: V3): readonly Peeled[];
  /** the opaque surface in the pixel of a point: distance, radiance, and whether it is printed (not the floor) */
  opaque(p: V3): { dist: number; rgb: RGB; printed: boolean };
}

/** Steps of one search per mean chord, steps at most, and halvings after it. */
export const TRACE_PER_CHORD = 6;
/** The same for a picture at rest, where there is time for more (the owner's phone: 13 ms at 6). */
export const TRACE_PER_CHORD_REST = 24;
export const TRACE_STEPS = 24;
/** A search reaches as far whatever its sample count: steps at most for `per` samples per chord. */
const stepsFor = (per: number) => (per * TRACE_STEPS) / TRACE_PER_CHORD;
export const TRACE_HALVINGS = 5;
/** Closer than this an opaque surface touches a face, mm: a quarter of a layer. */
export const CONTACT = 0.05;
/** Reflections followed; light still inside after them is taken as mixed. */
export const TRACE_BOUNCES = 3;

export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const along = (p: V3, d: V3, s: number): V3 => [
  p[0] + d[0] * s,
  p[1] + d[1] * s,
  p[2] + d[2] * s,
];
const unit = (v: V3): V3 => {
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** Snell from air into index n; `normal` outward. */
export function refractIn(d: V3, normal: V3, n: number): V3 {
  const ci = -dot(d, normal);
  const ct = Math.sqrt(1 - (1 - ci * ci) / (n * n));
  return unit(along([d[0] / n, d[1] / n, d[2] / n], normal, ci / n - ct));
}

/** Behind a printed opaque surface; the floor is not one: no part reaches below it, and it touches undersides. */
const hidden = (view: PeelView, p: V3) => {
  const g = view.opaque(p);
  return g.printed && view.depth(p) > g.dist;
};

/**
 * Whether a point is in the part (1), outside (0), or in a later part, which replaces it (2). The part's crossings
 * behind an opaque surface are needed here: without them a way that leaves the part behind one seemed to stay in it.
 */
function inside(view: PeelView, part: number, p: V3): 0 | 1 | 2 {
  const z = view.depth(p);
  let open: 0 | 1 = 0;
  let later = 0;
  for (const l of view.layers(p)) {
    if (l.dist > z) break;
    if (l.part === part) open = l.front ? 1 : 0;
    else if (l.part > part) later += l.front ? 1 : -1;
  }
  return later > 0 ? 2 : open;
}

/** Where a way ends: at a face of the part (its normal), or on an opaque surface in the plastic (its radiance). */
export interface Hit {
  mm: number;
  n: V3;
  opaque?: RGB;
  /** in a later part: the way goes on in another material, which is not followed */
  other?: boolean;
}

/** First face of the part, or opaque surface in it, that a ray from inside it meets. */
export function traceExit(
  view: PeelView,
  part: number,
  p: V3,
  t: V3,
  step: number,
  most = TRACE_STEPS,
): Hit | null {
  let lo = 0;
  let hi = 0;
  let was = hidden(view, p);
  for (let k = 1; k <= most && !hi; k++) {
    const at = along(p, t, k * step);
    const now = hidden(view, at);
    if (now && !was) {
      // it goes behind an opaque surface: onto it, unless it passes behind its edge
      let a = lo;
      let b = k * step;
      for (let h = 0; h < TRACE_HALVINGS; h++) {
        const mid = (a + b) / 2;
        if (hidden(view, along(p, t, mid))) b = mid;
        else a = mid;
      }
      const q = along(p, t, b);
      const g = view.opaque(q);
      if (view.depth(q) - g.dist <= b - a && inside(view, part, along(p, t, a)))
        return { mm: b, n: [0, 0, 0], opaque: g.rgb };
    }
    was = now;
    const is = inside(view, part, at);
    if (is === 2) return { mm: k * step, n: [0, 0, 0], other: true };
    if (is) lo = k * step;
    else hi = k * step;
  }
  if (!hi) return null;
  for (let k = 0; k < TRACE_HALVINGS; k++) {
    const mid = (lo + hi) / 2;
    if (inside(view, part, along(p, t, mid))) lo = mid;
    else hi = mid;
  }
  // the face nearest to the last point inside, among those the ray can leave through; then its plane
  const q = along(p, t, lo);
  const z = view.depth(q);
  const d = view.dir(q);
  let best: Hit | null = null;
  let near = Infinity;
  let face = 0;
  for (const l of view.layers(q)) {
    if (l.part !== part) continue;
    const out = dot(l.n, t);
    if (out <= 1e-3) continue;
    const gap = (l.dist - z) * dot(l.n, d);
    if (Math.abs(gap) < near) {
      near = Math.abs(gap);
      face = l.dist;
      best = { mm: Math.max(0, lo + gap / out), n: l.n };
    }
  }
  // a printed surface on that face is fused to it: one interface. Both distances are read in the same pixel, so
  // that their difference is the gap alone, however steeply the face is seen; taken along the face's normal
  if (best) {
    const g = view.opaque(q);
    if (g.printed && Math.abs((g.dist - face) * dot(best.n, d)) < CONTACT)
      best.opaque = g.rgb;
  }
  return best;
}

export interface LightPath {
  /** way inside the plastic, mm */
  mm: number;
  /** reflectance of the face it leaves through */
  f: number;
  /** that face; null: still inside after the last reflection followed */
  n: V3 | null;
  bounces: number;
  /** it ends on an opaque surface in the plastic, with this radiance */
  opaque?: RGB;
}

/** Way of the refracted ray through a solid body. */
export function solidPath(
  view: PeelView,
  part: number,
  p: V3,
  t: V3,
  chord: number,
  n: number,
  per = TRACE_PER_CHORD,
): LightPath | null {
  let mm = 0;
  for (let k = 0; k <= TRACE_BOUNCES; k++) {
    const e = traceExit(view, part, p, t, chord / per, stepsFor(per));
    if (!e) return { mm: mm + chord, f: 1, n: null, bounces: k };
    if (e.other) return k ? { mm: mm + e.mm, f: 1, n: null, bounces: k } : null;
    mm += e.mm;
    if (e.opaque) return { mm, f: 0, n: null, bounces: k, opaque: e.opaque };
    const c = dot(t, e.n);
    const f = fresnelInside(n, Math.min(1, c));
    if (f < 1) return { mm, f, n: e.n, bounces: k };
    p = along(along(p, t, e.mm), e.n, -1e-3 * chord);
    t = along(t, e.n, -2 * c);
  }
  return { mm, f: 1, n: null, bounces: TRACE_BOUNCES + 1 };
}

/**
 * Directions in the face searched for a neighbouring wall, and how far, in walls: 2 reaches every wall whose face is
 * turned by 33 degrees or more from this one, also midway between two directions (sin 33 cos 22.5 = 1 / 2).
 */
export const RIM_PROBES = 8;
export const RIM_REACH = 2;

/**
 * A walled part next to one of its edges: the refracted ray is still in plastic, that of the neighbouring wall, when
 * it has crossed its own. If it meets that wall beyond the critical angle the wall guides it (a flat light guide:
 * the part of the direction along the wall is kept) until it meets another face. Null: no such wall here.
 */
export function rimPath(
  view: PeelView,
  part: number,
  p: V3,
  normal: V3,
  t: V3,
  wall: number,
  chord: number,
  n: number,
  per = TRACE_PER_CHORD,
): LightPath | null {
  const slant = wall / -dot(t, normal);
  const own = traceExit(view, part, p, t, slant / 2, 2);
  let side: V3 | null = null;
  let start: V3 = p;
  let mm = slant;
  if (own?.opaque || own?.other) return null;
  if (own && own.mm < slant) {
    side = own.n;
    mm = own.mm;
    start = along(along(p, t, own.mm), own.n, -wall / 2);
  } else {
    const q = along(p, t, slant);
    const a = unit(
      Math.abs(normal[2]) > 0.9
        ? [
            1 - normal[0] * normal[0],
            -normal[0] * normal[1],
            -normal[0] * normal[2],
          ]
        : [
            -normal[2] * normal[0],
            -normal[2] * normal[1],
            1 - normal[2] * normal[2],
          ],
    );
    const b: V3 = [
      normal[1] * a[2] - normal[2] * a[1],
      normal[2] * a[0] - normal[0] * a[2],
      normal[0] * a[1] - normal[1] * a[0],
    ];
    let near = wall;
    for (let k = 0; k < RIM_PROBES; k++) {
      const w = (2 * Math.PI * k) / RIM_PROBES;
      const e = along(along([0, 0, 0], a, Math.cos(w)), b, Math.sin(w));
      if (inside(view, part, along(q, e, RIM_REACH * wall))) continue;
      const hit = traceExit(view, part, q, e, RIM_REACH * wall, 1);
      if (!hit || hit.opaque || hit.other) continue;
      const gap = hit.mm * dot(e, hit.n);
      if (gap < near) {
        near = gap;
        side = hit.n;
        start = along(q, hit.n, gap - wall / 2);
      }
    }
  }
  if (!side || fresnelInside(n, Math.abs(dot(t, side))) < 1) return null;
  let dir = along(t, side, -dot(t, side));
  for (let k = 1; k <= TRACE_BOUNCES; k++) {
    const len = Math.hypot(...dir);
    const e = traceExit(
      view,
      part,
      start,
      unit(dir),
      chord / per,
      stepsFor(per),
    );
    if (!e) return { mm: mm + chord, f: 1, n: null, bounces: k };
    if (e.other) return { mm: mm + e.mm / len, f: 1, n: null, bounces: k };
    mm += e.mm / len;
    if (e.opaque) return { mm, f: 0, n: null, bounces: k, opaque: e.opaque };
    const c = dot(dir, e.n);
    const f = fresnelInside(n, Math.min(1, c));
    if (f < 1) return { mm, f, n: e.n, bounces: k };
    start = along(along(start, unit(dir), e.mm), e.n, -1e-3 * chord);
    dir = along(dir, e.n, -2 * c);
  }
  return { mm, f: 1, n: null, bounces: TRACE_BOUNCES + 1 };
}
