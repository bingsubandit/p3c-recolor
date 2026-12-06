// 3D feature boxes of the v3 plate (WS3), from PlateGeometry and the plan (legend "Probe unit", design 4.2).
// All coordinates are plate coordinates in mm: x along the row, y backwards from the front, z up. The unit front
// face is UnitSpec.y0 (row-base front + UNIT_FRONT_OFFSET = 6 mm). Each photo shows one piece (V3Photo.piece);
// layoutBoxes(plan, photo, camera, piece) gives that piece's boxes, with global unit, pin and group numbers.
// Every unit patch has pin patches of the same height and orientation (pins carry the unit's outer profile), built
// by the same box functions below.
import { cameraCentre } from './camera';
import type {
  CameraModel,
  FeatureBox,
  FeatureKind,
  PhotoId,
  PlateGeometry,
  PlateV3Plan,
  V3,
} from './types';
import { coreHalves, pinPlace, piecePins, type PinColour } from './pins';
import { wedgeBoxes, wedgeY0 } from './wedge';

export const UNIT_FRONT_OFFSET = 6;
/** Roof slope: a 45 degree roof over the front 4 mm. */
export const ROOF_RUN = 4;
/** Pins are flush with the unit fronts (no setback), so no neighbour hides a pin face. */
export const PIN_SETBACK = 0;

export const featureId = (
  photo: PhotoId,
  feature: FeatureKind,
  index: number,
): string => `${photo}:${feature}:${index}`;

export const unitFrontY = (plan: PlateV3Plan, i = 0): number =>
  plan.units[i].y0;

/** Left edge of pin k (global pin number). */
export const pinX0 = (plan: PlateV3Plan, k: number): number =>
  pinPlace(plan, k).x0;

/** The row's base z (top of the K row base) is 1 mm; the strip base is geometry.sbase. */
export const BASE_Z = 1;

const quad = (a: V3, b: V3, c: V3, d: V3): [V3, V3, V3, V3] => [a, b, c, d];

/** A vertical rectangle on the plane y, x0..x1, z0..z1. */
const vert = (x0: number, x1: number, y: number, z0: number, z1: number) =>
  quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]);
/** A horizontal rectangle at height z. */
const flat = (x0: number, x1: number, y0: number, y1: number, z: number) =>
  quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);

/** Cells of the black-base strip in front of a row piece (T), and its distance range from the unit fronts, mm. */
export const BASE_CELLS = 5;
export const BASE_Y = [1.5, 4.5] as const;

/** Middle 40 % of the roof slope. */
export const ROOF_MID = [0.3, 0.7] as const;
/** The top box: y offset range from the unit front, mm. */
export const TOP_Y = [4.8, 7.2] as const;

/** The middle of the 45 degree roof over x0..x1 (front-left, front-right ... as quad corners). */
function roofQuad(
  x0: number,
  x1: number,
  y: number,
  zRF: number,
): [V3, V3, V3, V3] {
  const t0 = ROOF_MID[0] * ROOF_RUN,
    t1 = ROOF_MID[1] * ROOF_RUN;
  return quad(
    [x0, y + t0, zRF + t0],
    [x1, y + t0, zRF + t0],
    [x1, y + t1, zRF + t1],
    [x0, y + t1, zRF + t1],
  );
}

/**
 * Sample inset from each pin edge, mm (pins are 3.0 mm wide, so the window is 2.0 mm). White is translucent
 * sideways (TD about 5 mm), so the window stays clear of the neighbours' light as well as of edge blur.
 */
const PIN_MARGIN = 0.5;
/** The margin never takes more than this fraction of the visible width from each side. */
const PIN_MARGIN_MAX_FRAC = 0.2;
/**
 * Distance of a skin sample box from the K|W core seam, mm. Light spreads sideways inside the 0.42 mm skin; see
 * research/pin-layout-comparison.md for the kernel estimate it is set from.
 */
export const SEAM_INSET = 1;
/** Distance of a skin sample box from the outer edge of the unit (the pin beside it), mm. */
export const SKIN_EDGE = 0.5;

/**
 * x range of pin k's face to sample, mm. With the camera, the visible part of a face that stands PIN_SETBACK
 * behind the unit fronts is computed (the neighbour on the camera side hides part of it: the ray from a face
 * point to the camera centre crosses the unit-front plane between the neighbouring units). The pins are flush
 * (PIN_SETBACK = 0), so nothing hides them and only the fixed margin applies; the computation stays for plates
 * with recessed pins.
 */
export function pinSpan(
  plan: PlateV3Plan,
  k: number,
  camera?: CameraModel,
  setback = PIN_SETBACK,
): [number, number] {
  const a = pinPlace(plan, k).x0;
  const b = a + pinPlace(plan, k).w;
  let lo = a,
    hi = b;
  if (camera && setback > 0) {
    const c = cameraCentre(camera);
    const y = pinPlace(plan, k).y0;
    const denom = y + setback - c[1];
    // the camera is in front of the unit fronts for a usable photo; otherwise keep the whole face
    if (denom > setback) {
      const t = setback / denom;
      lo = Math.max(a, (a - t * c[0]) / (1 - t));
      hi = Math.min(b, (b - t * c[0]) / (1 - t));
    }
  }
  const m = Math.min(PIN_MARGIN, PIN_MARGIN_MAX_FRAC * Math.max(hi - lo, 0));
  return [lo + m, hi - m];
}

/** Left and right column x ranges used by the unit's wall, roof and top boxes (offsets from its left edge), mm. */
export const COLUMNS = {
  wall: [2, 8.5],
} as const;

/** z ranges of the F boxes, mm: the lower section (skin over the cores), the 3-wall face. */
export const zBoxes = (g: PlateGeometry) =>
  ({
    low: [g.zK0 + 1, g.zK1 - 1],
    wall: [g.zW1 + 1, g.zRF - 1],
  }) as const;

/** Boxes of photo F for one piece: patches per unit, then the pin patches (all pins numbered globally). */
function frontBoxes(
  plan: PlateV3Plan,
  piece: number,
  camera?: CameraModel,
): FeatureBox[] {
  const g = plan.geometry;
  const z = zBoxes(g);
  const out: FeatureBox[] = [];
  const pc = plan.pieces[piece];
  for (const i of pc.units) {
    const y = unitFrontY(plan, i);
    const u = plan.units[i];
    const refs = pinRefIds(plan, 'F', i);
    const halves = coreHalves(plan, i);
    const seam = u.x0 + g.uw / 2;
    const span = (half: [number, number]): [number, number] =>
      half[1] === seam
        ? [half[0] + SKIN_EDGE, half[1] - SEAM_INSET]
        : [half[0] + SEAM_INSET, half[1] - SKIN_EDGE];
    const add = (
      feature: FeatureKind,
      corners3d: [V3, V3, V3, V3],
      stat: 'median' | 'p30',
    ) =>
      out.push({
        feature,
        unit: i,
        photo: 'F',
        corners3d,
        stat,
        refs: refs(feature),
      });
    const [kx0, kx1] = span(halves.K);
    const [wx0, wx1] = span(halves.W);
    const [w0, w1] = COLUMNS.wall.map((v) => u.x0 + v);
    add('skinK', vert(kx0, kx1, y, z.low[0], z.low[1]), 'median');
    add('skinW', vert(wx0, wx1, y, z.low[0], z.low[1]), 'median');
    add('wall', vert(w0, w1, y, z.wall[0], z.wall[1]), 'median');
    add('roofF', roofQuad(w0, w1, y, g.zRF), 'p30');
  }
  for (const k of piecePins(plan, piece)) {
    const [x0, x1] = pinSpan(plan, k, camera);
    const y = pinPlace(plan, k).y0;
    const add = (
      feature: FeatureKind,
      corners3d: [V3, V3, V3, V3],
      stat: 'median' | 'p30',
    ) => out.push({ feature, unit: k, photo: 'F', corners3d, stat });
    add('pinLow', vert(x0, x1, y, z.low[0], z.low[1]), 'median');
    add('pinMid', vert(x0, x1, y, z.wall[0], z.wall[1]), 'median');
    add('pinRoofF', roofQuad(x0, x1, y, g.zRF), 'p30');
  }
  return out;
}

/**
 * The pin feature of the same height and orientation as a unit feature. Adding a unit patch later (a 2-loop skin, a
 * 1-loop wall) is a data change: a FeatureKind, its box in frontBoxes/topBoxes (built by the shared wall, roof and
 * top box functions), its entry here (the pin feature with the same height and orientation) and a part in the
 * generator; observations and the renderer read this table.
 */
export const PIN_OF: Partial<Record<FeatureKind, FeatureKind>> = {
  skinK: 'pinLow',
  skinW: 'pinLow',
  wall: 'pinMid',
  roofF: 'pinRoofF',
  top: 'pinTop',
  roofT: 'pinRoofT',
};

/**
 * Ids of the adjacent K and W pin features that serve as the references of a unit feature: the nearest pin of
 * each colour on either side (the reading itself is interpolated, see measure.pinReference).
 */
function pinRefIds(plan: PlateV3Plan, photo: PhotoId, i: number) {
  const u = plan.units[i];
  const mid = u.x0 + plan.geometry.uw / 2;
  const pins = piecePins(plan, u.piece).map((k) => pinPlace(plan, k));
  const pick = (colour: PinColour, feature: FeatureKind) => {
    const best = piecePins(plan, u.piece)
      .map((k, j) => ({ k, d: Math.abs(pins[j].x0 - mid), c: pins[j].colour }))
      .filter((p) => p.c === colour)
      .sort((a, b) => a.d - b.d)[0];
    return featureId(photo, feature, best.k);
  };
  return (feature: FeatureKind) => {
    const pf = PIN_OF[feature];
    return pf ? { k: pick('K', pf), w: pick('W', pf) } : undefined;
  };
}

/** Boxes of photo T for one piece: tops and roofs, pin tops and roofs; the wedge for the strip piece. */
function topBoxes(plan: PlateV3Plan, piece: number): FeatureBox[] {
  const g = plan.geometry;
  const pc = plan.pieces[piece];
  if (pc.kind === 'wedge') return wedgeBoxes(plan);
  const out: FeatureBox[] = [];
  for (const i of pc.units) {
    const y = unitFrontY(plan, i);
    const refs = pinRefIds(plan, 'T', i);
    const [w0, w1] = COLUMNS.wall.map((v) => plan.units[i].x0 + v);
    out.push({
      feature: 'top',
      unit: i,
      photo: 'T',
      corners3d: flat(w0, w1, y + TOP_Y[0], y + TOP_Y[1], g.zTop),
      stat: 'p30',
      refs: refs('top'),
    });
    out.push({
      feature: 'roofT',
      unit: i,
      photo: 'T',
      corners3d: roofQuad(w0, w1, y, g.zRF),
      stat: 'p30',
      refs: refs('roofT'),
    });
  }
  for (const k of piecePins(plan, piece)) {
    const [x0, x1] = pinSpan(plan, k);
    const y = pinPlace(plan, k).y0;
    out.push({
      feature: 'pinTop',
      unit: k,
      photo: 'T',
      corners3d: flat(x0, x1, y + TOP_Y[0], y + TOP_Y[1], g.zTop),
      stat: 'p30',
    });
    out.push({
      feature: 'pinRoofT',
      unit: k,
      photo: 'T',
      corners3d: roofQuad(x0, x1, y, g.zRF),
      stat: 'p30',
    });
  }
  // the black base in front of the units: K samples for the K field (no unit or pin refers to them)
  const pins = piecePins(plan, piece);
  const p0 = pinPlace(plan, pins[0]),
    p1 = pinPlace(plan, pins[pins.length - 1]);
  const xa = p0.x0 + p0.w / 2,
    xb = p1.x0 + p1.w / 2;
  const yF = plan.units[pc.units[0]].y0;
  for (let c = 0; c < BASE_CELLS; c++) {
    const w = (xb - xa) / BASE_CELLS;
    out.push({
      feature: 'base',
      unit: piece * BASE_CELLS + c,
      photo: 'T',
      corners3d: flat(
        xa + c * w + 0.5,
        xa + (c + 1) * w - 0.5,
        yF - BASE_Y[1],
        yF - BASE_Y[0],
        BASE_Z,
      ),
      stat: 'p30',
    });
  }
  return out;
}

/**
 * All feature boxes of one photo (of one piece, or of every piece when `piece` is omitted). Ids (see featureId
 * and wedgeId): F:<feature>:<unit>, with pin features (pinLow, pinMid, pinRoofF) numbered by pin; T:<feature>:<unit>,
 * with pinTop and pinRoofT numbered by pin; T:wedgeK|wedgeW:<group>:<tile>. A unit's K and W references are
 * the pin features of the same height and orientation (FeatureBox.refs names the nearest of each colour).
 */
export function layoutBoxes(
  plan: PlateV3Plan,
  photo: PhotoId,
  camera?: CameraModel,
  piece?: number,
): (FeatureBox & { id: string })[] {
  const ps = piece === undefined ? plan.pieces.map((_, p) => p) : [piece];
  return ps
    .flatMap((p) =>
      (photo === 'F'
        ? plan.pieces[p].kind === 'row'
          ? frontBoxes(plan, p, camera)
          : []
        : photo === 'T'
          ? topBoxes(plan, p)
          : []
      ).map((b) => ({ ...b, piece: p })),
    )
    .map((b) => ({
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
  const y = unitFrontY(plan, i);
  const out: V3[] = [];
  for (const x of [u.x0, u.x0 + g.uw])
    for (const yy of [y, y + g.ud])
      for (const z of [BASE_Z, g.zTop]) out.push([x, yy, z]);
  return out;
}

/**
 * The world points to click for one photo of one piece, in order (6 each). Row piece, F: the outer front-face
 * corners of its first and last unit at z = 1 and z = zRF (left-bottom, left-top, right-bottom, right-top), then
 * the roof ridge (y + 4, z top) at the left end of the first unit and the right end of the last. Row piece, T:
 * the four base corners at z = 1 (front-left, front-right, back-right, back-left), then the outer top corners
 * (y + 4, z top) of its first and last pin. Wedge piece, T: the four strip-base corners at z = sbase (same order),
 * then the front corners of the thickest tile of the first and last group (raised, so the points are not coplanar).
 */
export function clickTargets(
  plan: PlateV3Plan,
  photo: PhotoId,
  piece = 0,
): V3[] {
  const g = plan.geometry;
  const pc = plan.pieces[piece];
  if (pc.kind === 'wedge') {
    const sb = pc.base;
    const first = plan.wedge[0],
      last = plan.wedge[plan.wedge.length - 1];
    const tt = g.sbase + Math.max(...first.tiles);
    const y0 = wedgeY0(plan, first.row);
    return [
      [sb.x0, sb.y0, g.sbase],
      [sb.x1, sb.y0, g.sbase],
      [sb.x1, sb.y1, g.sbase],
      [sb.x0, sb.y1, g.sbase],
      [first.x0 + (g.steps - 1) * g.tile, y0, tt],
      [last.x0 + g.steps * g.tile, wedgeY0(plan, last.row), tt],
    ];
  }
  const firstU = plan.units[pc.units[0]];
  const lastU = plan.units[pc.units[pc.units.length - 1]];
  const y = firstU.y0;
  if (photo === 'F') {
    const xl = firstU.x0,
      xr = lastU.x0 + g.uw;
    return [
      [xl, y, BASE_Z],
      [xl, y, g.zRF],
      [xr, y, BASE_Z],
      [xr, y, g.zRF],
      [xl, y + ROOF_RUN, g.zTop],
      [xr, y + ROOF_RUN, g.zTop],
    ];
  }
  const rb = pc.base;
  const pins = piecePins(plan, piece);
  const p0 = pinPlace(plan, pins[0]),
    p1 = pinPlace(plan, pins[pins.length - 1]);
  return [
    [rb.x0, rb.y0, BASE_Z],
    [rb.x1, rb.y0, BASE_Z],
    [rb.x1, rb.y1, BASE_Z],
    [rb.x0, rb.y1, BASE_Z],
    [p0.x0, y + ROOF_RUN, g.zTop],
    [p1.x0 + p1.w, y + ROOF_RUN, g.zTop],
  ];
}

export { wedgeY0 };
