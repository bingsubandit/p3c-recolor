// Click plan and click file of the v3 photo marker: which photo slots a plate has (one per piece and view), the
// registered corners to click (clickTargets) and the two held-out check corners per slot, the windows to draw, and
// the exported clicks JSON that the measurement scripts take as their click source.
import { checkErrors, fitCamera } from './camera';
import { clickTargets, layoutBoxes } from './layout';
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

export const CLICKS_FORMAT = 'p3c-v3-clicks';

export type WindowKind =
  'skin' | 'wall' | 'roof' | 'top' | 'pin' | 'wedge' | 'tile' | 'paper';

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
  name: string;
  slots: Slot[];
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
 * on the ridge, these are 4 mm behind it). The wedge piece has no spare corner defined yet: it returns none.
 */
export function checkTargets(
  plan: PlateV3Plan,
  view: 'F' | 'T',
  piece: number,
): V3[] {
  const pc = plan.pieces[piece];
  if (pc.kind === 'wedge') return [];
  const g = plan.geometry;
  if (view === 'F')
    return [
      [pc.base.x0, pc.base.y0, 1],
      [pc.base.x1, pc.base.y0, 1],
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

export function platePrimeDescriptor(plan: PlateV3Plan): PlateDescriptor {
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
    name: "Plate v3 A'",
    slots,
    targets: (s) => clickTargets(plan, s.view, s.piece),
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
          : T_LABELS,
    checks: (s) => checkTargets(plan, s.view, s.piece),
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
    targetLabels: () => [],
    checks: () => [],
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
  paper?: [number, number][];
}

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(h)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Principal point of the pinhole fit: the image centre, as in measureV3. */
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
  slot: Slot;
  image: ClicksFile['image'];
  targets: V3[];
  points: (MarkedPoint | undefined)[];
  checkWorlds: V3[];
  checks: (MarkedPoint | undefined)[];
  camera: CameraModel | null;
  exclusions: Exclusion[];
  paper?: Pt[];
}): ClicksFile {
  const checkClicks = a.checkWorlds.flatMap((world, i) =>
    a.checks[i] ? [{ world, px: a.checks[i]!.pt }] : [],
  );
  const prec = a.camera ? cameraPrecision(a.camera, checkClicks) : null;
  const err = a.camera ? checkErrors(a.camera, checkClicks) : [];
  let k = 0;
  const num = (p: Pt): [number, number] => [+p.x.toFixed(3), +p.y.toFixed(3)];
  return {
    format: CLICKS_FORMAT,
    version: 1,
    appVersion: a.appVersion,
    plate: a.plate,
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
    ...(a.paper?.length ? { paper: a.paper.map(num) } : {}),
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
    clicks: f.points.map((p) => p.px),
    ...(f.paper ? { paper: f.paper } : {}),
    exclusions: f.exclusions,
  };
}
