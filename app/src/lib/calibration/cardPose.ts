// The calibration card as a solid seen by a pinhole camera: its pose (6 numbers) and the lens (focal length and
// principal point, each held by a Gaussian prior: the photo's EXIF tag and the picture's centre). Card coordinates, mm:
// u along the face, v down it, w into the wall (away from a camera that sees the face). A pose vector is [rotation
// vector (3), translation (3), ln f, cx, cy] with f and the principal point (cx, cy) in pixels of the full photo;
// X_camera = R [u, v, w] + t.
import { CARD } from './cardGeometry';

/** The lens as far as the photo tells it, and the picture it made. */
export interface Lens {
  /** prior mean of each lens parameter (ln f, cx, cy; px of the full photo) and its standard deviation */
  mean: [number, number, number];
  sigma: [number, number, number];
}

/** diagonal of the 36 x 24 mm frame that FocalLengthIn35mmFilm refers to */
const FRAME_DIAGONAL_MM = Math.hypot(36, 24);
/**
 * Stated assumptions about the focal length. With the tag: 10 % (a phone's tag is the rounded value at infinity; the
 * first development photos, taken close up, fitted 7 % longer). Without it: a phone's main camera, 26 mm, and 50 %,
 * which takes in a 16 mm wide angle and a 50 mm tele within about one and a half standard deviations.
 */
const SIGMA_TAGGED = 0.1;
const SIGMA_UNTAGGED = 0.5;
const MAIN_CAMERA_MM = 26;
/**
 * Stated assumption: the principal point lies within 15 % of the long side from the picture's centre (one standard
 * deviation). As taken it is at the centre; a photo cropped to one side moves it, and the fit follows where the
 * picture's perspective shows that.
 */
const SIGMA_PRINCIPAL_POINT = 0.15;

export function lensOf(width: number, height: number, f35?: number): Lens {
  const f =
    ((f35 ?? MAIN_CAMERA_MM) / FRAME_DIAGONAL_MM) * Math.hypot(width, height);
  const pp = SIGMA_PRINCIPAL_POINT * Math.max(width, height);
  return {
    mean: [Math.log(f), width / 2, height / 2],
    sigma: [f35 ? SIGMA_TAGGED : SIGMA_UNTAGGED, pp, pp],
  };
}

export const POSE_PARAMS = 9;
/** The first of the lens's parameters in a pose vector. */
export const LENS_AT = 6;
/** Steps of the numeric derivatives: radians, mm, ln px, px. */
export const POSE_STEPS = [1e-4, 1e-4, 1e-4, 0.02, 0.02, 0.02, 1e-4, 0.5, 0.5];

type Mat3 = number[];

/** Rotation matrix (row major) of a rotation vector (Rodrigues). */
function rotation(x: number, y: number, z: number): Mat3 {
  const a = Math.hypot(x, y, z);
  if (a < 1e-12) return [1, -z, y, z, 1, -x, -y, x, 1];
  const c = Math.cos(a),
    s = Math.sin(a),
    i = x / a,
    j = y / a,
    k = z / a,
    d = 1 - c;
  return [
    c + i * i * d,
    i * j * d - k * s,
    i * k * d + j * s,
    j * i * d + k * s,
    c + j * j * d,
    j * k * d - i * s,
    k * i * d - j * s,
    k * j * d + i * s,
    c + k * k * d,
  ];
}

/** Rotation vector of a rotation matrix, by way of its unit quaternion (Shepperd: no singular angle). */
function rotationVector(R: Mat3): [number, number, number] {
  const tr = R[0] + R[4] + R[8];
  const big = [tr, R[0], R[4], R[8]];
  const m = big.indexOf(Math.max(...big));
  let w: number, x: number, y: number, z: number;
  if (m === 0) {
    w = Math.sqrt(1 + tr) / 2;
    x = (R[7] - R[5]) / (4 * w);
    y = (R[2] - R[6]) / (4 * w);
    z = (R[3] - R[1]) / (4 * w);
  } else if (m === 1) {
    x = Math.sqrt(1 + 2 * R[0] - tr) / 2;
    w = (R[7] - R[5]) / (4 * x);
    y = (R[1] + R[3]) / (4 * x);
    z = (R[2] + R[6]) / (4 * x);
  } else if (m === 2) {
    y = Math.sqrt(1 + 2 * R[4] - tr) / 2;
    w = (R[2] - R[6]) / (4 * y);
    x = (R[1] + R[3]) / (4 * y);
    z = (R[5] + R[7]) / (4 * y);
  } else {
    z = Math.sqrt(1 + 2 * R[8] - tr) / 2;
    w = (R[3] - R[1]) / (4 * z);
    x = (R[2] + R[6]) / (4 * z);
    y = (R[5] + R[7]) / (4 * z);
  }
  if (w < 0) [w, x, y, z] = [-w, -x, -y, -z];
  const s = Math.hypot(x, y, z);
  const a = s < 1e-12 ? 2 : (2 * Math.atan2(s, w)) / s;
  return [x * a, y * a, z * a];
}

/**
 * The homography of the card's face (mm to pixels of the picture scaled by `k`, h33 = 1) under a pose; null when the
 * card's origin is not in front of the camera.
 */
export function poseHomography(p: number[], k = 1): number[] | null {
  const R = rotation(p[0], p[1], p[2]);
  const [tx, ty, tz] = [p[3], p[4], p[5]];
  if (!(tz > 0)) return null;
  const f = Math.exp(p[6]) * k,
    cx = p[7] * k,
    cy = p[8] * k;
  return [
    f * R[0] + cx * R[6],
    f * R[1] + cx * R[7],
    f * tx + cx * tz,
    f * R[3] + cy * R[6],
    f * R[4] + cy * R[7],
    f * ty + cy * tz,
    R[6],
    R[7],
  ].map((v) => v / tz);
}

/** A point of the solid (card mm) in the picture scaled by `k`; undefined behind the camera. */
export function posePoint(
  p: number[],
  k: number,
): (u: number, v: number, w: number) => { x: number; y: number } | undefined {
  const R = rotation(p[0], p[1], p[2]);
  const f = Math.exp(p[6]) * k;
  return (u, v, w) => {
    const [x, y, z] = [0, 1, 2].map(
      (i) => R[3 * i] * u + R[3 * i + 1] * v + R[3 * i + 2] * w + p[3 + i],
    );
    return z > 0
      ? { x: (f * x) / z + p[7] * k, y: (f * y) / z + p[8] * k }
      : undefined;
  };
}

/** The camera's centre in card mm. */
export function cameraCentre(p: number[]): [number, number, number] {
  const R = rotation(p[0], p[1], p[2]);
  return [0, 1, 2].map(
    (i) => -(R[i] * p[3] + R[3 + i] * p[4] + R[6 + i] * p[5]),
  ) as [number, number, number];
}

/** The pose shifted `du` mm along the face. */
export function shiftPose(p: number[], du: number): number[] {
  const R = rotation(p[0], p[1], p[2]);
  const out = p.slice();
  for (let i = 0; i < 3; i++) out[3 + i] += R[3 * i] * du;
  return out;
}

/** The pose of the same rectangle turned by half a turn in its own plane: the same outline, the foot at its other end. */
export function turnPose(p: number[], width: number, height: number): number[] {
  const R = rotation(p[0], p[1], p[2]);
  const T = R.map((x, i) => (i % 3 === 2 ? x : -x));
  const t = [0, 1, 2].map(
    (i) => p[3 + i] + R[3 * i] * width + R[3 * i + 1] * height,
  );
  return [...rotationVector(T), ...t, ...p.slice(LENS_AT)];
}

/**
 * First estimate of the pose from the face's homography (pixels of the full photo) with the lens at its prior's mean:
 * the decomposition of K^-1 H (Zhang 2000), its two rotation columns made orthonormal symmetrically.
 */
export function poseFromHomography(H: number[], lens: Lens): number[] | null {
  const [lnF, cx, cy] = lens.mean;
  const f = Math.exp(lnF);
  const col = (a: number, b: number, c: number) => [
    (a - cx * c) / f,
    (b - cy * c) / f,
    c,
  ];
  const m = [col(H[0], H[3], H[6]), col(H[1], H[4], H[7]), col(H[2], H[5], 1)];
  const norm = (v: number[]) => {
    const n = Math.hypot(v[0], v[1], v[2]);
    return v.map((x) => x / n);
  };
  const scale =
    2 / (Math.hypot(...(m[0] as [number])) + Math.hypot(...(m[1] as [number])));
  if (!Number.isFinite(scale)) return null;
  const a = norm(m[0]),
    b = norm(m[1]);
  const s = norm(a.map((x, i) => x + b[i])),
    d = norm(a.map((x, i) => x - b[i]));
  const r1 = s.map((x, i) => (x + d[i]) * Math.SQRT1_2),
    r2 = s.map((x, i) => (x - d[i]) * Math.SQRT1_2);
  const r3 = [
    r1[1] * r2[2] - r1[2] * r2[1],
    r1[2] * r2[0] - r1[0] * r2[2],
    r1[0] * r2[1] - r1[1] * r2[0],
  ];
  const R = [0, 1, 2].flatMap((i) => [r1[i], r2[i], r3[i]]);
  const t = m[2].map((x) => x * scale);
  return [...rotationVector(R), ...t, ...lens.mean];
}

/** Standard normal distribution function (Abramowitz and Stegun 26.2.17, error below 8e-8). */
function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const tail =
    (Math.exp(-(z * z) / 2) / Math.sqrt(2 * Math.PI)) *
    t *
    (0.31938153 +
      t *
        (-0.356563782 +
          t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? 1 - tail : tail;
}

/**
 * How far the camera is above the surface the card stands on, mm: its foot's underside is `footThickness` below the
 * face. Negative: the pose is one no camera can have.
 */
export function cameraMargin(p: number[], height: number): number {
  const R = rotation(p[0], p[1], p[2]);
  return height + CARD.footThickness + R[1] * p[3] + R[4] * p[4] + R[7] * p[5];
}

/**
 * Log probability that the camera is above the surface the card stands on, which it must be: the card stands on its
 * foot, whose underside is `footThickness` below the face. The margin is linearised in the pose (`cov`, the fit's
 * covariance, which carries the lens's uncertainty).
 */
export function logCameraAbove(
  p: number[],
  cov: number[][] | undefined,
  height: number,
): number {
  const margin = (q: number[]) => cameraMargin(q, height);
  if (!cov) return Math.log(0.5);
  const m = margin(p);
  const J = p.map((_, j) => {
    const q = p.slice();
    q[j] += POSE_STEPS[j];
    return (margin(q) - m) / POSE_STEPS[j];
  });
  let v = 0;
  for (let i = 0; i < J.length; i++)
    for (let j = 0; j < J.length; j++) v += J[i] * cov[i][j] * J[j];
  return Math.log(
    Math.max(1e-300, normalCdf(m / Math.sqrt(Math.max(v, 1e-12)))),
  );
}
