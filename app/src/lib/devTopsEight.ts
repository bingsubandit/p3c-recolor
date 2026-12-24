// What the 8-corner marking page shows (`?dev`, AMENDMENT4): the drawing of the piece with the corner to click, one plain
// sentence per corner, and after the eighth click the geometry check and the outlines. Geometry only: no pixel is read.
import type { MarkedPoint } from './calibration/v3/clicks';
import type { Pt } from './calibration/measure';
import type { LensWarp } from './calibration/raw/lens';
import type { FaceKind } from './calibration/tops/topsGeometry';
import { checkResection, VIEW_FACES } from './calibration/tops/topsReadout';
import {
  faceFromCamera,
  resect,
  resectionPoints,
  RESECTION_N,
} from './calibration/tops/topsResection';
import { projectCam } from './calibration/tops/topsSynth';
import {
  TOPS_GEOMETRY as geom,
  parseSlotKey,
  topsElements,
  topsViewCamera,
  type TopsElement,
} from './devTops';

export const DRAWING_W = 960,
  DRAWING_H = 720;

export interface DrawingFace {
  kind: TopsElement['kind'];
  face: FaceKind;
  quad: Pt[];
}
export interface Drawing {
  /** far to near: painting them in order hides what the camera cannot see */
  faces: DrawingFace[];
  /** the 8 corners, in click order */
  corners: Pt[];
  /** one plain sentence per corner */
  texts: string[];
}

const FACES: FaceKind[] = ['wall', 'slope20', 'top', 'slope45'];

const mean = (p: Pt[]): Pt => ({
  x: p.reduce((s, q) => s + q.x, 0) / p.length,
  y: p.reduce((s, q) => s + q.y, 0) / p.length,
});

/** The edge of the piece's side profile a corner lies on, from its height and distance behind the upright wall. */
function edgeName(behind: number, z: number): string {
  if (z < 2) return 'at the foot of the upright wall';
  if (z < 3) return 'at the foot of the back slope';
  if (z < 6) return 'at the top of the upright wall';
  return behind < 10
    ? 'on the edge of the flat top that is nearest the upright wall'
    : 'on the edge of the flat top that is farthest from the upright wall';
}

export function eightDrawing(slot: string): Drawing {
  const k = parseSlotKey(slot)!;
  const cam = topsViewCamera(geom, k.piece, k.view, DRAWING_W, DRAWING_H);
  const els = topsElements(geom, k.piece);
  const faces = els
    .flatMap((e) =>
      FACES.map((face) => {
        const c = e.faces[face].corners;
        const depth = c.reduce(
          (s, p) =>
            s + Math.hypot(...p.map((v, i) => v - cam.pos[i])) / c.length,
          0,
        );
        return {
          kind: e.kind,
          face,
          quad: c.map((p) => projectCam(cam, p)),
          depth,
        };
      }),
    )
    // corners run counterclockwise seen from outside: a clockwise image quad (y down) faces the camera
    .filter(({ quad }) => signedArea(quad) < 0)
    .sort((a, b) => b.depth - a.depth)
    .map(({ kind, face, quad }) => ({ kind, face, quad }));
  const points = resectionPoints(geom, slot);
  const corners = points.map((p) => projectCam(cam, p.world));
  // blocks and strips are numbered from the left of the drawing
  const centre = (e: TopsElement) =>
    mean(e.faces.top.corners.map((c) => projectCam(cam, c))).x;
  const texts = points.map((p, i) => {
    const e = els.find((x) => x.id === p.element)!;
    const same = els
      .filter((x) => x.kind === e.kind)
      .sort((a, b) => centre(a) - centre(b));
    const noun =
      e.kind === 'unit'
        ? 'coloured block'
        : e.kind === 'W'
          ? 'wide white strip'
          : 'narrow black strip';
    const side = corners[i].x < centre(e) ? 'left' : 'right';
    const front = e.faces.wall.corners[0][1];
    return `The ${side} corner of ${noun} ${same.indexOf(e) + 1} of ${same.length} (counted from the left), ${edgeName(p.world[1] - front, p.world[2])}.`;
  });
  return { faces, corners, texts };
}

function signedArea(q: Pt[]): number {
  return q.reduce((s, p, i) => {
    const n = q[(i + 1) % q.length];
    return s + p.x * n.y - n.x * p.y;
  }, 0);
}

export interface EightResult {
  pass: boolean;
  /** every face of the photo's view for every element of the piece, projected by the fitted camera (image px) */
  outlines: Pt[][];
}

/** null until all 8 corners are placed. The clicks are rounded as the exported file holds them. */
export function eightResult(
  slot: string,
  points: (MarkedPoint | undefined)[],
  image: { width: number; height: number } | undefined,
  lens?: LensWarp,
): EightResult | null {
  const k = parseSlotKey(slot);
  const want = k ? resectionPoints(geom, slot) : [];
  if (!k || !image || want.some((_, i) => !points[i])) return null;
  const round = (v: number) => +v.toFixed(3);
  try {
    const r = resect(
      k.piece,
      want.slice(0, RESECTION_N).map((p, i) => ({
        world: p.world,
        px: { x: round(points[i]!.raw.x), y: round(points[i]!.raw.y) },
      })),
      image,
      lens,
    );
    const outlines = topsElements(geom, k.piece).flatMap((e) =>
      VIEW_FACES[k.view].flatMap((face) => {
        const f = faceFromCamera(r, e.faces[face]);
        return f ? [[...f.mean]] : [];
      }),
    );
    return { pass: checkResection(geom, k.view, r).pass, outlines };
  } catch {
    return { pass: false, outlines: [] };
  }
}
