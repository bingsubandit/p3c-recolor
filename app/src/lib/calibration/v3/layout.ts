// 3D feature boxes of the v3 plate (WS3), from PlateGeometry and the plan (legend "Probe unit", design 4.2).
// All coordinates are plate coordinates in mm: x along the row, y backwards from the front, z up. The
// geometry has no field for the unit front face; it is row-base front + UNIT_FRONT_OFFSET (14 - 8 = 6 mm on
// the P3C plate).
import { cameraCentre } from './camera';
import type {
  CameraModel,
  FeatureBox,
  FeatureKind,
  PhotoId,
  PlateV3Plan,
  V3,
} from './types';
import { wedgeBoxes, wedgeY0 } from './wedge';

export const UNIT_FRONT_OFFSET = 6;
/** Roof slope: a 45 degree roof over the front 4 mm. */
export const ROOF_RUN = 4;
/** Pin front face: 2 mm behind the unit fronts. */
export const PIN_SETBACK = 2;

export const featureId = (
  photo: PhotoId,
  feature: FeatureKind,
  index: number,
): string => `${photo}:${feature}:${index}`;

export const unitFrontY = (plan: PlateV3Plan): number =>
  plan.geometry.rowBase.y0 + UNIT_FRONT_OFFSET;

/** Left edge of pin k (k = 0..units); pin k stands just left of unit k. */
export const pinX0 = (plan: PlateV3Plan, k: number): number =>
  plan.units[0].x0 - plan.geometry.pinw + k * plan.geometry.pitch;

/** The row's base z (top of the K row base) is 1 mm; the strip base is geometry.sbase. */
export const BASE_Z = 1;

const quad = (a: V3, b: V3, c: V3, d: V3): [V3, V3, V3, V3] => [a, b, c, d];

/** A vertical rectangle on the plane y, x0..x1, z0..z1. */
const vert = (x0: number, x1: number, y: number, z0: number, z1: number) =>
  quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]);
/** A horizontal rectangle at height z. */
const flat = (x0: number, x1: number, y0: number, y1: number, z: number) =>
  quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);

/**
 * Sample margin at the pin sides, mm (pins are 1.5 mm wide). Against the unit and against the background it
 * absorbs edge blur and projection error; it does not have to absorb the pin's parallax, which is computed
 * (pinSpan).
 */
const PIN_MARGIN = 0.4;
/** The margin never takes more than this fraction of the visible width from each side. */
const PIN_MARGIN_MAX_FRAC = 0.2;

/**
 * x range of pin k's front face to sample, mm. The pin face stands PIN_SETBACK behind the unit fronts, so
 * from a camera off to the side the neighbouring unit on the camera side hides part of it. Without a camera
 * only the fixed margin applies (the pre-parallax rule, exact only near the image centre). With the fitted
 * camera the visible part is computed: the ray from a face point to the camera centre crosses the unit-front
 * plane at a point that must fall inside the gap the pin fills, i.e. between the neighbouring units.
 */
export function pinSpan(
  plan: PlateV3Plan,
  k: number,
  camera?: CameraModel,
): [number, number] {
  const pinw = plan.geometry.pinw;
  const a = pinX0(plan, k);
  const b = a + pinw;
  let lo = a,
    hi = b;
  if (camera) {
    const c = cameraCentre(camera);
    const y = unitFrontY(plan);
    const denom = y + PIN_SETBACK - c[1];
    // the camera is in front of the unit fronts for a usable photo; otherwise keep the whole face
    if (denom > PIN_SETBACK) {
      const t = PIN_SETBACK / denom;
      lo = Math.max(a, (a - t * c[0]) / (1 - t));
      hi = Math.min(b, (b - t * c[0]) / (1 - t));
    }
  }
  const m = Math.min(PIN_MARGIN, PIN_MARGIN_MAX_FRAC * Math.max(hi - lo, 0));
  return [lo + m, hi - m];
}

/** Left column and right column x ranges inside a unit (offsets from its left edge), mm. */
export const COLUMNS = {
  left: [1, 4.25],
  right: [6.25, 9.5],
  wall: [2, 8.5],
} as const;
/** z ranges of the F boxes, mm. */
export const Z_BOX = {
  k: [1.4, 2.6],
  w: [5.0, 7.0],
  wall: [9.5, 11.5],
  pinMid: [9.5, 11.5],
  pinLow: [5.0, 7.0],
} as const;
/** Middle 40 % of the roof slope. */
export const ROOF_MID = [0.3, 0.7] as const;
/** The top box: y offset range from the unit front, mm. */
export const TOP_Y = [4.8, 7.2] as const;
/** The base strip in front of a unit, as absolute offsets from the row base front, mm. */
export const BASE_Y = [1, 5] as const;

/** Boxes of photo F, per unit, then per pin (pinMid and pinLow carry the pin number in `unit`). */
function frontBoxes(plan: PlateV3Plan, camera?: CameraModel): FeatureBox[] {
  const g = plan.geometry;
  const y = unitFrontY(plan);
  const out: FeatureBox[] = [];
  plan.units.forEach((u, i) => {
    const refs = { k: featureId('F', 'refK', i), w: featureId('F', 'refW', i) };
    const add = (
      feature: FeatureKind,
      corners3d: [V3, V3, V3, V3],
      stat: 'median' | 'p30',
      withRefs: boolean,
    ) =>
      out.push({
        feature,
        unit: i,
        photo: 'F',
        corners3d,
        stat,
        ...(withRefs ? { refs } : {}),
      });
    const [l0, l1] = COLUMNS.left.map((v) => u.x0 + v);
    const [r0, r1] = COLUMNS.right.map((v) => u.x0 + v);
    const [w0, w1] = COLUMNS.wall.map((v) => u.x0 + v);
    add('refK', vert(l0, l1, y, g.zK0 + 0.4, g.zK0 + 1.6), 'median', false);
    add('refW', vert(l0, l1, y, Z_BOX.w[0], Z_BOX.w[1]), 'median', false);
    add('skinK', vert(r0, r1, y, g.zK0 + 0.4, g.zK0 + 1.6), 'median', true);
    add('skinW', vert(r0, r1, y, Z_BOX.w[0], Z_BOX.w[1]), 'median', true);
    add('wall', vert(w0, w1, y, Z_BOX.wall[0], Z_BOX.wall[1]), 'median', true);
    const t0 = ROOF_MID[0] * ROOF_RUN,
      t1 = ROOF_MID[1] * ROOF_RUN;
    add(
      'roofF',
      quad(
        [w0, y + t0, g.zRF + t0],
        [w1, y + t0, g.zRF + t0],
        [w1, y + t1, g.zRF + t1],
        [w0, y + t1, g.zRF + t1],
      ),
      'p30',
      true,
    );
  });
  for (let k = 0; k <= plan.units.length; k++) {
    const [x0, x1] = pinSpan(plan, k, camera);
    const py = y + PIN_SETBACK;
    out.push({
      feature: 'pinMid',
      unit: k,
      photo: 'F',
      corners3d: vert(x0, x1, py, Z_BOX.pinMid[0], Z_BOX.pinMid[1]),
      stat: 'median',
    });
    out.push({
      feature: 'pinLow',
      unit: k,
      photo: 'F',
      corners3d: vert(x0, x1, py, Z_BOX.pinLow[0], Z_BOX.pinLow[1]),
      stat: 'median',
    });
  }
  return out;
}

/** Boxes of photo T: tops, roofs, base strips, pin tops, then the wedge. */
function topBoxes(plan: PlateV3Plan): FeatureBox[] {
  const g = plan.geometry;
  const y = unitFrontY(plan);
  const out: FeatureBox[] = [];
  plan.units.forEach((u, i) => {
    const refs = {
      k: featureId('T', 'baseK', i),
      w: featureId('T', 'refW', i),
    };
    const [w0, w1] = COLUMNS.wall.map((v) => u.x0 + v);
    out.push({
      feature: 'top',
      unit: i,
      photo: 'T',
      corners3d: flat(w0, w1, y + TOP_Y[0], y + TOP_Y[1], g.zTop),
      stat: 'p30',
      refs,
    });
    const t0 = ROOF_MID[0] * ROOF_RUN,
      t1 = ROOF_MID[1] * ROOF_RUN;
    out.push({
      feature: 'roofT',
      unit: i,
      photo: 'T',
      corners3d: quad(
        [w0, y + t0, g.zRF + t0],
        [w1, y + t0, g.zRF + t0],
        [w1, y + t1, g.zRF + t1],
        [w0, y + t1, g.zRF + t1],
      ),
      stat: 'p30',
      refs,
    });
    out.push({
      feature: 'baseK',
      unit: i,
      photo: 'T',
      corners3d: flat(
        u.x0 + 1,
        u.x0 + g.uw - 1,
        g.rowBase.y0 + BASE_Y[0],
        g.rowBase.y0 + BASE_Y[1],
        BASE_Z,
      ),
      stat: 'median',
    });
  });
  for (let k = 0; k <= plan.units.length; k++) {
    const x0 = pinX0(plan, k) + PIN_MARGIN;
    const x1 = pinX0(plan, k) + g.pinw - PIN_MARGIN;
    out.push({
      feature: 'refW',
      unit: k,
      photo: 'T',
      corners3d: flat(x0, x1, y + PIN_SETBACK + 0.5, y + g.ud - 0.5, g.zTop),
      stat: 'median',
    });
  }
  return [...out, ...wedgeBoxes(plan)];
}

/**
 * All feature boxes of one photo. Ids (see featureId and wedgeId): F:<feature>:<unit>, with pinMid and
 * pinLow numbered by pin; T:<feature>:<unit>, with refW numbered by pin (unit i's white reference is pin i,
 * the pin on its left; pin i+1 on its right is also available); T:wedgeK|wedgeW:<group>:<tile>.
 */
export function layoutBoxes(
  plan: PlateV3Plan,
  photo: PhotoId,
  camera?: CameraModel,
): (FeatureBox & { id: string })[] {
  const boxes =
    photo === 'F'
      ? frontBoxes(plan, camera)
      : photo === 'T'
        ? topBoxes(plan)
        : [];
  return boxes.map((b) => ({
    ...b,
    id:
      b.group !== undefined
        ? `T:${b.feature}:${b.group}:${b.tile}`
        : featureId(photo, b.feature, b.unit ?? 0),
  }));
}

/** The 3D outline of one unit (for footprints): its bounding box corners. */
export function unitCorners(plan: PlateV3Plan, i: number): V3[] {
  const g = plan.geometry;
  const u = plan.units[i];
  const y = unitFrontY(plan);
  const out: V3[] = [];
  for (const x of [u.x0, u.x0 + g.uw])
    for (const yy of [y, y + g.ud])
      for (const z of [BASE_Z, g.zTop]) out.push([x, yy, z]);
  return out;
}

/**
 * The world points to click, in order. F (6): the outer front-face corners of the first and last unit at z = 1
 * and z = 12 (left-bottom, left-top, right-bottom, right-top), then the roof ridge (y + 4, z 16) at the left end
 * of the first unit and the right end of the last. T (10): the four row-base corners at z = 1 (front-left,
 * front-right, back-right, back-left), the front corners of pin 0 and the last pin at z 16, then the four
 * strip-base corners at z = 1.2 (same order).
 */
export function clickTargets(plan: PlateV3Plan, photo: PhotoId): V3[] {
  const g = plan.geometry;
  const y = unitFrontY(plan);
  const first = plan.units[0];
  const last = plan.units[plan.units.length - 1];
  if (photo === 'F') {
    const xl = first.x0,
      xr = last.x0 + g.uw;
    return [
      [xl, y, BASE_Z],
      [xl, y, g.zRF],
      [xr, y, BASE_Z],
      [xr, y, g.zRF],
      [xl, y + ROOF_RUN, g.zTop],
      [xr, y + ROOF_RUN, g.zTop],
    ];
  }
  const rb = g.rowBase,
    sb = g.stripBase;
  const lastPin = plan.units.length;
  return [
    [rb.x0, rb.y0, BASE_Z],
    [rb.x1, rb.y0, BASE_Z],
    [rb.x1, rb.y1, BASE_Z],
    [rb.x0, rb.y1, BASE_Z],
    [pinX0(plan, 0), y + PIN_SETBACK, g.zTop],
    [pinX0(plan, lastPin) + g.pinw, y + PIN_SETBACK, g.zTop],
    [sb.x0, sb.y0, g.sbase],
    [sb.x1, sb.y0, g.sbase],
    [sb.x1, sb.y1, g.sbase],
    [sb.x0, sb.y1, g.sbase],
  ];
}

export { wedgeY0 };
