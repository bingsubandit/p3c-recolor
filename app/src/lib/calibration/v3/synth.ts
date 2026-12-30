// Synthetic v3 photos for tests (WS3): flat-colour regions drawn through a known pinhole camera. Used until the
// WS6 renderer lands. Depends only on the WS0 types (PlateV3Plan, PlateGeometry), not on the WS1 generator.
import type { ImageLike, Pt } from '../measure';
import { project } from './camera';
import { BASE_CELLS, BASE_Y, clickTargets } from './layout';
import { planCalibrationV3 } from './plate';
import { coreHalves, piecePins, pinPlace } from './pins';
import type { CameraModel, PhotoId, PinLayout, PlateV3Plan, V3 } from './types';

/**
 * The CMYKW plan of the legend: pieces A and B of 9 recipe units each (the pins are the references), the wedge strip as
 * piece C. Built by the plate generator itself (planCalibrationV3 with the CMYKW roles), so the test scenes follow
 * every change of the plate geometry; plate.test.ts checks it against the generator's parity fixture.
 */
export function cmykwPlan(
  skin: 0.42 | 0.84 = 0.42,
  o: { pinLayout?: PinLayout; pinw?: number; unitsPerPiece?: number } = {},
): PlateV3Plan {
  return planCalibrationV3([1, 2, 3, 4, 5], {
    skin,
    roles: { dark: [4], white: 5 },
    ...o,
  });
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

/**
 * Centre and length (mm along x) of the area a photo of a piece frames, and the point it looks at: the front
 * of the first unit's wall for F, the piece's base for T.
 */
export function pieceFrame(
  plan: PlateV3Plan,
  photo: 'F' | 'T',
  piece: number,
): { xc: number; len: number; target: V3 } {
  const pc = plan.pieces[piece];
  if (pc.kind === 'wedge')
    return {
      xc: (pc.base.x0 + pc.base.x1) / 2,
      len: pc.base.x1 - pc.base.x0 + 8,
      target: [(pc.base.x0 + pc.base.x1) / 2, (pc.base.y0 + pc.base.y1) / 2, 1],
    };
  const first = plan.units[pc.units[0]],
    last = plan.units[pc.units[pc.units.length - 1]];
  // the pins at both ends are part of the framed row
  const x0 = Math.min(first.x0, pinPlace(plan, pc.pinFirst).x0);
  const lp = pinPlace(plan, pc.pinFirst + pc.pinCount - 1);
  const x1 = Math.max(last.x0 + plan.geometry.uw, lp.x0 + lp.w);
  const xc = (x0 + x1) / 2;
  return {
    xc,
    len: x1 - x0 + 8,
    target:
      photo === 'F'
        ? [xc, first.y0 + 4, plan.geometry.zW1]
        : [xc, (pc.base.y0 + pc.base.y1) / 2, 1],
  };
}

/** A realistic F camera (about 15 degrees above, row filling the width) and a T camera straight above. */
export function sceneCamera(
  plan: PlateV3Plan,
  photo: 'F' | 'T',
  o: {
    yawDeg?: number;
    width?: number;
    height?: number;
    f?: number;
    piece?: number;
    /** Shift of the camera position, mm (the phone moved between frames); it keeps looking at the same point. */
    shift?: V3;
  } = {},
): { cam: CameraModel; width: number; height: number } {
  const width = o.width ?? 2400,
    height = o.height ?? 1800;
  const f = o.f ?? 4000;
  const { xc, len, target } = pieceFrame(plan, photo, o.piece ?? 0);
  const dist = (len * f) / (width * 0.95);
  if (photo === 'F') {
    const el = (15 * Math.PI) / 180,
      yaw = ((o.yawDeg ?? 0) * Math.PI) / 180;
    const pos: V3 = [
      target[0] + dist * Math.cos(el) * Math.sin(yaw),
      target[1] - dist * Math.cos(el) * Math.cos(yaw),
      target[2] + dist * Math.sin(el),
    ];
    const sh = o.shift ?? [0, 0, 0];
    return {
      cam: lookAt(
        [pos[0] + sh[0], pos[1] + sh[1], pos[2] + sh[2]],
        target,
        f,
        width,
        height,
      ),
      width,
      height,
    };
  }
  const sh = o.shift ?? [0, 0, 0];
  return {
    cam: lookAt(
      [xc + sh[0], target[1] + sh[1], 1 + dist + sh[2]],
      target,
      f,
      width,
      height,
      [0, 1, 0],
    ),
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

/**
 * The full intended areas of the features, in painter's order, of one piece (all pieces without `piece`). Pin
 * faces are cut into `pinSlices` slices in z. Ids: F:pin:k (pin wall), F:pinRoofF:k, F:skinK|skinW|wall|roofF:i,
 * T:roofT:i, T:top:i, T:pinRoofT:k, T:pinTop:k, T:wedgeK|wedgeW:g:t (pin and group numbers are global).
 */
export function regions(
  plan: PlateV3Plan,
  photo: Exclude<PhotoId, 'B'>,
  pinSlices = 1,
  piece?: number,
): Region[] {
  const g = plan.geometry;
  const out: Region[] = [];
  const ps = piece === undefined ? plan.pieces.map((_, p) => p) : [piece];
  // a 45 degree roof over x0..x1 and the flat top, like the units' (pins have the same profile)
  const roof = (x0: number, x1: number, y: number): V3[] => [
    [x0, y, g.zRF],
    [x1, y, g.zRF],
    [x1, y + 4, g.zTop],
    [x0, y + 4, g.zTop],
  ];
  for (const p of ps) {
    const pc = plan.pieces[p];
    if (pc.kind === 'wedge') {
      if (photo !== 'T') continue;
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
            quad: flatRect(
              x0,
              x0 + g.tile,
              y0 + g.sd / 2,
              y0 + g.sd,
              g.sbase + t,
            ),
          });
        });
      });
      continue;
    }
    const y = plan.units[pc.units[0]].y0;
    if (photo === 'T') {
      // the black base in front of the units (layout.BASE_CELLS windows)
      const pa = pinPlace(plan, piecePins(plan, p)[0]),
        pb = pinPlace(plan, piecePins(plan, p)[pc.pinCount - 1]);
      const xa = pa.x0 + pa.w / 2,
        w = (pb.x0 + pb.w / 2 - xa) / BASE_CELLS;
      for (let c = 0; c < BASE_CELLS; c++)
        out.push({
          id: `T:base:${p * BASE_CELLS + c}`,
          quad: flatRect(
            xa + c * w,
            xa + (c + 1) * w,
            y - BASE_Y[1] - 0.5,
            y - BASE_Y[0] + 0.5,
            1,
          ),
        });
    }
    for (const k of piecePins(plan, p)) {
      const pp = pinPlace(plan, k),
        x0 = pp.x0,
        x1 = x0 + pp.w;
      if (photo === 'F') {
        for (let s = 0; s < pinSlices; s++) {
          const z0 = g.zK0 + ((g.zRF - g.zK0) * s) / pinSlices,
            z1 = g.zK0 + ((g.zRF - g.zK0) * (s + 1)) / pinSlices;
          out.push({
            id: `F:pin:${k}`,
            quad: rect(x0, x1, y, z0, z1),
            z: (z0 + z1) / 2,
          });
        }
        out.push({ id: `F:pinRoofF:${k}`, quad: roof(x0, x1, y) });
      } else {
        out.push({ id: `T:pinRoofT:${k}`, quad: roof(x0, x1, y) });
        out.push({
          id: `T:pinTop:${k}`,
          quad: flatRect(x0, x1, y + 4, y + g.ud, g.zTop),
        });
      }
    }
    for (const i of pc.units) {
      const X = plan.units[i].x0;
      if (photo === 'F') {
        const h = coreHalves(plan, i);
        out.push({
          id: `F:skinK:${i}`,
          quad: rect(h.K[0], h.K[1], y, g.zK0, g.zK1),
        });
        out.push({
          id: `F:skinW:${i}`,
          quad: rect(h.W[0], h.W[1], y, g.zK0, g.zK1),
        });
        out.push({
          id: `F:wall:${i}`,
          quad: rect(X, X + g.uw, y, g.zW1, g.zRF),
        });
        out.push({ id: `F:roofF:${i}`, quad: roof(X, X + g.uw, y) });
      } else {
        out.push({ id: `T:roofT:${i}`, quad: roof(X, X + g.uw, y) });
        out.push({
          id: `T:top:${i}`,
          quad: flatRect(X, X + g.uw, y + 4, y + g.ud, g.zTop),
        });
      }
    }
  }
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
  /** Piece the photo shows (default 0). */
  piece?: number;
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
  // plate bases of the piece
  if (photo === 'T') {
    const pc = plan.pieces[o.piece ?? 0];
    if (pc.kind === 'row')
      paint(
        flatRect(pc.base.x0, pc.base.x1, pc.base.y0, pc.base.y1, 1),
        [8, 8, 8],
      );
    else {
      const sb = g.stripBase;
      paint(
        flatRect(sb.x0, sb.x1, sb.y0, sb.y0 + g.sd / 2, g.sbase),
        [8, 8, 8],
      );
      paint(
        flatRect(sb.x0, sb.x1, sb.y0 + g.sd / 2, sb.y1, g.sbase),
        [200, 200, 200],
      );
    }
  }
  for (const r of regions(plan, photo, o.pinSlices ?? 1, o.piece ?? 0)) {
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
  piece = 0,
) {
  return clickTargets(plan, photo, piece).map((world) => ({
    world,
    px: project(cam, world),
  }));
}
