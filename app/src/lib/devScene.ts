// A tiny 3D drawing of a printed object for the `?dev` step examples: convex solids (boxes, roofed profiles, a rounded
// base), a pinhole camera that looks along a chosen direction, flat shading and a painter's order. No WebGL: the result
// is a list of SVG polygons, so it renders in tests and in the page alike. The solids are built from the print plans'
// own geometry (devSteps.ts) and the dots are drawn at the very corners the scorer expects (single source of truth).
import type { V3 } from './calibration/v3/types';

export type SolidKind = 'base' | 'strip' | 'pin' | 'unit';

export interface Face {
  pts: V3[];
  /** outward unit normal */
  n: V3;
}
export interface Solid {
  id: string;
  kind: SolidKind;
  fill: string;
  faces: Face[];
  /** every corner of the solid (a clicked point must be one of them) */
  verts: V3[];
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const mean = (pts: V3[]): V3 => [
  pts.reduce((s, p) => s + p[0], 0) / pts.length,
  pts.reduce((s, p) => s + p[1], 0) / pts.length,
  pts.reduce((s, p) => s + p[2], 0) / pts.length,
];

/** A convex solid from its faces (vertex lists); the normals are turned to point away from the middle. */
export function solid(
  id: string,
  kind: SolidKind,
  fill: string,
  faceVerts: V3[][],
): Solid {
  const all = faceVerts.flat();
  const mid = mean(all);
  const faces = faceVerts.map((pts) => {
    let n = unit(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
    if (dot(n, sub(mean(pts), mid)) < 0) n = [-n[0], -n[1], -n[2]];
    return { pts, n };
  });
  const verts: V3[] = [];
  for (const p of all)
    if (!verts.some((q) => sub(p, q).every((d) => Math.abs(d) < 1e-6)))
      verts.push(p);
  return { id, kind, fill, faces, verts };
}

/** A prism along x: the cross-section is a convex polygon of (y, z) points. */
export function xPrism(
  id: string,
  kind: SolidKind,
  fill: string,
  x0: number,
  x1: number,
  section: [number, number][],
): Solid {
  const faces: V3[][] = [
    section.map(([y, z]) => [x0, y, z] as V3),
    section.map(([y, z]) => [x1, y, z] as V3),
  ];
  section.forEach(([ya, za], i) => {
    const [yb, zb] = section[(i + 1) % section.length];
    faces.push([
      [x0, ya, za],
      [x1, ya, za],
      [x1, yb, zb],
      [x0, yb, zb],
    ]);
  });
  return solid(id, kind, fill, faces);
}

/** A box. */
export const box = (
  id: string,
  kind: SolidKind,
  fill: string,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
): Solid =>
  xPrism(id, kind, fill, x0, x1, [
    [y0, z0],
    [y1, z0],
    [y1, z1],
    [y0, z1],
  ]);

/** A convex plan polygon (x, y) lifted from z0 to z1. */
export function zPrism(
  id: string,
  kind: SolidKind,
  fill: string,
  poly: [number, number][],
  z0: number,
  z1: number,
): Solid {
  const faces: V3[][] = [
    poly.map(([x, y]) => [x, y, z0] as V3),
    poly.map(([x, y]) => [x, y, z1] as V3),
  ];
  poly.forEach(([xa, ya], i) => {
    const [xb, yb] = poly[(i + 1) % poly.length];
    faces.push([
      [xa, ya, z0],
      [xb, yb, z0],
      [xb, yb, z1],
      [xa, ya, z1],
    ]);
  });
  return solid(id, kind, fill, faces);
}

/** A rectangle with rounded corners (radius r), as a plan polygon. */
export function roundedRect(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  r: number,
  seg = 6,
): [number, number][] {
  const out: [number, number][] = [];
  const corner = (cx: number, cy: number, a0: number) => {
    for (let i = 0; i <= seg; i++) {
      const a = ((a0 + (90 * i) / seg) * Math.PI) / 180;
      out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  };
  corner(x1 - r, y0 + r, -90);
  corner(x1 - r, y1 - r, 0);
  corner(x0 + r, y1 - r, 90);
  corner(x0 + r, y0 + r, 180);
  return out;
}

/**
 * How the plan is turned on the screen, as in the photo: 'normal' = x to the right, y (the back) up; 'rot180' = turned
 * half a turn; 'x-up' = x runs up the screen, the front (small y) on the right; 'x-down' = x runs down, the front on the
 * left.
 */
export type Orient = 'normal' | 'rot180' | 'x-up' | 'x-down';
export interface ViewSpec {
  orient: Orient;
  /** camera elevation above the table, degrees (90 = straight down) */
  elev: number;
}
/** The screen's "up" direction on the table, per orientation. */
const UP_H: Record<Orient, [number, number]> = {
  normal: [0, 1],
  rot180: [0, -1],
  'x-up': [1, 0],
  'x-down': [-1, 0],
};

export interface Pt2 {
  x: number;
  y: number;
}
export interface DrawnFace {
  solid: string;
  kind: SolidKind;
  d: string;
  fill: string;
}
export interface Drawing {
  faces: DrawnFace[];
  /** world to drawing units (the drawing is `width` units wide before padding) */
  project(p: V3): Pt2;
  /** drawing units per mm at the point, across the screen */
  unitsPerMm(p: V3): number;
  bounds: { x0: number; y0: number; x1: number; y1: number };
}

const hex = (c: string): [number, number, number] => [
  parseInt(c.slice(1, 3), 16),
  parseInt(c.slice(3, 5), 16),
  parseInt(c.slice(5, 7), 16),
];
const shade = (c: string, k: number): string =>
  '#' +
  hex(c)
    .map((v) =>
      Math.round(Math.min(255, v * k))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');

/** Light from above, in front and a little to the left of the camera's view. */
const LIGHT = unit([-0.35, -0.45, 0.82]);

export function drawSolids(
  solids: Solid[],
  view: ViewSpec,
  width = 320,
  maxH = 260,
): Drawing {
  const verts = solids.flatMap((s) => s.verts);
  const lo: V3 = [Infinity, Infinity, Infinity],
    hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const v of verts)
    for (let i = 0; i < 3; i++) {
      lo[i] = Math.min(lo[i], v[i]);
      hi[i] = Math.max(hi[i], v[i]);
    }
  const centre: V3 = [
    (lo[0] + hi[0]) / 2,
    (lo[1] + hi[1]) / 2,
    (lo[2] + hi[2]) / 2,
  ];
  const diag = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  const e = (view.elev * Math.PI) / 180;
  const [ux, uy] = UP_H[view.orient];
  const f: V3 = [ux * Math.cos(e), uy * Math.cos(e), -Math.sin(e)];
  const r: V3 = [uy, -ux, 0];
  const u = cross(r, f);
  const cam: V3 = [
    centre[0] - f[0] * 6 * diag,
    centre[1] - f[1] * 6 * diag,
    centre[2] - f[2] * 6 * diag,
  ];
  const raw = (p: V3): Pt2 => {
    const v = sub(p, cam);
    const zc = dot(v, f);
    return { x: dot(v, r) / zc, y: -dot(v, u) / zc };
  };
  const rp = verts.map(raw);
  const bx0 = Math.min(...rp.map((p) => p.x)),
    bx1 = Math.max(...rp.map((p) => p.x)),
    by0 = Math.min(...rp.map((p) => p.y)),
    by1 = Math.max(...rp.map((p) => p.y));
  // fit the width, but a tall drawing (a piece seen with x up) is limited in height
  const k = Math.min(width / (bx1 - bx0 || 1), maxH / (by1 - by0 || 1));
  const project = (p: V3): Pt2 => {
    const q = raw(p);
    return { x: (q.x - bx0) * k, y: (q.y - by0) * k };
  };
  const unitsPerMm = (p: V3): number => {
    const a = project(p),
      b = project([p[0] + r[0], p[1] + r[1], p[2]]);
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  // the base and the strip first, then the parts standing on them, the far ones before the near ones
  const depth = (s: Solid) => dot(sub(mean(s.verts), cam), f);
  const order = [...solids].sort((a, b) => {
    const ga = a.kind === 'base' || a.kind === 'strip' ? 0 : 1;
    const gb = b.kind === 'base' || b.kind === 'strip' ? 0 : 1;
    return ga - gb || depth(b) - depth(a);
  });
  const faces: DrawnFace[] = [];
  for (const s of order)
    for (const fc of s.faces) {
      if (dot(fc.n, sub(cam, mean(fc.pts))) <= 0) continue;
      const lit = 0.55 + 0.45 * Math.max(0, dot(fc.n, LIGHT));
      faces.push({
        solid: s.id,
        kind: s.kind,
        fill: shade(s.fill, lit),
        d:
          fc.pts
            .map((p, i) => {
              const q = project(p);
              return `${i ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
            })
            .join('') + 'Z',
      });
    }
  const sp = verts.map(project);
  return {
    faces,
    project,
    unitsPerMm,
    bounds: {
      x0: Math.min(...sp.map((p) => p.x)),
      y0: Math.min(...sp.map((p) => p.y)),
      x1: Math.max(...sp.map((p) => p.x)),
      y1: Math.max(...sp.map((p) => p.y)),
    },
  };
}
