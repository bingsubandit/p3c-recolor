// Click plan and click file of the v3 photo marker: which photo slots a plate has (one per piece and view), the
// registered corners to click (clickTargets) and the two held-out check corners per slot, the windows to draw, and
// the exported clicks JSON that the measurement scripts take as their click source.
import { checkErrors, fitCamera } from './camera';
import { BASE_Z, ROOF_RUN, clickTargets, layoutBoxes } from './layout';
import { cameraPrecision } from './quality';
import { pinPlace, piecePins } from './pins';
import type {
  CameraModel,
  ClickPoint,
  FeatureKind,
  PlateV3Plan,
  V3,
} from './types';
import type { Pt } from '../measure';
import {
  VGEOM,
  blackVWindows,
  planBlackV,
  type BlackVPlan,
} from '../blackV/plan';

export const CLICKS_FORMAT = 'p3c-v3-clicks';

/**
 * Click scheme of plate v3 A' T views of the row pieces A and B (F views, the wedge and print V have one scheme).
 * v1: the frozen set D scheme (clickTargets: 4 base corners and 2 pin ridge points; checks on pin tops that do not snap).
 * v2: 2 base corners, 4 pin-top points as the fit; the two back base corners, which snap, as the checks.
 * Exports without a scheme field are v1.
 */
export type ClickScheme = 'v1' | 'v2';
export const SCHEMES: { id: ClickScheme; label: string }[] = [
  { id: 'v2', label: 'v2 (checks that snap)' },
  { id: 'v1', label: 'v1 (frozen set D)' },
];
export const DEFAULT_SCHEME: ClickScheme = 'v2';

export type WindowKind =
  'skin' | 'wall' | 'roof' | 'top' | 'pin' | 'wedge' | 'tile';

export interface WindowQuad {
  id: string;
  kind: WindowKind;
  corners3d: [V3, V3, V3, V3];
}

export interface Slot {
  /** e.g. "A_T" */
  key: string;
  pieceId: string;
  /** plan piece index (A' plans) or the piece number of a windows file */
  piece: number;
  view: 'F' | 'T';
}

/** A plate the marker can work on: its slots, registered corners, check corners and windows. */
export interface PlateDescriptor {
  id: string;
  /** The plate plan, when the plate has one (plate v3 A'): enables the robust measurement of a photo. */
  plan?: PlateV3Plan;
  name: string;
  slots: Slot[];
  /** Click scheme the targets and checks follow (plates with one scheme say 'v1'). */
  scheme?: ClickScheme;
  /** The schemes offered for this plate, when it has more than one. */
  schemes?: { id: ClickScheme; label: string }[];
  /** The corners to click, in order; undefined when the plate has no registered corners yet. */
  targets(slot: Slot): V3[] | undefined;
  /** Short names of the targets, same order. */
  targetLabels(slot: Slot): string[];
  /** Two held-out corners (not used in the fit). */
  checks(slot: Slot): V3[];
  windows(slot: Slot, cam?: CameraModel): WindowQuad[];
}

export function kindOf(feature: string): WindowKind {
  if (feature.startsWith('skin')) return 'skin';
  if (feature.startsWith('roof')) return 'roof';
  if (feature.startsWith('pin')) return 'pin';
  if (feature.startsWith('wedge')) return 'wedge';
  if (feature === 'wall' || feature === 'top' || feature === 'tile')
    return feature;
  if (feature === 'bare') return 'tile';
  return 'wall';
}

const F_LABELS = [
  'front-left foot of the first unit (base top)',
  'front-left corner of the first unit, top of the wall',
  'front-right foot of the last unit (base top)',
  'front-right corner of the last unit, top of the wall',
  'first pin: back edge of the roof, top',
  'last pin: back edge of the roof, top',
];
const T_LABELS_V2 = [
  'base corner front-left',
  'base corner front-right',
  'first pin: left end, ridge (top)',
  'first pin: left end, back edge (top)',
  '7th pin: left end, back edge (top)',
  '7th pin: right end, ridge (top)',
];
const T_LABELS = [
  'base corner front-left',
  'base corner front-right',
  'base corner back-right',
  'base corner back-left',
  'first pin: left end of the top ridge',
  'last pin: right end of the top ridge',
];

/**
 * The two held-out check corners, fixed per piece and view, chosen far apart so they test the fit across the piece.
 * The six registered corners are all needed for a determined fit (fitCamera wants 6), so the checks are extra corners:
 * F: the two outer front corners of the base (on the side opposite the unit corners that carry the fit);
 * T: the back-outer corners of the first and last pin top (elevated, 126 mm apart; the fit's elevated points are
 * on the ridge, these are 4 mm behind it; white pin on paper, so they do not snap, click them by hand with the loupe).
 * Wedge C: the K half's back corners (where the K|W split meets the base outline, 120 mm apart; dark K against
 * paper, they snap).
 */
export function checkTargets(
  plan: PlateV3Plan,
  view: 'F' | 'T',
  piece: number,
  scheme: ClickScheme = DEFAULT_SCHEME,
): V3[] {
  const pc = plan.pieces[piece];
  const g = plan.geometry;
  if (pc.kind === 'wedge') {
    // the K half is the front half of the strip base: its back corners, where the K|W split meets the outline
    const ys = (pc.base.y0 + pc.base.y1) / 2;
    return [
      [pc.base.x0, ys, g.sbase],
      [pc.base.x1, ys, g.sbase],
    ];
  }
  if (view === 'F')
    return [
      [pc.base.x0, pc.base.y0, 1],
      [pc.base.x1, pc.base.y0, 1],
    ];
  if (scheme === 'v2')
    // the back corners of the base: dark against paper, they snap on every photo tried (APC_0010 to 0012, A and B)
    return [
      [pc.base.x0, pc.base.y1, BASE_Z],
      [pc.base.x1, pc.base.y1, BASE_Z],
    ];
  const pins = piecePins(plan, piece);
  const p0 = pinPlace(plan, pins[0]),
    p1 = pinPlace(plan, pins[pins.length - 1]);
  const y = plan.units[pc.units[0]].y0 + g.ud;
  return [
    [p0.x0, y, g.zTop],
    [p1.x0 + p1.w, y, g.zTop],
  ];
}

/** Pins of scheme v2 whose top corners are clicked: the first pin and the 7th (local index 6). */
const V2_PIN = 6;

/**
 * The corners to click. Scheme v2, T views of the row pieces: base front-left and front-right, then the left-end ridge
 * and back corners of the first pin top and the back-left and ridge-right corners of the 7th pin top (z = zTop).
 * Everything else is clickTargets (v1).
 */
export function fitTargets(
  plan: PlateV3Plan,
  view: 'F' | 'T',
  piece: number,
  scheme: ClickScheme = DEFAULT_SCHEME,
): V3[] {
  const pc = plan.pieces[piece];
  if (scheme === 'v1' || view !== 'T' || pc.kind === 'wedge')
    return clickTargets(plan, view, piece);
  const g = plan.geometry;
  const pins = piecePins(plan, piece);
  const a = pinPlace(plan, pins[0]),
    c = pinPlace(plan, pins[Math.min(V2_PIN, pins.length - 1)]);
  const y0 = plan.units[pc.units[0]].y0;
  return [
    [pc.base.x0, pc.base.y0, BASE_Z],
    [pc.base.x1, pc.base.y0, BASE_Z],
    [a.x0, y0 + ROOF_RUN, g.zTop],
    [a.x0, y0 + g.ud, g.zTop],
    [c.x0, y0 + g.ud, g.zTop],
    [c.x0 + c.w, y0 + ROOF_RUN, g.zTop],
  ];
}

export function platePrimeDescriptor(
  plan: PlateV3Plan,
  scheme: ClickScheme = DEFAULT_SCHEME,
): PlateDescriptor {
  const slots: Slot[] = plan.pieces.flatMap((pc, i) =>
    pc.photos
      .filter((p): p is 'F' | 'T' => p === 'F' || p === 'T')
      .map((view) => ({
        key: `${pc.id}_${view}`,
        pieceId: pc.id,
        piece: i,
        view,
      })),
  );
  return {
    id: 'A',
    plan,
    name: "Plate v3 A'",
    slots,
    scheme,
    schemes: SCHEMES,
    targets: (s) => fitTargets(plan, s.view, s.piece, scheme),
    targetLabels: (s) =>
      plan.pieces[s.piece].kind === 'wedge'
        ? [
            'strip base corner front-left',
            'strip base corner front-right',
            'strip base corner back-right',
            'strip base corner back-left',
            'first group: thickest tile, left front corner',
            'last group: thickest tile, right front corner',
          ]
        : s.view === 'F'
          ? F_LABELS
          : scheme === 'v2'
            ? T_LABELS_V2
            : T_LABELS,
    checks: (s) => checkTargets(plan, s.view, s.piece, scheme),
    windows: (s, cam) =>
      layoutBoxes(plan, s.view, cam, s.piece).map((b) => ({
        id: b.id,
        kind: kindOf(b.feature as FeatureKind),
        corners3d: b.corners3d,
      })),
  };
}

interface WindowJson {
  id: string;
  piece: number;
  pieceId?: string;
  photo: string;
  feature: string;
  corners3dMm: [V3, V3, V3, V3];
}

/**
 * A plate from a windows.json (A' and print V share the format: id, piece, photo, feature, corners3dMm). Such a file
 * carries the windows but not the registered click corners, so `targets` is empty unless given.
 */
export function windowsDescriptor(
  name: string,
  json: WindowJson[],
  targets?: (s: Slot) => V3[] | undefined,
  extra: {
    labels?: (s: Slot) => string[];
    checks?: (s: Slot) => V3[];
  } = {},
): PlateDescriptor {
  const seen = new Map<string, Slot>();
  for (const w of json) {
    if (w.photo !== 'F' && w.photo !== 'T') continue;
    const pieceId = w.pieceId ?? String(w.piece);
    const key = `${pieceId}_${w.photo}`;
    if (!seen.has(key))
      seen.set(key, { key, pieceId, piece: w.piece, view: w.photo });
  }
  return {
    id: name,
    name,
    slots: [...seen.values()],
    targets: (s) => targets?.(s),
    targetLabels: (s) => extra.labels?.(s) ?? [],
    checks: (s) => extra.checks?.(s) ?? [],
    windows: (s) =>
      json
        .filter(
          (w) =>
            w.photo === s.view &&
            w.piece === s.piece &&
            (w.pieceId ?? String(w.piece)) === s.pieceId,
        )
        .map((w) => ({
          id: w.id,
          kind: kindOf(w.feature),
          corners3d: w.corners3dMm,
        })),
  };
}

// ---- print V -----------------------------------------------------------------------------------------------------

/** Geometry of one print V piece used by its click corners. */
function vGeom(plan: BlackVPlan, piece: number) {
  const pc = plan.pieces[piece];
  const u0 = plan.units[pc.units[0]];
  const pins = pc.pins.map((i) => plan.pins[i]);
  const K = pins.filter((p) => p.colour === 'K');
  const Wp = pins.filter((p) => p.colour === 'W');
  return { b: pc.base, yFront: u0.y0, yStrip: u0.yStrip, K, Wp };
}

/**
 * Print V corners (rule: high-contrast physical corners, spread over the piece, not coplanar; the F photo is taken
 * about 1 cm above the bed, so only silhouettes and front faces are visible).
 * F: the four front corners of the K base (top z = 1 and bottom z = 0, y = base front) plus the top corners of the
 * first K pin (left) and the last K pin (right), 3 mm behind the base front: dark pin against the background.
 * T: the four outline corners of the base plus the back corners of the first W pin (right one) and the last W pin
 * (left one), elevated at z = 11: white pin top against the black base behind it.
 */
export function vTargets(
  plan: BlackVPlan,
  view: 'F' | 'T',
  piece: number,
): V3[] {
  const { b, yFront, K, Wp } = vGeom(plan, piece);
  if (view === 'F') {
    const k0 = K[0],
      k1 = K[K.length - 1];
    return [
      [b.x0, b.y0, 0],
      [b.x0, b.y0, 1],
      [b.x1, b.y0, 0],
      [b.x1, b.y0, 1],
      [k0.x0, yFront, VGEOM.Z_TOP],
      [k1.x0 + k1.w, yFront, VGEOM.Z_TOP],
    ];
  }
  const yb = yFront + VGEOM.UD;
  const w0 = Wp[0],
    w1 = Wp[Wp.length - 1];
  return [
    [b.x0, b.y0, VGEOM.BASE_Z],
    [b.x1, b.y0, VGEOM.BASE_Z],
    [b.x1, b.y1, VGEOM.SBASE],
    [b.x0, b.y1, VGEOM.SBASE],
    [w0.x0 + w0.w, yb, VGEOM.Z_TOP],
    [w1.x0, yb, VGEOM.Z_TOP],
  ];
}

/**
 * Print V check corners, not in the fit. F: the right top corner of the first K pin and the left top corner of the last
 * K pin (the other corners of the same dark pins). T: the back corners of the K half of the strip base, where the K|W
 * split meets the outline (dark K against paper, they snap), 97 or 73 mm apart.
 */
export function vChecks(
  plan: BlackVPlan,
  view: 'F' | 'T',
  piece: number,
): V3[] {
  const { b, yFront, yStrip, K } = vGeom(plan, piece);
  if (view === 'F') {
    const k0 = K[0],
      k1 = K[K.length - 1];
    return [
      [k0.x0 + k0.w, yFront, VGEOM.Z_TOP],
      [k1.x0, yFront, VGEOM.Z_TOP],
    ];
  }
  const ys = yStrip + VGEOM.SD / 2;
  return [
    [b.x0, ys, VGEOM.SBASE],
    [b.x1, ys, VGEOM.SBASE],
  ];
}

export function blackVDescriptor(
  plan: BlackVPlan = planBlackV(),
): PlateDescriptor {
  const wins = blackVWindows(plan);
  const slots: Slot[] = plan.pieces.flatMap((pc, i) =>
    (['T', 'F'] as const).map((view) => ({
      key: `${pc.id}_${view}`,
      pieceId: pc.id,
      piece: i,
      view,
    })),
  );
  return {
    id: 'V',
    name: 'Print V',
    slots,
    targets: (s) => vTargets(plan, s.view, s.piece),
    targetLabels: (s) =>
      s.view === 'F'
        ? [
            'base front-left corner, bottom (on the bed)',
            'base front-left corner, top',
            'base front-right corner, bottom (on the bed)',
            'base front-right corner, top',
            'first black pin: top-left corner (against the background)',
            'last black pin: top-right corner (against the background)',
          ]
        : [
            'base corner front-left',
            'base corner front-right',
            'base corner back-right',
            'base corner back-left',
            'first white pin: top back-right corner',
            'last white pin: top back-left corner',
          ],
    checks: (s) => vChecks(plan, s.view, s.piece),
    windows: (s) =>
      wins
        .filter((w) => w.photo === s.view && w.piece === s.piece)
        .map((w) => ({
          id: w.id,
          kind: kindOf(w.feature),
          corners3d: w.corners3dMm,
        })),
  };
}

// ---- clicks file -----------------------------------------------------------------------------------------------

export const EXCLUSION_REASONS = [
  'glare',
  'dust or defect',
  'edge overlap',
  'other',
] as const;
export type ExclusionReason = (typeof EXCLUSION_REASONS)[number];

export interface Exclusion {
  id: string;
  reason: ExclusionReason;
  /** required text when the reason is "other" */
  text?: string;
}

export type PointStatus = 'snapped' | 'unsnapped' | 'manual';

export interface MarkedPoint {
  /** where the user clicked */
  raw: Pt;
  /** the point used (the snapped corner, else the click) */
  pt: Pt;
  status: PointStatus;
}

export interface ClicksFile {
  format: typeof CLICKS_FORMAT;
  version: 1;
  appVersion: string;
  plate: string;
  slot: string;
  /** click scheme of the points (absent in old exports: v1) */
  scheme?: ClickScheme;
  pieceId: string;
  piece: number;
  view: 'F' | 'T';
  image: { name: string; sha256: string; width: number; height: number };
  /** Fit points, in clickTargets order; world is the registered corner in plate mm. */
  points: {
    world: V3;
    raw: [number, number];
    px: [number, number];
    status: PointStatus;
  }[];
  /** Held-out check corners, not used in the fit. */
  checks: {
    world: V3;
    raw: [number, number];
    px: [number, number];
    status: PointStatus;
    errPx: number | null;
  }[];
  camera: { P: number[]; rmsPx: number; principal: [number, number] } | null;
  quality: {
    ok: boolean;
    fitRmsPx: number | null;
    checkErrPx: number[];
    problems: string[];
  };
  exclusions: Exclusion[];
}

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(h)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Principal point of the pinhole fit: the image centre, as in measureV3. */
/** Click noise in px by how the point was placed: a snapped corner about 0.3, an unsnapped or hand click about 1.5. */
export const clickSigma = (status: PointStatus): number =>
  status === 'snapped' ? 0.3 : 1.5;

/** The marked points as clicks with their sigma (for the camera-fit chi-square and the placement sigma). */
export function clicksOf(
  worlds: V3[],
  pts: (MarkedPoint | undefined)[],
): ClickPoint[] {
  return worlds.flatMap((world, i) =>
    pts[i]
      ? [{ world, px: pts[i]!.pt, sigma: clickSigma(pts[i]!.status) }]
      : [],
  );
}

export const principalOf = (w: number, h: number): Pt => ({
  x: w / 2,
  y: h / 2,
});

export function fitSlot(
  targets: V3[],
  pts: (MarkedPoint | undefined)[],
  image: { width: number; height: number },
): CameraModel | null {
  const clicks: ClickPoint[] = [];
  targets.forEach((world, i) => {
    const p = pts[i];
    if (p) clicks.push({ world, px: p.pt });
  });
  if (clicks.length < targets.length || clicks.length < 6) return null;
  try {
    return fitCamera(clicks, {
      principal: principalOf(image.width, image.height),
    });
  } catch {
    return null;
  }
}

export function buildClicksFile(a: {
  appVersion: string;
  plate: string;
  scheme?: ClickScheme;
  slot: Slot;
  image: ClicksFile['image'];
  targets: V3[];
  points: (MarkedPoint | undefined)[];
  checkWorlds: V3[];
  checks: (MarkedPoint | undefined)[];
  camera: CameraModel | null;
  exclusions: Exclusion[];
}): ClicksFile {
  const checkClicks = clicksOf(a.checkWorlds, a.checks);
  const prec = a.camera
    ? cameraPrecision(a.camera, checkClicks, clicksOf(a.targets, a.points))
    : null;
  const err = a.camera ? checkErrors(a.camera, checkClicks) : [];
  let k = 0;
  const num = (p: Pt): [number, number] => [+p.x.toFixed(3), +p.y.toFixed(3)];
  return {
    format: CLICKS_FORMAT,
    version: 1,
    appVersion: a.appVersion,
    plate: a.plate,
    scheme: a.scheme ?? 'v1',
    slot: a.slot.key,
    pieceId: a.slot.pieceId,
    piece: a.slot.piece,
    view: a.slot.view,
    image: a.image,
    points: a.targets.flatMap((world, i) =>
      a.points[i]
        ? [
            {
              world,
              raw: num(a.points[i]!.raw),
              px: num(a.points[i]!.pt),
              status: a.points[i]!.status,
            },
          ]
        : [],
    ),
    checks: a.checkWorlds.flatMap((world, i) =>
      a.checks[i]
        ? [
            {
              world,
              raw: num(a.checks[i]!.raw),
              px: num(a.checks[i]!.pt),
              status: a.checks[i]!.status,
              errPx: a.camera ? +err[k++].toFixed(3) : null,
            },
          ]
        : [],
    ),
    camera: a.camera
      ? {
          P: a.camera.P,
          rmsPx: a.camera.rmsPx,
          principal: [a.image.width / 2, a.image.height / 2],
        }
      : null,
    quality: {
      ok: !!prec?.ok,
      fitRmsPx: a.camera ? a.camera.rmsPx : null,
      checkErrPx: err.map((e) => +e.toFixed(3)),
      problems: prec ? prec.problems : ['camera not fitted yet'],
    },
    exclusions: a.exclusions,
  };
}

export function parseClicksFile(text: string): ClicksFile {
  const j = JSON.parse(text) as Partial<ClicksFile>;
  if (j.format !== CLICKS_FORMAT || j.version !== 1)
    throw new Error('This is not a v3 clicks file.');
  if (!Array.isArray(j.points) || !j.slot || !j.image)
    throw new Error('The clicks file is incomplete.');
  return j as ClicksFile;
}

/** The entry the measurement scripts take (plate_a_measure CLICKS): px of the fit points, plus exclusions. */
export function toMeasureEntry(f: ClicksFile, file?: string) {
  return {
    key: f.slot,
    file: file ?? f.image.name,
    view: f.view,
    piece: f.piece,
    scheme: f.scheme ?? 'v1',
    worlds: f.points.map((p) => p.world),
    clicks: f.points.map((p) => p.px),
    sigmas: f.points.map((p) => clickSigma(p.status)),
    exclusions: f.exclusions,
  };
}
