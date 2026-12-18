// The camera angles of set N stage 3B (Amendment 8 (5c)): PSI_F, the elevation of the F photos, and PSI_T, the tilt of the
// T photos, computed deterministically from the cameras stored in accepted_photos.json (the output of
// setn_register.sim.ts). The score sim writes them into its result and setn_s3b_predict.sim.ts takes them through
// ACCEPTED_PHOTOS=<accepted_photos.json> (the PSI_F / PSI_T variables set by hand stay for experiments; both at once is an error).
//
// The rule (no choice involved):
//  1. For one accepted photo of piece p, the elevation e (degrees) of the camera centre above the horizontal, measured
//     in the cross-section plane (y, z) from the framed target of the piece (`pieceFrame`): e = atan2(C_z - T_z, T_y - C_y).
//     Out-of-plane yaw is ignored, as in the observation builder (`observations.ts`, header).
//  2. F photo: psi = e (camera elevation). T photo: psi = 90 - e (tilt from vertical toward the front).
//  3. A view's psi is the median over its accepted photos, rounded to 0.1 degree (the figure that names the predictions
//     file, `predictions_psiF<a>_psiT<b>.json`); a view with no accepted photo has psi 0 (the nominal camera).
import { cameraCentre } from '../src/lib/calibration/v3/camera';
import { pieceFrame, cmykwPlan } from '../src/lib/calibration/v3/synth';
import type { CameraModel, PlateV3Plan } from '../src/lib/calibration/v3/types';

export interface AcceptedCamera {
  view: 'F' | 'T';
  piece: number;
  camera: CameraModel;
}
export interface Psi {
  psiF: number;
  psiT: number;
}

/** Elevation (degrees) of the camera centre above the horizontal in the (y, z) plane, seen from the piece's framed target. */
export function elevationDeg(plan: PlateV3Plan, c: AcceptedCamera): number {
  const C = cameraCentre(c.camera);
  const T = pieceFrame(plan, c.view, c.piece).target;
  return (Math.atan2(C[2] - T[2], T[1] - C[1]) * 180) / Math.PI;
}

/** psi of one photo: the elevation for F, the tilt from vertical for T. */
export const psiOfPhoto = (plan: PlateV3Plan, c: AcceptedCamera): number => {
  const e = elevationDeg(plan, c);
  return c.view === 'F' ? e : 90 - e;
};

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const round1 = (v: number) => Math.round(v * 10) / 10;

/** PSI_F and PSI_T from the accepted photos (the rule in the header). */
export function psiFromCameras(
  cams: AcceptedCamera[],
  plan: PlateV3Plan = cmykwPlan(),
): Psi {
  const of = (view: 'F' | 'T') => {
    const v = cams
      .filter((c) => c.view === view)
      .map((c) => psiOfPhoto(plan, c));
    return v.length ? round1(median(v)) + 0 : 0;
  };
  return { psiF: of('F'), psiT: of('T') };
}

/** The same from the parsed accepted_photos.json. */
export const psiFromAcceptedList = (list: {
  photos: AcceptedCamera[];
}): Psi => psiFromCameras(list.photos);
