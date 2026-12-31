// The uncertainty of a weighted camera fit of a plate or print photo: the covariance of the camera parameters from
// the click noise. Geometry only: no pixel of the photo is read here.
import { invert } from '../guards';
import {
  DEFAULT_CLICK_SIGMA,
  decomposePinhole,
  pinholeP,
  project,
  rotateRows,
  type V,
} from './camera';
import type { CameraModel, ClickPoint, V3 } from './types';

/** Parameters of the pinhole fit: focal length, rotation vector, translation (camera.ts fitPinhole). */
export const N_PARAMS = 7;

// ---- the camera's covariance --------------------------------------------------------------------------------

export interface CameraUncertainty {
  /** camera of parameter vector u (dimensionless: the perturbation of parameter k is STEP[k] u[k]) */
  at(u: number[]): CameraModel;
  /** 2 x 7 Jacobian (px per unit of u) of the projection of a plate point at the fitted camera */
  jacobian(X: V3): number[][];
  /** covariance of u, (J^T W J)^-1 (before any scaling by chi2 / dof) */
  sigma: number[][];
  /** weighted residual sum of squares and degrees of freedom */
  chi2: number;
  dof: number;
}

/**
 * Covariance of the fitted camera from its Jacobian at the solution: Sigma = (J^T W J)^-1 with W = diag(1 / sigma_i^2)
 * (the Gauss-Newton / Cramer-Rao covariance of the weighted least-squares fit of camera.ts). The parameters are
 * scaled by typical step sizes so that J^T W J is well conditioned: a relative 1e-3 of the focal length, 1e-4 rad,
 * and 1e-4 of the distance for the translation (each moves a point by a fraction of a pixel to a few pixels; the
 * central difference error is then below 1e-5 px). The principal point is the fit's (cam.principal).
 */
export function cameraUncertainty(
  cam: CameraModel,
  clicks: ClickPoint[],
): CameraUncertainty {
  const { at, jacobian } = cameraParametrisation(cam);
  const H = Array.from({ length: N_PARAMS }, () =>
    new Array<number>(N_PARAMS).fill(0),
  );
  let chi2 = 0;
  for (const c of clicks) {
    const sg = c.sigma ?? DEFAULT_CLICK_SIGMA;
    const J = jacobian(c.world);
    for (let a = 0; a < N_PARAMS; a++)
      for (let b = 0; b < N_PARAMS; b++)
        H[a][b] += (J[0][a] * J[0][b] + J[1][a] * J[1][b]) / (sg * sg);
    const q = project(cam, c.world);
    chi2 += ((q.x - c.px.x) ** 2 + (q.y - c.px.y) ** 2) / (sg * sg);
  }
  const sigma = invert(H);
  if (!sigma)
    throw new Error('The camera fit is degenerate (singular Jacobian).');
  return {
    at,
    jacobian,
    sigma,
    chi2,
    dof: 2 * clicks.length - N_PARAMS,
  };
}

/**
 * The 7-parameter pinhole parametrisation of a fitted camera, without any observations: `at(u)` the camera of the
 * dimensionless parameter vector u (the perturbation of parameter k is STEP[k] u[k]), `jacobian(X)` the 2 x 7 Jacobian
 * of the projection of a plate point. `steps` are the STEP values (f in px, rotation in rad, translation in mm).
 * The steps are typical sizes that keep J^T W J well conditioned: a relative 1e-3 of the focal length, 1e-4 rad, and
 * 1e-4 of the distance for the translation (each moves a point by a fraction of a pixel to a few pixels; the central
 * difference error is then below 1e-5 px). The principal point is the fit's (cam.principal).
 */
export function cameraParametrisation(cam: CameraModel): {
  at(u: number[]): CameraModel;
  jacobian(X: V3): number[][];
  steps: number[];
  focal: number;
  dist: number;
} {
  if (!cam.principal)
    throw new Error('The guards need the pinhole fit (camera.principal).');
  const { f, R, t } = decomposePinhole(cam.P, cam.principal);
  const dist = Math.hypot(...t);
  const STEP = [
    1e-3 * f,
    1e-4,
    1e-4,
    1e-4,
    1e-4 * dist,
    1e-4 * dist,
    1e-4 * dist,
  ];
  const at = (u: number[]): CameraModel => ({
    kind: 'dlt',
    P: pinholeP(
      cam.principal!,
      f + STEP[0] * u[0],
      rotateRows(R, [STEP[1] * u[1], STEP[2] * u[2], STEP[3] * u[3]]),
      [
        t[0] + STEP[4] * u[4],
        t[1] + STEP[5] * u[5],
        t[2] + STEP[6] * u[6],
      ] as V,
    ),
    rmsPx: 0,
    principal: cam.principal,
    ...(cam.lens ? { lens: cam.lens } : {}),
  });
  const e = (k: number, s: number) =>
    Array.from({ length: N_PARAMS }, (_, j) => (j === k ? s : 0));
  const cams = Array.from({ length: N_PARAMS }, (_, k) => ({
    p: at(e(k, 1)),
    m: at(e(k, -1)),
  }));
  const jacobian = (X: V3): number[][] => {
    const rows = [[], []] as number[][];
    for (const { p, m } of cams) {
      const a = project(p, X),
        b = project(m, X);
      rows[0].push((a.x - b.x) / 2);
      rows[1].push((a.y - b.y) / 2);
    }
    return rows;
  };
  return { at, jacobian, steps: STEP, focal: f, dist };
}
