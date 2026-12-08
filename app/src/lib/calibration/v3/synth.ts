// Synthetic v3 photos for tests (WS3): flat-colour regions drawn through a known pinhole camera. Used until the
// WS6 renderer lands. Depends only on the WS0 types (PlateV3Plan, PlateGeometry), not on the WS1 generator.
import type { ImageLike, Pt } from '../measure';
import { project } from './camera';
import { BASE_CELLS, BASE_Y, clickTargets } from './layout';
import { planCalibrationV3 } from './plate';
import { coreHalves, piecePins, pinPlace } from './pins';
import { linearToSrgb } from '../../color';
import { adjacentPins } from './pins';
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

// ---- realistic scenes for the robust pipeline (random light field, sheen, PSF, bleed, jitter, noise) ------------
// Every effect has a range per family: the design family is what the pipeline's constants were tuned on, the
// held-out family has wider ranges and is scored once. Truth is the colour fraction q of every unit window
// (0 = the K pin, 1 = the W pin, as the model sees them), so a scene can be scored in dE00.

export interface LightFamily {
  name: string;
  /** light elevation, azimuth from the front (degrees), ambient fraction */
  elevation: [number, number];
  azimuth: [number, number];
  ambient: [number, number];
  /** quadratic field: log change across the half length (linear and quadratic terms) */
  lin: number;
  quad: number;
  /** F: log change per mm of height */
  zGrad: number;
  /** hot spot: amplitude, width (mm) */
  hotAmp: number;
  hotWidth: [number, number];
  /** extra stripe glare: amplitude (fraction of the local light), probability of a strong event per region */
  glareAmp: number;
  glareEvent: number;
  /** PSF sigma (px), veiling glare fraction, residual vignetting (r^2 coefficient) */
  psf: [number, number];
  veil: number;
  vignette: number;
  /** bleed coefficient of white pins */
  bleed: [number, number];
  /** click jitter (uniform, px) and noise level (linear sigma at L = 0.3) */
  jitter: number;
  noise: number;
}

export const FAMILY_DESIGN: LightFamily = {
  name: 'design',
  elevation: [35, 75],
  azimuth: [-70, 70],
  ambient: [0.2, 0.4],
  lin: 0.15,
  quad: 0.1,
  zGrad: 0.02,
  hotAmp: 0.1,
  hotWidth: [15, 40],
  glareAmp: 0.025,
  glareEvent: 0.1,
  psf: [0.8, 1.8],
  veil: 0.015,
  vignette: 0.04,
  bleed: [0.02, 0.08],
  jitter: 2,
  noise: 0.004,
};

export const FAMILY_HELDOUT: LightFamily = {
  name: 'heldout',
  elevation: [25, 80],
  azimuth: [-95, 95],
  ambient: [0.1, 0.55],
  lin: 0.25,
  quad: 0.18,
  zGrad: 0.04,
  hotAmp: 0.2,
  hotWidth: [8, 40],
  glareAmp: 0.05,
  glareEvent: 0.2,
  psf: [0.8, 2.8],
  veil: 0.03,
  vignette: 0.09,
  bleed: [0.0, 0.14],
  jitter: 2.5,
  noise: 0.007,
};

/**
 * The validation family, defined before its first run (Dec 7): ranges that differ from both the design and the first
 * held-out family (a lower and wider light, hot spots from 5 to 60 mm, a narrower PSF with a heavier veil, stronger
 * bleed, a different glare mix). Scored once on seeds 601 to 700; no constant of the pipeline may be tuned on it.
 */
export const FAMILY_VALIDATION: LightFamily = {
  name: 'validation',
  elevation: [20, 85],
  azimuth: [-85, 85],
  ambient: [0.05, 0.45],
  lin: 0.2,
  quad: 0.14,
  zGrad: 0.03,
  hotAmp: 0.15,
  hotWidth: [5, 60],
  glareAmp: 0.035,
  glareEvent: 0.15,
  psf: [1.5, 2.2],
  veil: 0.045,
  vignette: 0.06,
  bleed: [0.05, 0.2],
  jitter: 1.5,
  noise: 0.005,
};

/** Small deterministic generator for scenes (mulberry32 on a number). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SceneSpec {
  family: LightFamily;
  seed: number;
  light: V3;
  ambient: number;
  /** exposure: white-pin top reading */
  exposure: number;
  /** log field per view */
  lin: number;
  quad: number;
  zGrad: number;
  hot: { x: number; v: number; amp: number; width: number };
  glare: { amp: number; event: number; period: number; phase: number };
  psf: number;
  veil: number;
  vignette: { k: number; cx: number; cy: number };
  bleed: number;
  /** Diagnosis only: the generator's baseline reflectance (default BASELINE). */
  baseline?: number;
  /** true colour fraction of every unit window (ids of layoutBoxes), per channel */
  q: Map<string, RGB3>;
  /** per-surface glare factor, by region id */
  gloss: Map<string, number>;
  /**
   * Absolute reflectance per region id (units, pins, wedge tiles, bases) from a truth optics model: when set, a region
   * is painted with it instead of R_K + q (R_W - R_K), so the scene has known optics (the joint-fit validation).
   */
  albedo?: Map<string, RGB3>;
}
type RGB3 = [number, number, number];

const R_W: RGB3 = [0.86, 0.85, 0.82];
const R_K = 0.03;
const BASELINE = 0.04;

/** Draw a scene: light, field, glare, optics, and the true colour of every unit window. */
export function sampleScene(
  plan: PlateV3Plan,
  seed: number,
  family: LightFamily,
): SceneSpec {
  const r = rng(seed * 7919 + 13);
  const U = (a: number, b: number) => a + (b - a) * r();
  const S = (a: number) => U(-a, a);
  const el = (U(...family.elevation) * Math.PI) / 180;
  const az = (U(...family.azimuth) * Math.PI) / 180;
  const light: V3 = [
    Math.cos(el) * Math.sin(az),
    -Math.cos(el) * Math.cos(az),
    Math.sin(el),
  ];
  const q = new Map<string, RGB3>();
  for (const u of plan.units) {
    for (const [feat, photo] of [
      ['wall', 'F'],
      ['skinK', 'F'],
      ['skinW', 'F'],
      ['roofF', 'F'],
      ['top', 'T'],
      ['roofT', 'T'],
    ] as const) {
      const lum = Math.exp(U(Math.log(0.04), Math.log(0.85)));
      q.set(
        `${photo}:${feat}:${u.index}`,
        [0, 1, 2].map((c) =>
          Math.max(0.01, Math.min(0.97, lum * Math.exp(c === 1 ? 0 : S(0.4)))),
        ) as RGB3,
      );
    }
  }
  const gloss = new Map<string, number>();
  const regs = [...regions(plan, 'F', 1), ...regions(plan, 'T', 1)];
  for (const rg of regs)
    gloss.set(
      rg.id,
      r() < family.glareEvent ? U(0.5, 1) : U(0, 0.25) * (r() < 0.5 ? 0 : 1),
    );
  return {
    family,
    seed,
    light,
    ambient: U(...family.ambient),
    exposure: U(0.2, 0.4),
    lin: S(family.lin),
    quad: S(family.quad),
    zGrad: S(family.zGrad),
    hot: {
      x: U(-1, 1),
      v: r(),
      amp: U(0, family.hotAmp),
      width: U(...family.hotWidth),
    },
    glare: {
      amp: U(0, family.glareAmp),
      event: family.glareEvent,
      period: 0.42,
      phase: U(0, 6.28),
    },
    psf: U(...family.psf),
    veil: U(0, family.veil),
    vignette: { k: U(0, family.vignette), cx: S(0.1), cy: S(0.1) },
    bleed: U(...family.bleed),
    q,
    gloss,
  };
}

/** Homography from the pixel plane to the parameters (s, t) of a planar quad (corners p0..p3 as projected). */
function quadHomography(p: Pt[]): number[] | undefined {
  // solve for H mapping pixel -> (s,t): (s,t) at the corners (0,0),(1,0),(1,1),(0,1)
  const dst = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = p[i];
    const [s, t] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -s * x, -s * y]);
    b.push(s);
    A.push([0, 0, 0, x, y, 1, -t * x, -t * y]);
    b.push(t);
  }
  const n = 8;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let pv = c;
    for (let r = c + 1; r < n; r++)
      if (Math.abs(M[r][c]) > Math.abs(M[pv][c])) pv = r;
    [M[c], M[pv]] = [M[pv], M[c]];
    if (Math.abs(M[c][c]) < 1e-12) return undefined;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

/** The orientation of a region id: its normal for the light. */
function normalOf(id: string): V3 {
  const kind = id.split(':')[1];
  if (kind === 'top' || kind === 'pinTop') return [0, 0, 1];
  if (
    kind === 'roofT' ||
    kind === 'roofF' ||
    kind === 'pinRoofT' ||
    kind === 'pinRoofF'
  )
    return [0, -Math.SQRT1_2, Math.SQRT1_2];
  return [0, -1, 0];
}

export interface RealisticFrame {
  image: ImageLike;
  /** the true camera and the clicks (jittered) with the held-out check corners */
  cam: CameraModel;
  clicks: { world: V3; px: Pt }[];
  checks: { world: V3; px: Pt }[];
}

const gauss = (r: () => number): number =>
  Math.sqrt(-2 * Math.log(Math.max(1e-12, r()))) * Math.cos(2 * Math.PI * r());

/** Separable Gaussian blur of the first three channels of an RGBA float image (in place). */
function blur(data: Float32Array, w: number, h: number, sigma: number): void {
  if (sigma < 0.3) return;
  const rad = Math.ceil(sigma * 3);
  const k: number[] = [];
  let sum = 0;
  for (let i = -rad; i <= rad; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    k.push(v);
    sum += v;
  }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(data.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 3; c++) {
        let a = 0;
        for (let i = -rad; i <= rad; i++)
          a +=
            k[i + rad] *
            data[(y * w + Math.min(w - 1, Math.max(0, x + i))) * 4 + c];
        tmp[(y * w + x) * 4 + c] = a;
      }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 3; c++) {
        let a = 0;
        for (let i = -rad; i <= rad; i++)
          a +=
            k[i + rad] *
            tmp[(Math.min(h - 1, Math.max(0, y + i)) * w + x) * 4 + c];
        data[(y * w + x) * 4 + c] = a;
      }
}

/** Heavily blurred copy by block averaging (for the veiling glare), bilinear upsampling. */
function veilOf(data: Float32Array, w: number, h: number): Float32Array {
  const B = 24;
  const bw = Math.ceil(w / B),
    bh = Math.ceil(h / B);
  const acc = new Float32Array(bw * bh * 3);
  const cnt = new Float32Array(bw * bh);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const b = ((y / B) | 0) * bw + ((x / B) | 0);
      cnt[b]++;
      for (let c = 0; c < 3; c++) acc[b * 3 + c] += data[(y * w + x) * 4 + c];
    }
  for (let b = 0; b < bw * bh; b++)
    for (let c = 0; c < 3; c++) acc[b * 3 + c] /= cnt[b];
  // blur the block grid a few times (box 3x3)
  let cur = acc;
  for (let pass = 0; pass < 6; pass++) {
    const nxt = new Float32Array(cur.length);
    for (let y = 0; y < bh; y++)
      for (let x = 0; x < bw; x++)
        for (let c = 0; c < 3; c++) {
          let a = 0,
            n = 0;
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const xx = x + dx,
                yy = y + dy;
              if (xx < 0 || yy < 0 || xx >= bw || yy >= bh) continue;
              a += cur[(yy * bw + xx) * 3 + c];
              n++;
            }
          nxt[(y * bw + x) * 3 + c] = a / n;
        }
    cur = nxt;
  }
  const out = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const bx = Math.min(bw - 1, (x / B) | 0),
        by = Math.min(bh - 1, (y / B) | 0);
      for (let c = 0; c < 3; c++)
        out[(y * w + x) * 3 + c] = cur[(by * bw + bx) * 3 + c];
    }
  return out;
}

/**
 * Render one frame of a scene: the light field, per-surface stripe glare, white-pin bleed, the lens PSF, veiling
 * glare, residual vignetting and noise, with jittered clicks. `frame` moves the phone a few cm and changes the
 * noise and the click jitter; the scene (light, truth, stripes) is the same.
 */
export function renderRealistic(
  plan: PlateV3Plan,
  spec: SceneSpec,
  photo: 'F' | 'T',
  piece: number,
  frame: number,
  size = { width: 1600, height: 1200 },
): RealisticFrame {
  const r = rng(
    spec.seed * 104729 + piece * 131 + frame * 17 + (photo === 'F' ? 5 : 9),
  );
  const sh: V3 = [(r() - 0.5) * 60, (r() - 0.5) * 20, (r() - 0.5) * 20];
  const { cam } = sceneCamera(plan, photo, {
    piece,
    width: size.width,
    height: size.height,
    shift: frame === 0 ? [0, 0, 0] : sh,
  });
  const { width: W, height: H } = size;
  const g = plan.geometry;
  const pc = plan.pieces[piece];
  // the wedge strip has no units and no pins: its extent is that of its tiles
  const wedgeX =
    pc.kind === 'wedge'
      ? regions(plan, photo, 1, piece).flatMap((r) => r.quad.map((q) => q[0]))
      : [];
  const first =
    pc.kind === 'wedge' ? { y0: g.stripBase.y0 } : plan.units[pc.units[0]];
  const pins = pc.kind === 'wedge' ? [] : piecePins(plan, piece);
  const p0 = pins.length ? pinPlace(plan, pins[0]) : undefined,
    p1 = pins.length ? pinPlace(plan, pins[pins.length - 1]) : undefined;
  const xa = p0 ? p0.x0 + p0.w / 2 : Math.min(...wedgeX),
    xb = p1 ? p1.x0 + p1.w / 2 : Math.max(...wedgeX);
  const xm = (xa + xb) / 2,
    hl = (xb - xa) / 2;
  const L = spec.light;
  const amb = spec.ambient;
  const orientLight = (n: V3) =>
    amb + Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]);
  const BL = spec.baseline ?? BASELINE;
  const expo = spec.exposure / (R_W[1] + BL) / orientLight([0, 0, 1]);
  // neighbour mean q of a pin, by the feature of the pin face
  const nbrQ = (k: number, unitFeat: string, ph: string): number => {
    const ids = pc.units.filter((i) => {
      const a = adjacentPins(plan, i);
      return a.left === k || a.right === k;
    });
    const vals = ids.map((i) => {
      const t = spec.q.get(`${ph}:${unitFeat}:${i}`)!;
      return (t[0] + t[1] + t[2]) / 3;
    });
    return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : 1;
  };
  const regs = regions(plan, photo, 1, piece);
  const data = new Float32Array(W * H * 4);
  // background: dim paper-like grey at the local light
  for (let i = 0; i < W * H; i++) {
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = 0.12 * spec.exposure;
    data[i * 4 + 3] = 1;
  }
  const field = (x: number, v: number, z: number): number => {
    const u = (x - xm) / hl;
    let f = Math.exp(spec.lin * u + spec.quad * (u * u - 0.33));
    if (photo === 'F') f *= Math.exp(spec.zGrad * (z - 5));
    const hx = (x - xm) / hl - spec.hot.x,
      hv = ((v - (photo === 'F' ? 5 : first.y0 + 5)) / spec.hot.width) * 1;
    f *=
      1 +
      spec.hot.amp *
        Math.exp(-((hx * hl) ** 2 / (2 * spec.hot.width ** 2) + (hv * hv) / 2));
    return f;
  };
  const stripe = (c: number): number => {
    const ph = (2 * Math.PI * c) / spec.glare.period + spec.glare.phase;
    return Math.pow(0.5 + 0.5 * Math.cos(ph), 4);
  };
  const paint = (quad: V3[], shade: (w: V3, s: number, t: number) => RGB3) => {
    const poly = quad.map((p) => project(cam, p));
    const H3 = quadHomography(poly);
    if (!H3) return;
    const xs = poly.map((p) => p.x),
      ys = poly.map((p) => p.y);
    const x0 = Math.max(0, Math.floor(Math.min(...xs)));
    const x1 = Math.min(W - 1, Math.ceil(Math.max(...xs)));
    const y0 = Math.max(0, Math.floor(Math.min(...ys)));
    const y1 = Math.min(H - 1, Math.ceil(Math.max(...ys)));
    for (let yy = y0; yy <= y1; yy++)
      for (let xx = x0; xx <= x1; xx++) {
        if (!inside(poly, xx + 0.5, yy + 0.5)) continue;
        const px = xx + 0.5,
          py = yy + 0.5;
        const den = H3[6] * px + H3[7] * py + 1;
        const s = (H3[0] * px + H3[1] * py + H3[2]) / den;
        const t = (H3[3] * px + H3[4] * py + H3[5]) / den;
        const w: V3 = [
          quad[0][0] +
            s * (quad[1][0] - quad[0][0]) +
            t * (quad[3][0] - quad[0][0]),
          quad[0][1] +
            s * (quad[1][1] - quad[0][1]) +
            t * (quad[3][1] - quad[0][1]),
          quad[0][2] +
            s * (quad[1][2] - quad[0][2]) +
            t * (quad[3][2] - quad[0][2]),
        ];
        const c = shade(w, s, t);
        const k = (yy * W + xx) * 4;
        data[k] = c[0];
        data[k + 1] = c[1];
        data[k + 2] = c[2];
      }
  };
  // base (T)
  if (photo === 'T' && pc.kind === 'row') {
    const b = pc.base;
    paint(flatRect(b.x0, b.x1, b.y0, b.y1, 1), (w) => {
      const lt = expo * orientLight([0, 0, 1]) * field(w[0], w[1], 1) * 0.95;
      return [lt * (R_K + BL), lt * (R_K + BL), lt * (R_K + BL)];
    });
  }
  for (const rg of regs) {
    const id = rg.id;
    const kind = id.split(':')[1];
    const n = normalOf(id);
    const lo = expo * orientLight(n);
    const gl = spec.gloss.get(id) ?? 0;
    const isPin = kind.startsWith('pin');
    const k = isPin ? Number(id.split(':')[2]) : -1;
    const pinW = isPin ? pinPlace(plan, k).colour === 'W' : false;
    const tq = spec.q.get(id);
    // glare stripes run along x (rows of beads) on the tops and roofs, along x on faces (layer lines)
    shadeRegion: {
      paint(rg.quad, (w) => {
        const f = field(w[0], photo === 'F' ? w[2] : w[1], w[2]);
        const across =
          photo === 'F' && !kind.includes('oof') ? w[2] : w[1] + w[2];
        let alb: RGB3;
        const ab = spec.albedo?.get(id);
        if (kind === 'base') alb = ab ?? [R_K, R_K, R_K];
        else if (isPin) {
          if (pinW) {
            const nf =
              kind === 'pin'
                ? w[2] < g.zK1 + 1
                  ? nbrQ(k, 'skinW', 'F')
                  : nbrQ(k, 'wall', 'F')
                : kind === 'pinRoofF'
                  ? nbrQ(k, 'roofF', 'F')
                  : kind === 'pinRoofT'
                    ? nbrQ(k, 'roofT', 'T')
                    : nbrQ(k, 'top', 'T');
            const bl = 1 - spec.bleed * (1 - nf);
            alb = (ab ?? R_W).map((a) => a * bl) as RGB3;
          } else alb = ab ?? [R_K, R_K, R_K];
        } else {
          const q = tq ?? [0.5, 0.5, 0.5];
          alb =
            ab ?? ([0, 1, 2].map((c) => R_K + q[c] * (R_W[c] - R_K)) as RGB3);
        }
        const gAmp =
          spec.glare.amp * (gl > 0 ? gl : 0) * (isPin && !pinW ? 1.5 : 1);
        const gAdd = gAmp * stripe(across / 1) * 1;
        const l = lo * f;
        return alb.map((a) => l * (a + BL + gAdd)) as RGB3;
      });
    }
  }
  // lens: PSF, veiling glare
  blur(data, W, H, spec.psf);
  const veil = veilOf(data, W, H);
  const vx = W / 2 + spec.vignette.cx * W,
    vy = H / 2 + spec.vignette.cy * H;
  const diag = Math.hypot(W / 2, H / 2);
  const out = new Float32Array(W * H * 4);
  const u8 = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const rr = Math.hypot(x - vx, y - vy) / diag;
      const vg = 1 - spec.vignette.k * rr * rr;
      for (let c = 0; c < 3; c++) {
        const i = (y * W + x) * 4 + c;
        let v =
          data[i] * (1 - spec.veil) + spec.veil * veil[(y * W + x) * 3 + c];
        v =
          v * vg +
          gauss(r) * spec.family.noise * Math.sqrt(Math.max(v, 0.01) / 0.3);
        v = Math.max(0, Math.min(1, v));
        const e = linearToSrgb(v) * 255;
        out[i] = e;
        u8[i] = e;
      }
      out[(y * W + x) * 4 + 3] = 255;
      u8[(y * W + x) * 4 + 3] = 255;
    }
  const jit = spec.family.jitter;
  // fit clicks are hand clicks (the family's jitter); the held-out check corners are snapped (a quarter of it)
  const jitter =
    (k: number) =>
    (c: { world: V3; px: Pt }) => ({
      world: c.world,
      px: {
        x: c.px.x + (r() * 2 - 1) * jit * k,
        y: c.px.y + (r() * 2 - 1) * jit * k,
      },
    });
  const clicks = exactClicks(plan, photo, cam, piece).map(jitter(1));
  const checks = checkTargets(plan, photo, piece)
    .map((world) => ({
      world,
      px: project(cam, world),
    }))
    .map(jitter(0.25));
  return { image: { width: W, height: H, data: out }, cam, clicks, checks };
}

/** Two held-out check corners: the middle of the front-bottom edge and the middle of the back edge of the piece. */
function checkTargets(
  plan: PlateV3Plan,
  photo: 'F' | 'T',
  piece: number,
): V3[] {
  const pc = plan.pieces[piece];
  const g = plan.geometry;
  if (pc.kind === 'wedge')
    return [
      [(pc.base.x0 + pc.base.x1) / 2, pc.base.y0, 1],
      [(pc.base.x0 + pc.base.x1) / 2, pc.base.y1, 1],
    ];
  const u0 = plan.units[pc.units[0]];
  const xm = (u0.x0 + plan.units[pc.units[pc.units.length - 1]].x0 + g.uw) / 2;
  if (photo === 'F')
    return [
      [xm, u0.y0, 1],
      [xm, u0.y0, g.zRF],
    ];
  return [
    [xm, pc.base.y0, 1],
    [xm, pc.base.y1, 1],
  ];
}
