// The flat faces a model can stand on: the facets of its convex hull (a model resting on a flat bed touches it
// with a part of its hull), merged where they lie in one plane, leaving out those it would not stand on.
//
// Coplanar: every corner within COPLANAR_MM of the plane of the region's largest triangle. Assumption: a tenth of
// the usual 0.2 mm layer, so the whole region goes down in the first layer with room to spare. It also keeps a
// curved surface from reading as flat: on a radius of 10 mm the region this merges is 0.6 mm wide.
//
// Standing: the hull's centre of mass (uniform solid) must lie over the region, and the model must be able to
// lean MIN_TIP_DEG before it tips: atan(d / h), d the distance from that point to the region's edge and h the
// centre's height. It is the usual stable-pose test with a margin, so it needs no size in mm or mm2. The 5 degrees
// are an assumption: less than that is a nudge. A region left out can still be laid down by clicking its surface.
import { Vector3 } from 'three';
import { ConvexHull } from 'three/examples/jsm/math/ConvexHull.js';
import { weldCorners } from './smoothNormals';

export const COPLANAR_MM = 0.02;
export const MIN_TIP_DEG = 5;

export interface StandingFace {
  /** unit outward normal */
  normal: [number, number, number];
  /** triangles of the region, 9 numbers each */
  tris: Float32Array;
  /** boundary segments, 6 numbers each */
  rim: Float32Array;
}

/** Corners welded to vertices, and the triangles at each vertex (CSR): for walking the surface. */
export interface Surface {
  ids: Int32Array;
  start: Int32Array;
  tris: Int32Array;
}

export interface Standing {
  faces: StandingFace[];
  surface: Surface;
}

type V = [number, number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

function segmentDistance(p: V, a: V, b: V): number {
  const ab = sub(b, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1)));
  const d = sub(p, [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t]);
  return Math.hypot(...d);
}

interface Face {
  normal: Vector3;
  area: number;
  edge: HalfEdge;
}
interface HalfEdge {
  head(): { point: Vector3 };
  tail(): { point: Vector3 } | null;
  next: HalfEdge;
  twin: HalfEdge;
  face: Face;
}

const edgesOf = (f: Face): HalfEdge[] => [
  f.edge,
  f.edge.next,
  f.edge.next.next,
];

export function standingFaces(positions: Float32Array): Standing {
  let min = Infinity;
  let max = -Infinity;
  for (const v of positions) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const { ids, count } = weldCorners(
    positions,
    Math.max((max - min) * 1e-6, 1e-9),
  );
  const start = new Int32Array(count + 1);
  for (const v of ids) start[v + 1]++;
  for (let v = 0; v < count; v++) start[v + 1] += start[v];
  const fill = start.slice(0, count);
  const tris = new Int32Array(ids.length);
  const points: Vector3[] = new Array(count);
  for (let c = 0; c < ids.length; c++) {
    const v = ids[c];
    tris[fill[v]++] = (c / 3) | 0;
    points[v] ??= new Vector3().fromArray(positions, c * 3);
  }
  const surface = { ids, start, tris };
  if (count < 4) return { faces: [], surface };
  if (count <= ALL_POINTS)
    return { faces: facesOf(points, MIN_TIP_DEG), surface };
  // A big model: first the hull of its outermost points in evenly spread directions, then once more with every
  // point on the planes that could be faces, so their outlines are exact.
  const sample = supportPoints(points);
  const near = facesOf(sample, MIN_TIP_DEG / 2);
  if (!near.length) return { faces: [], surface };
  const more = new Set(sample);
  for (const f of near) {
    const [nx, ny, nz] = f.normal;
    const level =
      nx * f.tris[0] + ny * f.tris[1] + nz * f.tris[2] - COPLANAR_MM;
    for (const p of points)
      if (nx * p.x + ny * p.y + nz * p.z >= level) more.add(p);
  }
  return { faces: facesOf([...more], MIN_TIP_DEG), surface };
}

/** Above this many vertices the hull is built from a sample first (the full hull of a 250k sphere takes 14 s). */
const ALL_POINTS = 20000;
const DIRECTIONS = 1024;

/** The points farthest out in DIRECTIONS evenly spread directions (a Fibonacci sphere). */
function supportPoints(points: Vector3[]): Vector3[] {
  const flat = new Float64Array(points.length * 3);
  points.forEach((p, i) => p.toArray(flat, i * 3));
  const golden = Math.PI * (3 - Math.sqrt(5));
  const out = new Set<number>();
  for (let k = 0; k < DIRECTIONS; k++) {
    const z = 1 - (2 * k + 1) / DIRECTIONS;
    const r = Math.sqrt(1 - z * z);
    const x = Math.cos(golden * k) * r;
    const y = Math.sin(golden * k) * r;
    let best = 0;
    let far = -Infinity;
    for (let i = 0; i < flat.length; i += 3) {
      const d = x * flat[i] + y * flat[i + 1] + z * flat[i + 2];
      if (d > far) {
        far = d;
        best = i / 3;
      }
    }
    out.add(best);
  }
  return [...out].map((i) => points[i]);
}

/** The faces of the hull of `points` that the model would stand on. */
function facesOf(points: Vector3[], minTipDeg: number): StandingFace[] {
  let hull: Face[];
  try {
    hull = new ConvexHull().setFromPoints(points).faces as unknown as Face[];
  } catch {
    return []; // all points in one plane: no solid to stand
  }
  const corners = (f: Face): V[] =>
    edgesOf(f).map((e) => e.head().point.toArray() as V);

  // centre of mass of the hull as a uniform solid: tetrahedra from one of its points
  const o = points[0].toArray() as V;
  const com: V = [0, 0, 0];
  let volume = 0;
  for (const f of hull) {
    const [a, b, c] = corners(f);
    const v = dot(sub(a, o), cross(sub(b, o), sub(c, o)));
    volume += v;
    for (let k = 0; k < 3; k++) com[k] += (v * (o[k] + a[k] + b[k] + c[k])) / 4;
  }
  if (!(Math.abs(volume) > 0)) return [];
  for (let k = 0; k < 3; k++) com[k] /= volume;

  const faces: StandingFace[] = [];
  const taken = new Set<Face>();
  const tan = Math.tan((minTipDeg * Math.PI) / 180);
  for (const seed of [...hull].sort((a, b) => b.area - a.area)) {
    if (taken.has(seed)) continue;
    taken.add(seed);
    const n = seed.normal.toArray() as V;
    const at = corners(seed)[0];
    const region = [seed];
    const inRegion = new Set(region);
    for (let i = 0; i < region.length; i++)
      for (const e of edgesOf(region[i])) {
        const f = e.twin.face;
        if (
          taken.has(f) ||
          dot(f.normal.toArray() as V, n) <= 0 ||
          corners(f).some((p) => Math.abs(dot(sub(p, at), n)) > COPLANAR_MM)
        )
          continue;
        taken.add(f);
        inRegion.add(f);
        region.push(f);
      }
    const sum: V = [0, 0, 0];
    for (const f of region)
      for (let k = 0; k < 3; k++) sum[k] += f.normal.getComponent(k) * f.area;
    const len = Math.hypot(...sum);
    const normal: V = [sum[0] / len, sum[1] / len, sum[2] / len];
    const height = dot(sub(at, com), normal);
    const foot: V = [
      com[0] + normal[0] * height,
      com[1] + normal[1] * height,
      com[2] + normal[2] * height,
    ];
    let inside = false;
    let edge = Infinity;
    const rim: number[] = [];
    for (const f of region) {
      const p = corners(f);
      inside ||= [0, 1, 2].every(
        (k) =>
          dot(cross(sub(p[(k + 1) % 3], p[k]), sub(foot, p[k])), normal) >=
          -1e-9,
      );
      for (const e of edgesOf(f)) {
        if (inRegion.has(e.twin.face)) continue;
        const a = e.tail()!.point.toArray() as V;
        const b = e.head().point.toArray() as V;
        edge = Math.min(edge, segmentDistance(foot, a, b));
        rim.push(...a, ...b);
      }
    }
    if (!inside || edge < height * tan) continue;
    faces.push({
      normal,
      tris: new Float32Array(region.flatMap((f) => corners(f).flat())),
      rim: new Float32Array(rim),
    });
  }
  return faces;
}

/**
 * The flat patch of the surface around triangle `tri`: the triangles joined to it through shared corners whose
 * corners all lie within COPLANAR_MM of its plane and that face the same side.
 */
export function flatPatch(
  positions: Float32Array,
  surface: Surface,
  tri: number,
): number[] {
  const point = (c: number): V => [
    positions[c * 3],
    positions[c * 3 + 1],
    positions[c * 3 + 2],
  ];
  const normalOf = (t: number): V =>
    cross(
      sub(point(t * 3 + 1), point(t * 3)),
      sub(point(t * 3 + 2), point(t * 3)),
    );
  const raw = normalOf(tri);
  const len = Math.hypot(...raw) || 1;
  const n: V = [raw[0] / len, raw[1] / len, raw[2] / len];
  const at = point(tri * 3);
  const region = [tri];
  const seen = new Set(region);
  for (let i = 0; i < region.length; i++)
    for (let c = 0; c < 3; c++) {
      const v = surface.ids[region[i] * 3 + c];
      for (let a = surface.start[v]; a < surface.start[v + 1]; a++) {
        const t = surface.tris[a];
        if (seen.has(t)) continue;
        seen.add(t);
        if (
          dot(normalOf(t), n) > 0 &&
          [0, 1, 2].every(
            (k) => Math.abs(dot(sub(point(t * 3 + k), at), n)) <= COPLANAR_MM,
          )
        )
          region.push(t);
      }
    }
  return region;
}
