// Stage 3B tops print: camera resection from 8 clicked corners per photo (READOUT-FREEZE.md, AMENDMENT4). The pinhole
// camera is fitted to the clicks and every face's corners are the projections of the frozen geometry. The position
// uncertainty of a window corner comes from the fit's residuals instead of from a repeated click.
import { cardHomography, type Corners } from '../cardMeasure';
import { maxSemiAxis, propagate2 } from '../guards';
import type { Pt } from '../measure';
import type { LensWarp } from '../raw/lens';
import { fitCamera, project } from '../v3/camera';
import { cameraUncertainty, type CameraUncertainty } from '../v3/registration';
import type { CameraModel } from '../v3/types';
import type { FaceKind, FaceGeom, TopsGeometry, V3 } from './topsGeometry';
import type { FaceFit } from './topsReadout';

/** `scheme` of a clicks file made this way; a file without it is the registered one (every corner, twice). */
export const RESECTION_SCHEME = 'resection8';
// The camera has 7 unknowns, so N points leave 2N - 7 degrees of freedom. The repeated click it replaces estimates the
// noise from 8 differences; 2N - 7 >= 8 gives N = 8.
export const RESECTION_N = 8;

type PointRef = [element: string, face: FaceKind, corner: number];

/**
 * The 8 corners per slot, in click order. G-optimal at the nominal camera (smallest worst-case camera error at any window
 * corner) among visible corners of units and W pins; the K pins are black on the black base.
 */
export const RESECTION_POINTS: Record<string, PointRef[]> = {
  P1_overhead: [
    ['P1U1', 'slope45', 3],
    ['P1U1', 'top', 3],
    ['P1U1', 'wall', 3],
    ['P1U2', 'top', 0],
    ['P1U3', 'top', 1],
    ['P1U4', 'top', 2],
    ['P1U4', 'slope45', 2],
    ['P1U4', 'wall', 2],
  ],
  P1_frontal: [
    ['P1U1', 'wall', 0],
    ['P1U1', 'top', 0],
    ['P1U1', 'wall', 2],
    ['P1W1', 'wall', 3],
    ['P1W3', 'wall', 2],
    ['P1U4', 'wall', 3],
    ['P1U4', 'wall', 1],
    ['P1U4', 'top', 1],
  ],
  P1_perp45: [
    ['P1U1', 'top', 0],
    ['P1U1', 'slope45', 3],
    ['P1U1', 'top', 2],
    ['P1W1', 'top', 3],
    ['P1W3', 'top', 2],
    ['P1U4', 'top', 3],
    ['P1U4', 'slope45', 2],
    ['P1U4', 'top', 1],
  ],
  P2_overhead: [
    ['P2U1', 'wall', 3],
    ['P2U1', 'top', 0],
    ['P2U1', 'top', 3],
    ['P2U1', 'slope45', 3],
    ['P2U2', 'top', 1],
    ['P2U3', 'top', 0],
    ['P2W3', 'wall', 2],
    ['P2W3', 'top', 2],
  ],
  P2_frontal: [
    ['P2U1', 'wall', 0],
    ['P2U1', 'wall', 3],
    ['P2U1', 'top', 0],
    ['P2W1', 'wall', 1],
    ['P2U2', 'wall', 2],
    ['P2U3', 'wall', 1],
    ['P2W3', 'wall', 1],
    ['P2W3', 'top', 1],
  ],
  P2_perp45: [
    ['P2U1', 'top', 0],
    ['P2U1', 'top', 3],
    ['P2U1', 'slope45', 3],
    ['P2W1', 'slope45', 2],
    ['P2U3', 'top', 3],
    ['P2U3', 'slope45', 2],
    ['P2W3', 'top', 1],
    ['P2W3', 'slope45', 2],
  ],
};

export interface ResectionPoint {
  element: string;
  face: FaceKind;
  corner: number;
  world: V3;
}

export function resectionPoints(
  geom: TopsGeometry,
  slot: string,
): ResectionPoint[] {
  const refs = RESECTION_POINTS[slot];
  if (!refs) throw new Error(`no resection points for slot "${slot}"`);
  const els = [...geom.units, ...geom.pins];
  return refs.map(([element, face, corner]) => ({
    element,
    face,
    corner,
    world: els.find((e) => e.id === element)!.faces[face].corners[corner],
  }));
}

export interface Resection {
  piece: number;
  camera: CameraModel;
  uncertainty: CameraUncertainty;
  /** residual standard deviation per axis (px): s^2 = chi2 / (2N - 7) */
  s: number;
}

/** True when the points do not span three dimensions (the scatter matrix is singular to rounding). */
function coplanar(pts: V3[]): boolean {
  const mean = [0, 1, 2].map(
    (k) => pts.reduce((s, p) => s + p[k], 0) / pts.length,
  );
  const S = [0, 1, 2].map((i) =>
    [0, 1, 2].map((j) =>
      pts.reduce((s, p) => s + (p[i] - mean[i]) * (p[j] - mean[j]), 0),
    ),
  );
  const det =
    S[0][0] * (S[1][1] * S[2][2] - S[1][2] * S[2][1]) -
    S[0][1] * (S[1][0] * S[2][2] - S[1][2] * S[2][0]) +
    S[0][2] * (S[1][0] * S[2][1] - S[1][1] * S[2][0]);
  const trace = S[0][0] + S[1][1] + S[2][2];
  return !(det > 1e-9 * (trace / 3) ** 3);
}

/**
 * Fit the camera of one photo to the clicks of one piece: square pixels, principal point at the image centre, the DNG's
 * lens warp applied when there is one. Throws on fewer than 8 points or points in one plane.
 */
export function resect(
  piece: number,
  points: { world: V3; px: Pt }[],
  image: { width: number; height: number },
  lens?: LensWarp,
): Resection {
  if (points.length < RESECTION_N)
    throw new Error(`camera resection needs ${RESECTION_N} clicked corners`);
  if (coplanar(points.map((p) => p.world)))
    throw new Error('the clicked corners lie in one plane');
  const camera = fitCamera(points, {
    principal: { x: image.width / 2, y: image.height / 2 },
    lens,
  });
  const uncertainty = cameraUncertainty(camera, points);
  return {
    piece,
    camera,
    uncertainty,
    s: Math.sqrt(uncertainty.chi2 / uncertainty.dof),
  };
}

/** The face as the camera sees it: its projected corners and their homography. */
export function faceFromCamera(r: Resection, face: FaceGeom): FaceFit | null {
  const mean = face.corners.map((c) => project(r.camera, c)) as Corners;
  if (mean.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y)))
    return null;
  const H = cardHomography(face.uLen, face.vLen, mean);
  return H
    ? { uLen: face.uLen, vLen: face.vLen, H, mean, sigmaMean: r.s }
    : null;
}

/** Largest semi-axis of J C J^T at the face point (u, v): the camera's position error per unit of click noise. */
export function cameraSemiAxis(
  r: Resection,
  face: FaceGeom,
  u: number,
  v: number,
): number {
  const [p00, p10, , p01] = face.corners;
  const X = [0, 1, 2].map(
    (i) =>
      p00[i] +
      (u / face.uLen) * (p10[i] - p00[i]) +
      (v / face.vLen) * (p01[i] - p00[i]),
  ) as V3;
  return maxSemiAxis(
    propagate2(r.uncertainty.jacobian(X), r.uncertainty.sigma),
  );
}

/**
 * `u` of a window: the largest semi-axis of s^2 (I + J C J^T) over its corners. The identity counts the whole residual
 * as a possible local print error at the corner, on top of the error of the camera itself.
 */
export function resectionU(
  r: Resection,
  face: FaceGeom,
  w: { u0: number; u1: number; v0: number; v1: number },
): number {
  const k = Math.max(
    ...[
      [w.u0, w.v0],
      [w.u1, w.v0],
      [w.u1, w.v1],
      [w.u0, w.v1],
    ].map(([u, v]) => cameraSemiAxis(r, face, u, v)),
  );
  return r.s * Math.hypot(1, k);
}
