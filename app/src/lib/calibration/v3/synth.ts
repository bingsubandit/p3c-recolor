// Synthetic v3 photos for tests (WS3): flat-colour regions drawn through a known pinhole camera. Used until the
// WS6 renderer lands. Depends only on the WS0 types (PlateV3Plan, PlateGeometry), not on the WS1 generator.
import type { ImageLike, Pt } from '../measure';
import { project } from './camera';
import { clickTargets, pinX0, unitFrontY } from './layout';
import type { CameraModel, PhotoId, PlateV3Plan, V3 } from './types';

/** The CMYKW plan of the legend: 20 units, pitch 12, x0 8.75 + 12 i; wedge groups C, M, Y, W at x 48 + 40 g. */
export function cmykwPlan(skin: 0.42 | 0.84 = 0.42): PlateV3Plan {
  const labels: [string, Record<number, number>][] = [
    ['C', { 1: 1 }],
    ['C95K5', { 1: 0.95, 4: 0.05 }],
    ['C80K20', { 1: 0.8, 4: 0.2 }],
    ['M', { 2: 1 }],
    ['M95K5', { 2: 0.95, 4: 0.05 }],
    ['M80K20', { 2: 0.8, 4: 0.2 }],
    ['Y', { 3: 1 }],
    ['Y95K5', { 3: 0.95, 4: 0.05 }],
    ['Y80K20', { 3: 0.8, 4: 0.2 }],
    ['W', { 5: 1 }],
    ['K10W90', { 4: 0.1, 5: 0.9 }],
    ['K40W60', { 4: 0.4, 5: 0.6 }],
    ['K', { 4: 1 }],
    ['C40K10W50', { 1: 0.4, 4: 0.1, 5: 0.5 }],
    ['M40Y10W50', { 2: 0.4, 3: 0.1, 5: 0.5 }],
    ['C25Y25W50', { 1: 0.25, 3: 0.25, 5: 0.5 }],
    ['M5W95', { 2: 0.05, 5: 0.95 }],
    ['C25M25Y50', { 1: 0.25, 2: 0.25, 3: 0.5 }],
    ['C20M60Y20', { 1: 0.2, 2: 0.6, 3: 0.2 }],
    ['C25M75', { 1: 0.25, 2: 0.75 }],
  ];
  let mixed = 5;
  const units = labels.map(([label, rec], index) => {
    const slots = Object.keys(rec).map(Number);
    return {
      index,
      label,
      recipe: { slots, ratios: slots.map((s) => rec[s]) },
      slot: slots.length === 1 ? slots[0] : ++mixed,
      x0: 8.75 + index * 12,
    };
  });
  return {
    version: 3,
    units,
    wedge: [1, 2, 3, 5].map((slot, g) => ({
      slot,
      x0: 48 + g * 40,
      row: 0,
      tiles: [0, 0.2, 0.4, 0.8, 1.6],
    })),
    refK: 4,
    refW: 5,
    refTranslucent: false,
    skin,
    geometry: {
      uw: 10.5,
      ud: 8,
      pitch: 12,
      pinw: 1.5,
      zK0: 1,
      zK1: 3.5,
      zW1: 8,
      zRF: 12,
      zTop: 16,
      tile: 8,
      sd: 16,
      sbase: 1.2,
      steps: 5,
      lineWidth: 0.42,
      wallLoops: 3,
      rowBase: { x0: 5, x1: 251, y0: 8, y1: 30 },
      stripBase: { x0: 48, x1: 208, y0: 44, y1: 60 },
      origin: { x: 0, y: 0 },
    },
    assignments: [],
    available: [1, 2, 3, 4, 5],
  };
}

type M3 = [V3, V3, V3];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (a: V3): V3 => {
  const n = Math.hypot(...a);
  return [a[0] / n, a[1] / n, a[2] / n];
};
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Pinhole camera at pos looking at target; focal length f px, principal point at the image centre. */
export function lookAt(
  pos: V3,
  target: V3,
  f: number,
  w: number,
  h: number,
  upHint: V3 = [0, 0, 1],
): CameraModel {
  const fwd = norm(sub(target, pos));
  const right = norm(cross(fwd, upHint));
  const up = cross(right, fwd);
  const R: M3 = [right, [-up[0], -up[1], -up[2]], fwd];
  const t = R.map((r) => -dot(r, pos));
  const [cx, cy] = [w / 2, h / 2];
  const P = [
    f * R[0][0] + cx * R[2][0],
    f * R[0][1] + cx * R[2][1],
    f * R[0][2] + cx * R[2][2],
    f * t[0] + cx * t[2],
    f * R[1][0] + cy * R[2][0],
    f * R[1][1] + cy * R[2][1],
    f * R[1][2] + cy * R[2][2],
    f * t[1] + cy * t[2],
    R[2][0],
    R[2][1],
    R[2][2],
    t[2],
  ];
  return { kind: 'dlt', P, rmsPx: 0 };
}

/** A realistic F camera (about 15 degrees above, row filling the width) and a T camera straight above. */
export function sceneCamera(
  plan: PlateV3Plan,
  photo: 'F' | 'T',
  o: { yawDeg?: number; width?: number; height?: number; f?: number } = {},
): { cam: CameraModel; width: number; height: number } {
  const width = o.width ?? 2400,
    height = o.height ?? 1800;
  const f = o.f ?? 4000;
  const last = plan.units[plan.units.length - 1];
  const xc = (plan.units[0].x0 + last.x0 + plan.geometry.uw) / 2;
  const rowLen = last.x0 + plan.geometry.uw - plan.units[0].x0 + 8;
  const dist = (rowLen * f) / (width * 0.95);
  if (photo === 'F') {
    const el = (15 * Math.PI) / 180,
      yaw = ((o.yawDeg ?? 0) * Math.PI) / 180;
    const target: V3 = [xc, unitFrontY(plan) + 4, 8];
    const pos: V3 = [
      target[0] + dist * Math.cos(el) * Math.sin(yaw),
      target[1] - dist * Math.cos(el) * Math.cos(yaw),
      target[2] + dist * Math.sin(el),
    ];
    return { cam: lookAt(pos, target, f, width, height), width, height };
  }
  const target: V3 = [xc, 30, 1];
  return {
    cam: lookAt([xc, 30, 1 + dist], target, f, width, height, [0, 1, 0]),
    width,
    height,
  };
}

export interface Region {
  /** box id the region belongs to (pin faces: F:pin:<k>) */
  id: string;
  quad: V3[];
  /** pin face slices: mid height of the slice, mm */
  z?: number;
}

const rect = (
  x0: number,
  x1: number,
  y: number,
  z0: number,
  z1: number,
): V3[] => [
  [x0, y, z0],
  [x1, y, z0],
  [x1, y, z1],
  [x0, y, z1],
];
const flatRect = (
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z: number,
): V3[] => [
  [x0, y0, z],
  [x1, y0, z],
  [x1, y1, z],
  [x0, y1, z],
];

/** The full intended areas of the features, in painter's order (pin faces are cut into `pinSlices` slices). */
export function regions(
  plan: PlateV3Plan,
  photo: Exclude<PhotoId, 'B'>,
  pinSlices = 1,
): Region[] {
  const g = plan.geometry;
  const y = unitFrontY(plan);
  const out: Region[] = [];
  const half = g.uw / 2;
  if (photo === 'F') {
    for (let k = 0; k <= plan.units.length; k++) {
      const x0 = pinX0(plan, k);
      for (let s = 0; s < pinSlices; s++) {
        const z0 = 1 + (15 * s) / pinSlices,
          z1 = 1 + (15 * (s + 1)) / pinSlices;
        out.push({
          id: `F:pin:${k}`,
          quad: rect(x0, x0 + g.pinw, y + 2, z0, z1),
          z: (z0 + z1) / 2,
        });
      }
    }
    plan.units.forEach((u, i) => {
      const X = u.x0;
      out.push({ id: `F:refK:${i}`, quad: rect(X, X + half, y, g.zK0, g.zK1) });
      out.push({ id: `F:refW:${i}`, quad: rect(X, X + half, y, g.zK1, g.zW1) });
      out.push({
        id: `F:skinK:${i}`,
        quad: rect(X + half, X + g.uw, y, g.zK0, g.zK1),
      });
      out.push({
        id: `F:skinW:${i}`,
        quad: rect(X + half, X + g.uw, y, g.zK1, g.zW1),
      });
      out.push({ id: `F:wall:${i}`, quad: rect(X, X + g.uw, y, g.zW1, g.zRF) });
      out.push({
        id: `F:roofF:${i}`,
        quad: [
          [X, y, g.zRF],
          [X + g.uw, y, g.zRF],
          [X + g.uw, y + 4, g.zTop],
          [X, y + 4, g.zTop],
        ],
      });
    });
    return out;
  }
  plan.units.forEach((u, i) => {
    const X = u.x0;
    out.push({
      id: `T:baseK:${i}`,
      quad: flatRect(X, X + g.uw, g.rowBase.y0, y, 1),
    });
    out.push({
      id: `T:roofT:${i}`,
      quad: [
        [X, y, g.zRF],
        [X + g.uw, y, g.zRF],
        [X + g.uw, y + 4, g.zTop],
        [X, y + 4, g.zTop],
      ],
    });
    out.push({
      id: `T:top:${i}`,
      quad: flatRect(X, X + g.uw, y + 4, y + g.ud, g.zTop),
    });
  });
  for (let k = 0; k <= plan.units.length; k++)
    out.push({
      id: `T:refW:${k}`,
      quad: flatRect(
        pinX0(plan, k),
        pinX0(plan, k) + g.pinw,
        y + 2,
        y + g.ud,
        g.zTop,
      ),
    });
  plan.wedge.forEach((grp, gi) => {
    const y0 = g.stripBase.y0 + grp.row * 20;
    grp.tiles.forEach((t, ti) => {
      const x0 = grp.x0 + ti * g.tile;
      out.push({
        id: `T:wedgeK:${gi}:${ti}`,
        quad: flatRect(x0, x0 + g.tile, y0, y0 + g.sd / 2, g.sbase + t),
      });
      out.push({
        id: `T:wedgeW:${gi}:${ti}`,
        quad: flatRect(x0, x0 + g.tile, y0 + g.sd / 2, y0 + g.sd, g.sbase + t),
      });
    });
  });
  return out;
}

/** The area a box id is meant to lie in. */
export function featureRegion(
  plan: PlateV3Plan,
  photo: 'F' | 'T',
  id: string,
): V3[] {
  const rs = regions(plan, photo);
  const [, kind, a] = id.split(':');
  if (kind === 'pinMid' || kind === 'pinLow') {
    const r = rs.find((q) => q.id === `F:pin:${a}`)!;
    return r.quad;
  }
  return rs.find((q) => q.id === id)!.quad;
}

export type Rgb = [number, number, number];

export interface SceneOpts {
  width: number;
  height: number;
  bg?: Rgb;
  /** colour of each region (encoded 0-255); undefined: not drawn */
  colourOf: (r: Region) => Rgb | undefined;
  pinSlices?: number;
  /** extra polygons to paint on top: world quad and colour */
  overlays?: { quad: V3[]; colour: Rgb }[];
}

/** Draw the regions of a photo through the camera. */
export function renderScene(
  plan: PlateV3Plan,
  photo: 'F' | 'T',
  cam: CameraModel,
  o: SceneOpts,
): ImageLike {
  const data = new Float32Array(o.width * o.height * 4);
  const bg = o.bg ?? [215, 215, 215];
  for (let i = 0; i < o.width * o.height; i++) data.set([...bg, 255], i * 4);
  const img: ImageLike = { width: o.width, height: o.height, data };
  const g = plan.geometry;
  const paint = (quad: V3[], c: Rgb) => {
    const poly: Pt[] = quad.map((p) => project(cam, p));
    const xs = poly.map((p) => p.x),
      ys = poly.map((p) => p.y);
    const x0 = Math.max(0, Math.floor(Math.min(...xs)));
    const x1 = Math.min(o.width - 1, Math.ceil(Math.max(...xs)));
    const y0 = Math.max(0, Math.floor(Math.min(...ys)));
    const y1 = Math.min(o.height - 1, Math.ceil(Math.max(...ys)));
    for (let yy = y0; yy <= y1; yy++)
      for (let xx = x0; xx <= x1; xx++) {
        if (!inside(poly, xx + 0.5, yy + 0.5)) continue;
        const k = (yy * o.width + xx) * 4;
        data[k] = c[0];
        data[k + 1] = c[1];
        data[k + 2] = c[2];
      }
  };
  // plate bases
  if (photo === 'T') {
    paint(
      flatRect(g.rowBase.x0, g.rowBase.x1, g.rowBase.y0, g.rowBase.y1, 1),
      [8, 8, 8],
    );
    const sb = g.stripBase;
    paint(flatRect(sb.x0, sb.x1, sb.y0, sb.y0 + g.sd / 2, g.sbase), [8, 8, 8]);
    paint(
      flatRect(sb.x0, sb.x1, sb.y0 + g.sd / 2, sb.y1, g.sbase),
      [200, 200, 200],
    );
  }
  for (const r of regions(plan, photo, o.pinSlices ?? 1)) {
    const c = o.colourOf(r);
    if (c) paint(r.quad, c);
  }
  for (const ov of o.overlays ?? []) paint(ov.quad, ov.colour);
  return img;
}

function inside(poly: Pt[], px: number, py: number): boolean {
  const area = poly.reduce((s, p, i) => {
    const n = poly[(i + 1) % poly.length];
    return s + (p.x * n.y - n.x * p.y);
  }, 0);
  const sgn = area >= 0 ? 1 : -1;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length];
    if (sgn * ((b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x)) < 0)
      return false;
  }
  return true;
}

/** Exact clicks for a camera: the click targets projected. */
export function exactClicks(
  plan: PlateV3Plan,
  photo: 'F' | 'T',
  cam: CameraModel,
) {
  return clickTargets(plan, photo).map((world) => ({
    world,
    px: project(cam, world),
  }));
}
