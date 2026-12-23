// `?dev` marking task for the stage 3B tops print (project/test-prints/s3b-tops/READOUT-FREEZE.md, "Registration"):
// "click each measured face's 4 corners, twice". The faces, their corner order and their world positions are the
// frozen topsGeometry.json, nothing is defined here. One slot per piece and view (overhead: flat top and 20 degree
// face; frontal: wall; perp45: 45 degree face). Pass 1 clicks every face of the slot, pass 2 clicks them all again.
//
// The exported file is the marker's clicks file (p3c-v3-clicks): `points` hold the world corner of every click. The
// scorer (tops/topsScore.ts) matches each click to its element, face and corner by that world position and reads the
// first occurrence as the first click and the second as the repeat. It takes the click as placed (`raw`), not the
// snapped corner: two snaps of one corner would agree to the pixel and hide the click noise the guard G3 measures.
import type { PlateDescriptor, Slot } from './calibration/v3/clicks';
import type { V3 } from './calibration/v3/types';
import geomJson from './calibration/tops/topsGeometry.json';
import {
  type FaceKind,
  type TopsGeometry,
} from './calibration/tops/topsGeometry';
import { VIEW_FACES, type ViewId } from './calibration/tops/topsReadout';
import {
  RESECTION_SCHEME,
  resectionPoints,
} from './calibration/tops/topsResection';
import { lookAt, type Cam } from './calibration/tops/topsSynth';

export const TOPS_GEOMETRY = geomJson as unknown as TopsGeometry;
export const TOPS_VIEWS: ViewId[] = ['overhead', 'frontal', 'perp45'];
export const TOPS_PLATE_NAME = 'Stage 3B tops print';
export const TOPS_PASSES = 2;

export const slotKey = (piece: number, view: ViewId) => `P${piece}_${view}`;
export function parseSlotKey(
  key: string,
): { piece: number; view: ViewId } | null {
  const m = /^P(\d+)_(overhead|frontal|perp45)$/.exec(key);
  return m ? { piece: Number(m[1]), view: m[2] as ViewId } : null;
}

export interface TopsElement {
  id: string;
  /** 'unit' or a pin material */
  kind: 'unit' | 'K' | 'W';
  label?: string;
  faces: TopsGeometry['units'][number]['faces'];
  x0: number;
}

/** Every unit and pin of one piece, left to right as seen from the front (increasing x). */
export function topsElements(geom: TopsGeometry, piece: number): TopsElement[] {
  return [
    ...geom.units
      .filter((u) => u.piece === piece)
      .map((u) => ({
        id: u.id,
        kind: 'unit' as const,
        label: u.label,
        faces: u.faces,
        x0: u.faces.wall.corners[0][0],
      })),
    ...geom.pins
      .filter((p) => p.piece === piece)
      .map((p) => ({
        id: p.id,
        kind: p.material,
        faces: p.faces,
        x0: p.faces.wall.corners[0][0],
      })),
  ].sort((a, b) => a.x0 - b.x0);
}

export interface TopsStep {
  pass: number;
  element: string;
  face: FaceKind;
  /** 0..3, the face's corner order (topsGeometry.ts FaceGeom) */
  corner: number;
  world: V3;
}

/** The clicks of one slot in order: pass, face kind, element left to right, corner. */
export function topsSteps(
  geom: TopsGeometry,
  piece: number,
  view: ViewId,
): TopsStep[] {
  const els = topsElements(geom, piece);
  const out: TopsStep[] = [];
  for (let pass = 1; pass <= TOPS_PASSES; pass++)
    for (const face of VIEW_FACES[view])
      for (const e of els)
        for (let corner = 0; corner < 4; corner++)
          out.push({
            pass,
            element: e.id,
            face,
            corner,
            world: e.faces[face].corners[corner],
          });
  return out;
}

/** AMENDMENT4: the 8 corners of one slot, clicked once. */
export function resectionSteps(
  geom: TopsGeometry,
  piece: number,
  view: ViewId,
): TopsStep[] {
  return resectionPoints(geom, slotKey(piece, view)).map((p) => ({
    pass: 1,
    element: p.element,
    face: p.face,
    corner: p.corner,
    world: p.world,
  }));
}

export const TOPS_PIECES = (geom: TopsGeometry = TOPS_GEOMETRY): number[] =>
  [...new Set([...geom.units, ...geom.pins].map((e) => e.piece))].sort(
    (a, b) => a - b,
  );

// ---- instruction text ----------------------------------------------------------------------------------------------

const FACE_NAME: Record<FaceKind, string> = {
  wall: 'front wall (the tall vertical face at the front, 4 mm high)',
  slope20: '20 degree roof (the gentle slope above the wall)',
  top: 'flat top (the level face behind the 20 degree roof)',
  slope45: '45 degree back face (the steep slope at the back)',
};
/** What each of the four corners is, in the face's own words (left and right as seen from the front of the print). */
const CORNER_WORDS: Record<FaceKind, string[]> = {
  wall: [
    'bottom-left: where the wall meets the base, at its left end',
    'bottom-right: where the wall meets the base, at its right end',
    'top-right: where the wall meets the 20 degree roof, at its right end',
    'top-left: where the wall meets the 20 degree roof, at its left end',
  ],
  slope20: [
    'lower-left: the roof edge next to the wall, at its left end',
    'lower-right: the roof edge next to the wall, at its right end',
    'upper-right: the roof edge next to the flat top, at its right end',
    'upper-left: the roof edge next to the flat top, at its left end',
  ],
  top: [
    'front-left: the flat top edge next to the 20 degree roof, at its left end',
    'front-right: the flat top edge next to the 20 degree roof, at its right end',
    'back-right: the flat top edge next to the 45 degree face, at its right end',
    'back-left: the flat top edge next to the 45 degree face, at its left end',
  ],
  slope45: [
    'upper-left: the edge next to the flat top, at its left end',
    'upper-right: the edge next to the flat top, at its right end',
    'lower-right: the bottom edge of the slope, at its right end',
    'lower-left: the bottom edge of the slope, at its left end',
  ],
};
const VIEW_NOTE: Record<ViewId, string> = {
  overhead:
    'Left and right are as seen from the front of the print (the wall side). With the wall side at the bottom of the photo they are the same on the photo.',
  frontal: 'Left and right are as in the photo.',
  perp45:
    'Left and right are as seen from the FRONT of the print. This photo is taken from behind, so the left end appears on the RIGHT of the photo.',
};
export const topsViewNote = (view: ViewId) => VIEW_NOTE[view];

export function elementName(
  geom: TopsGeometry,
  piece: number,
  id: string,
): string {
  const els = topsElements(geom, piece);
  const i = els.findIndex((e) => e.id === id);
  const e = els[i];
  const nth = `number ${i + 1} from the left of ${els.length}`;
  if (e.kind === 'unit') return `unit ${e.label} (${nth})`;
  return `${e.kind === 'K' ? 'narrow black' : 'wide white'} reference pin ${id} (${nth})`;
}

/** One instruction sentence per click. */
export function topsStepText(
  geom: TopsGeometry,
  piece: number,
  s: TopsStep,
): string {
  return (
    `Round ${s.pass} of ${TOPS_PASSES}. ${FACE_NAME[s.face].charAt(0).toUpperCase()}${FACE_NAME[s.face].slice(1)} of ${elementName(geom, piece, s.element)}: ` +
    `corner ${s.corner + 1} of 4, the ${CORNER_WORDS[s.face][s.corner]}.` +
    (s.pass > 1
      ? ' Click it again on the photo, as exactly as you can, without looking at your first click.'
      : '')
  );
}

export function topsDescriptor(
  geom: TopsGeometry = TOPS_GEOMETRY,
  /** 8 corners once (AMENDMENT4); false: every face corner, twice */
  eight = false,
): PlateDescriptor {
  const slots: Slot[] = TOPS_PIECES(geom).flatMap((piece) =>
    TOPS_VIEWS.map((view) => ({
      key: slotKey(piece, view),
      pieceId: `P${piece}`,
      piece,
      view: view === 'overhead' ? ('T' as const) : ('F' as const),
    })),
  );
  const stepsOf = (s: Slot) => {
    const k = parseSlotKey(s.key);
    if (!k) return [];
    return (eight ? resectionSteps : topsSteps)(geom, k.piece, k.view);
  };
  return {
    id: 'TOPS',
    name: TOPS_PLATE_NAME,
    ...(eight ? { scheme: RESECTION_SCHEME } : {}),
    slots,
    targets: (s) => stepsOf(s).map((x) => x.world),
    targetLabels: (s) => {
      const k = parseSlotKey(s.key)!;
      return stepsOf(s).map((x) => topsStepText(geom, k.piece, x));
    },
    checks: () => [],
    windows: () => [],
  };
}

// ---- the camera of the example image ----------------------------------------------------------------------------

/** Extent of one piece's faces in world mm. */
function pieceBox(geom: TopsGeometry, piece: number) {
  const lo: V3 = [Infinity, Infinity, Infinity],
    hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const e of topsElements(geom, piece))
    for (const f of Object.values(e.faces))
      for (const c of f.corners)
        for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k], c[k]);
          hi[k] = Math.max(hi[k], c[k]);
        }
  return { lo, hi };
}

/**
 * A camera of one view of a piece: overhead looks down from in front of the wall (wall side at the bottom of the
 * image), frontal looks at the wall from the front, perp45 looks along the normal of the 45 degree face from behind.
 * The piece fills about 90 % of the image width.
 */
export function topsViewCamera(
  geom: TopsGeometry,
  piece: number,
  view: ViewId,
  w: number,
  h: number,
): Cam {
  const { lo, hi } = pieceBox(geom, piece);
  const c: V3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const width = hi[0] - lo[0];
  const f = 0.9 * w; // focal length in px
  const dist = (f * width) / (0.9 * w);
  if (view === 'overhead')
    return lookAt(
      [c[0], c[1] - dist * 0.12, c[2] + dist],
      c,
      [0, 1, 0],
      f,
      w,
      h,
    );
  if (view === 'frontal')
    return lookAt([c[0], lo[1] - dist, c[2]], c, [0, 0, 1], f, w, h);
  const s = Math.SQRT1_2;
  return lookAt(
    [c[0], c[1] + dist * s, c[2] + dist * s],
    c,
    [0, 0, 1],
    f,
    w,
    h,
  );
}
