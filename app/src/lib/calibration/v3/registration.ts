// Registration acceptance of a plate v3 photo (set N Amendment 5, guards G1 to G3; G4 and G5 are window statistics,
// see windowGuards). A photo's registration is accepted only if the weighted camera fit is consistent with the click
// noise (G1), the held-out checks agree with the fit beyond what the fit's own uncertainty explains and are visible
// (G2), and every window lies inside its own part by more than the position error of its corners (G3). Geometry only:
// no pixel of the photo is read here.
import type { Pt } from '../measure';
import {
  GUARD_CHI2_P,
  GUARD_ALPHA,
  chi2Upper,
  containment,
  containmentZ,
  insetPx,
  invert,
  maxSemiAxis,
  propagate2,
  type Containment,
} from '../guards';
import {
  DEFAULT_CLICK_SIGMA,
  cameraCentre,
  decomposePinhole,
  fitCamera,
  pinholeP,
  project,
  projectQuad,
  rotateRows,
  type V,
} from './camera';
import { BASE_Z, ROOF_RUN, layoutBoxes } from './layout';
import { coreHalves, pinPlace, piecePins } from './pins';
import { wedgeY0 } from './wedge';
import type {
  CameraModel,
  ClickPoint,
  FeatureBox,
  PlateV3Plan,
  V3,
} from './types';

type Quad = [V3, V3, V3, V3];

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

// ---- the plate model (for the visibility ray test) --------------------------------------------------------------

export type Plane = { n: V3; d: number };
const plane = (n: V3, d: number): Plane => ({ n, d });

/** A convex solid as half-spaces n . x <= d. */
function boxPlanes(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
): Plane[] {
  return [
    plane([1, 0, 0], x1),
    plane([-1, 0, 0], -x0),
    plane([0, 1, 0], y1),
    plane([0, -1, 0], -y0),
    plane([0, 0, 1], z1),
    plane([0, 0, -1], -z0),
  ];
}

/**
 * Solids of the piece that can hide a point from the camera: the base slab, and for a row piece every unit and pin
 * (a prism along x of the profile wall zRF high with the 45 degree roof over ROOF_RUN, then the flat top, ud deep;
 * pins carry the unit's outer profile), for the wedge piece every tile. Convex pieces, so the ray test is exact.
 */
export function plateSolids(plan: PlateV3Plan, piece: number): Plane[][] {
  const g = plan.geometry;
  const pc = plan.pieces[piece];
  const out: Plane[][] = [
    boxPlanes(
      pc.base.x0,
      pc.base.x1,
      pc.base.y0,
      pc.base.y1,
      0,
      pc.kind === 'row' ? BASE_Z : g.sbase,
    ),
  ];
  if (pc.kind === 'wedge') {
    for (const grp of plan.wedge) {
      const y0 = wedgeY0(plan, grp.row);
      grp.tiles.forEach((th, ti) => {
        const a = grp.x0 + ti * g.tile;
        out.push(
          boxPlanes(a, a + g.tile, y0, y0 + g.sd, g.sbase, g.sbase + th),
        );
      });
    }
    return out;
  }
  const prism = (x0: number, x1: number, y: number): Plane[] => {
    const s = (g.zTop - g.zRF) / ROOF_RUN;
    return [
      ...boxPlanes(x0, x1, y, y + g.ud, BASE_Z, g.zTop),
      // below the roof plane z - zRF <= s (y - y0): (-s) y + z <= zRF - s y0
      plane([0, -s, 1], g.zRF - s * y),
    ];
  };
  for (const i of pc.units) {
    const u = plan.units[i];
    out.push(prism(u.x0, u.x0 + g.uw, u.y0));
  }
  for (const k of piecePins(plan, piece)) {
    const p = pinPlace(plan, k);
    out.push(prism(p.x0, p.x0 + p.w, p.y0));
  }
  return out;
}

/**
 * True when the segment from `from` to `to` crosses a solid before reaching `to` (Cyrus-Beck clipping of the segment by
 * the half-spaces). The last EPS_MM of the segment is not tested, so the surface the point lies on does not hide it.
 */
export function hidden(solids: Plane[][], from: V3, to: V3): boolean {
  /** 0.01 mm: a quarter of the finest printed layer (0.04 mm); the point's own surface lies within it. */
  const EPS_MM = 0.01;
  const dir: V3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const len = Math.hypot(...dir);
  const tMax = 1 - EPS_MM / len;
  for (const planes of solids) {
    let t0 = 0,
      t1 = tMax;
    let empty = false;
    for (const { n, d } of planes) {
      const den = n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2];
      const num = d - (n[0] * from[0] + n[1] * from[1] + n[2] * from[2]);
      if (Math.abs(den) < 1e-12) {
        if (num < 0) {
          empty = true;
          break;
        }
        continue;
      }
      const t = num / den;
      if (den < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
      if (t0 > t1) {
        empty = true;
        break;
      }
    }
    if (!empty && t0 < t1) return true;
  }
  return false;
}

/**
 * Longest stretch (mm) of the segment from `from` to `to` that lies inside one solid (Cyrus-Beck clipping, as `hidden`
 * but over the whole segment and returning the length). 0 for a segment that touches a solid only at its end point.
 * Edge registration (Amendment 6(b)2) calls a sample point visible when this is at most `EDGE_VISIBLE_MM`.
 */
export function chordMm(solids: Plane[][], from: V3, to: V3): number {
  const dir: V3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const len = Math.hypot(...dir);
  let best = 0;
  for (const planes of solids) {
    let t0 = 0,
      t1 = 1;
    let empty = false;
    for (const { n, d } of planes) {
      const den = n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2];
      const num = d - (n[0] * from[0] + n[1] * from[1] + n[2] * from[2]);
      if (Math.abs(den) < 1e-12) {
        if (num < 0) {
          empty = true;
          break;
        }
        continue;
      }
      const t = num / den;
      if (den < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
      if (t0 > t1) {
        empty = true;
        break;
      }
    }
    if (!empty && t1 > t0) best = Math.max(best, (t1 - t0) * len);
  }
  return best;
}

/** Half the default layer height (0.2 mm): a chord shorter than this is inside the printed tolerance of the line of sight. */
export const EDGE_VISIBLE_MM = 0.1;

export type PlateSolid = Plane[];

// ---- parts of the windows -----------------------------------------------------------------------------------------

const vert = (
  x0: number,
  x1: number,
  y: number,
  z0: number,
  z1: number,
): Quad => [
  [x0, y, z0],
  [x1, y, z0],
  [x1, y, z1],
  [x0, y, z1],
];
const flat = (
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z: number,
): Quad => [
  [x0, y0, z],
  [x1, y0, z],
  [x1, y1, z],
  [x0, y1, z],
];

/** The whole face a window belongs to (its "own part") as a quad in plate mm: the patch of a unit or pin the window samples. */
export function partOf(plan: PlateV3Plan, f: FeatureBox): Quad {
  const g = plan.geometry;
  const k = f.unit ?? 0;
  const isPin = f.feature.startsWith('pin');
  const pl = isPin ? pinPlace(plan, k) : undefined;
  const u = isPin || f.feature === 'base' ? undefined : plan.units[k];
  const x0 = pl ? pl.x0 : u?.x0;
  const x1 = pl ? pl.x0 + pl.w : u ? u.x0 + g.uw : undefined;
  const y = pl ? pl.y0 : u?.y0;
  switch (f.feature) {
    case 'wall':
    case 'pinMid':
      return vert(x0!, x1!, y!, g.zW1, g.zRF);
    case 'pinLow':
      return vert(x0!, x1!, y!, g.zK0, g.zK1);
    case 'skinK':
    case 'skinW': {
      const h = coreHalves(plan, k);
      const [a, b] = f.feature === 'skinK' ? h.K : h.W;
      return vert(a, b, y!, g.zK0, g.zK1);
    }
    case 'roofF':
    case 'roofT':
    case 'pinRoofF':
    case 'pinRoofT':
      return [
        [x0!, y!, g.zRF],
        [x1!, y!, g.zRF],
        [x1!, y! + ROOF_RUN, g.zTop],
        [x0!, y! + ROOF_RUN, g.zTop],
      ];
    case 'top':
    case 'pinTop':
      return flat(x0!, x1!, y! + ROOF_RUN, y! + g.ud, g.zTop);
    case 'wedgeK':
    case 'wedgeW': {
      const grp = plan.wedge[f.group!];
      const y0 = wedgeY0(plan, grp.row);
      const edge = y0 + g.sd / 2;
      const a = grp.x0 + f.tile! * g.tile;
      const z = g.sbase + grp.tiles[f.tile!];
      return f.feature === 'wedgeK'
        ? flat(a, a + g.tile, y0, edge, z)
        : flat(a, a + g.tile, edge, y0 + g.sd, z);
    }
    case 'base': {
      // the black base in front of the units: from the base's front edge to the unit fronts
      const pc = plan.pieces[f.piece ?? 0];
      return flat(
        pc.base.x0,
        pc.base.x1,
        pc.base.y0,
        plan.units[pc.units[0]].y0,
        BASE_Z,
      );
    }
    default:
      throw new Error('no part for ' + f.feature);
  }
}

// ---- the three registration guards -----------------------------------------------------------------------------

export interface G1Result {
  chi2: number;
  dof: number;
  /** chi2_0.99(dof) */
  limit: number;
  pass: boolean;
}
export interface G2Check {
  index: number;
  /** held-out residual (px), observed minus predicted */
  err: [number, number];
  /** Mahalanobis z^2 and its limit */
  z2: number;
  limit: number;
  visible: boolean;
  pass: boolean;
}
export interface G3Window extends Containment {
  id: string;
  feature: string;
}
export interface RegistrationReport {
  /**
   * G1, G2 and G3 of every window pass: the app's rule (a calibration photo needs all its windows). Set N's stage 3B
   * scoring does not use it: see `registered`.
   */
  accepted: boolean;
  /**
   * The photo is registered: G1 and G2 pass (per photo). G3 is applied per cell, each window on its own
   * (`g3.windows[i].pass`; set N Amendment 8 (5a), prereg section 4: a window that fails G3 is a FAILED cell, the photo
   * stays).
   */
  registered: boolean;
  camera: CameraModel;
  g1: G1Result;
  g2: { checks: G2Check[]; pass: boolean };
  g3: {
    z: number;
    nWindows: number;
    windows: G3Window[];
    pass: boolean;
    scale: number;
  };
  /** what failed, in plain words */
  reasons: string[];
}

/**
 * G1, G2 and G3 of one photo. `clicks` are the fit points, `checks` the held-out corners (each with its sigma), `camera`
 * the weighted pinhole fit of `clicks` (fitCamera with the principal point), `view` and `piece` the photo.
 *
 * G1: chi2 = sum |e_i|^2 / sigma_i^2 <= chi2_0.99(2n - 7): the residuals are no larger than the click noise explains.
 * G2: for each check, z^2 = e^T (J Sigma J^T + sigma_c^2 I)^-1 e with Sigma the fit's covariance (cameraUncertainty)
 * and sigma_c the check's click sigma, at most the chi2_2 quantile at 0.05 / (number of checks) (Bonferroni; exact:
 * -2 ln p). A check the camera cannot see (ray test against plateSolids) is invalid, not passed; at least one valid
 * check is required.
 * G3: for each window of the photo (layoutBoxes: every scored and reference window), the smallest distance of a
 * window corner inside its own part (px) at least z u + 2 px; u is the largest 1-sigma semi-axis of the corners'
 * position error, Sigma scaled by max(1, chi2 / dof) (a fit that is worse than its click sigmas claim has them too
 * small by about the square root of that ratio); z from containmentZ(N).
 */
export function checkRegistration(
  plan: PlateV3Plan,
  a: {
    view: 'F' | 'T';
    piece: number;
    clicks: ClickPoint[];
    checks: ClickPoint[];
    camera: CameraModel;
  },
  /**
   * Edge registration (edgeRegister.ts, Amendment 6(b)8): the camera's covariance and the adequacy test come from the
   * edge fit instead of the clicks. `uncertainty.chi2 / dof` is the scale of G3, `g1` replaces the click G1.
   */
  edge?: { uncertainty: CameraUncertainty; g1: G1Result },
): RegistrationReport {
  const cam = a.camera;
  const reasons: string[] = [];
  const unc = edge ? edge.uncertainty : cameraUncertainty(cam, a.clicks);
  const dof = unc.dof;
  const g1: G1Result = edge
    ? edge.g1
    : {
        chi2: unc.chi2,
        dof,
        limit: dof >= 1 ? chi2Upper(dof, GUARD_CHI2_P) : 0,
        pass: dof >= 1 && unc.chi2 <= chi2Upper(dof, GUARD_CHI2_P),
      };
  if (edge && !g1.pass)
    reasons.push(
      `the plate's edges disagree with the fitted camera beyond their location noise and the print tolerance (chi-square ${g1.chi2.toFixed(1)}, limit ${g1.limit.toFixed(1)} on ${g1.dof} degrees of freedom, or too few edges)`,
    );
  else if (!g1.pass)
    reasons.push(
      dof < 1
        ? 'too few corners clicked to test the camera fit'
        : `the clicked corners disagree with the plate geometry beyond their click precision (chi-square ${g1.chi2.toFixed(1)}, limit ${g1.limit.toFixed(1)} on ${dof} degrees of freedom)`,
    );

  // G2
  const solids = plateSolids(plan, a.piece);
  const centre = cameraCentre(cam);
  const p2 = GUARD_ALPHA / Math.max(1, a.checks.length);
  const lim2 = -2 * Math.log(p2);
  const checks: G2Check[] = a.checks.map((c, index) => {
    const q = project(cam, c.world);
    const e: [number, number] = [c.px.x - q.x, c.px.y - q.y];
    const J = unc.jacobian(c.world);
    const C = propagate2(J, unc.sigma);
    const s2 = (c.sigma ?? DEFAULT_CLICK_SIGMA) ** 2;
    C[0][0] += s2;
    C[1][1] += s2;
    const Ci = invert(C)!;
    const z2 =
      e[0] * (Ci[0][0] * e[0] + Ci[0][1] * e[1]) +
      e[1] * (Ci[1][0] * e[0] + Ci[1][1] * e[1]);
    const visible = !hidden(solids, centre, c.world);
    return {
      index,
      err: e,
      z2,
      limit: lim2,
      visible,
      pass: visible && z2 <= lim2,
    };
  });
  checks.forEach((c) => {
    if (!c.visible)
      reasons.push(
        `check corner ${c.index + 1} is hidden from the camera by the model itself; pick a corner that is visible`,
      );
    else if (!c.pass)
      reasons.push(
        `check corner ${c.index + 1} lands off by ${Math.hypot(...c.err).toFixed(1)} px, more than the fit and click precision explain (z^2 ${c.z2.toFixed(1)}, limit ${c.limit.toFixed(1)})`,
      );
  });
  const g2pass = checks.length > 0 && checks.every((c) => c.pass);
  if (!checks.length) reasons.push('no held-out check corner was clicked');

  // G3
  const feats = layoutBoxes(plan, a.view, cam, a.piece);
  const scale = Math.max(1, unc.chi2 / Math.max(1, dof));
  const z = containmentZ(feats.length);
  const windows: G3Window[] = feats.map((f) => {
    const win = projectQuad(cam, f.corners3d);
    const part = projectQuad(cam, partOf(plan, f));
    let inset = Infinity,
      u = 0;
    f.corners3d.forEach((X, i) => {
      inset = Math.min(inset, insetPx(part, win[i]));
      const C = propagate2(unc.jacobian(X), unc.sigma);
      u = Math.max(u, maxSemiAxis(C.map((r) => r.map((v) => v * scale))));
    });
    return { id: f.id, feature: f.feature, ...containment(inset, u, z) };
  });
  const bad = windows.filter((w) => !w.pass);
  const g3pass = bad.length === 0;
  if (!g3pass) {
    const worst = bad.reduce((m, w) =>
      w.inset - w.need < m.inset - m.need ? w : m,
    );
    reasons.push(
      `${bad.length} of ${windows.length} sample windows are not safely inside their patch (worst ${worst.id}: ${worst.inset.toFixed(1)} px inside, ${worst.need.toFixed(1)} px needed)`,
    );
  }
  return {
    accepted: g1.pass && g2pass && g3pass,
    registered: g1.pass && g2pass,
    camera: cam,
    g1,
    g2: { checks, pass: g2pass },
    g3: { z, nWindows: feats.length, windows, pass: g3pass, scale },
    reasons,
  };
}

/** Fit the weighted pinhole camera from the clicks and run the registration guards. */
export function registerPhoto(
  plan: PlateV3Plan,
  a: {
    view: 'F' | 'T';
    piece: number;
    clicks: ClickPoint[];
    checks: ClickPoint[];
    principal: Pt;
  },
): RegistrationReport {
  const camera = fitCamera(a.clicks, { principal: a.principal });
  return checkRegistration(plan, { ...a, camera });
}
