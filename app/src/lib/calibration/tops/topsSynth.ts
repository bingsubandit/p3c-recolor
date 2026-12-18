// Synthetic renders of the tops print for tests: a pinhole camera, flat-coloured faces painted through each face's own
// homography, with a per-capture light gain and a little pixel noise. Test support only.
import type { RGB } from '../../color';
import type { ImageLike, Pt } from '../measure';
import { cardHomography } from '../cardMeasure';
import type { FaceClicks } from './topsReadout';
import type { FaceGeom, FaceKind, TopsGeometry, V3 } from './topsGeometry';

export interface Cam {
  pos: V3;
  /** rows of the world-to-camera rotation (x right, y down, z forward) */
  R: [V3, V3, V3];
  f: number;
  cx: number;
  cy: number;
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: V3): V3 => {
  const n = Math.hypot(...a);
  return [a[0] / n, a[1] / n, a[2] / n];
};

export function lookAt(
  pos: V3,
  target: V3,
  up: V3,
  f: number,
  w: number,
  h: number,
): Cam {
  const z = unit(sub(target, pos));
  const x = unit(cross(z, up));
  const y = cross(z, x);
  return { pos, R: [x, y, z], f, cx: w / 2, cy: h / 2 };
}

export function projectCam(c: Cam, p: V3): Pt {
  const d = sub(p, c.pos);
  const x = dot(c.R[0], d),
    y = dot(c.R[1], d),
    z = dot(c.R[2], d);
  return { x: c.cx + (c.f * x) / z, y: c.cy + (c.f * y) / z };
}

/** The 3D point of a face at in-plane (u, v) mm (bilinear in the corner quad, exact for a planar rectangle). */
export function facePoint(f: FaceGeom, u: number, v: number): V3 {
  const [p00, p10, , p01] = f.corners;
  const a = u / f.uLen,
    b = v / f.vLen;
  return [0, 1, 2].map(
    (i) => p00[i] + a * (p10[i] - p00[i]) + b * (p01[i] - p00[i]),
  ) as V3;
}

export function faceCornersPx(c: Cam, f: FaceGeom): Pt[] {
  return f.corners.map((p) => projectCam(c, p));
}

/** Two click sets with independent noise (px) around the true corners. */
export function clickFace(
  c: Cam,
  f: FaceGeom,
  rnd: () => number,
  sigma: number,
  shiftRepeat = 0,
): FaceClicks {
  const tru = faceCornersPx(c, f);
  const g = () => {
    const u = Math.max(1e-12, rnd());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
  };
  const mk = (s: number) =>
    tru.map((p) => ({
      x: p.x + sigma * g() + s,
      y: p.y + sigma * g(),
    })) as FaceClicks['first'];
  return { first: mk(0), repeat: mk(shiftRepeat) };
}

export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Paint {
  /** colour of the face at (u, v) in linear light before the gain; undefined: not painted */
  colour: (
    element: string,
    face: FaceKind,
    u: number,
    v: number,
    f: FaceGeom,
  ) => RGB | undefined;
}

/** Render the listed faces (element, face) into a linear float image. Light gain is applied to every pixel. */
export function render(
  geom: TopsGeometry,
  cam: Cam,
  w: number,
  h: number,
  faces: FaceKind[],
  paint: Paint,
  gain: number,
  rnd: () => number,
  noise = 0.002,
  background = 0.1,
): ImageLike {
  const f32 = new Float32Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    f32[4 * i] = f32[4 * i + 1] = f32[4 * i + 2] = background * gain;
    f32[4 * i + 3] = 1;
  }
  const els = [
    ...geom.units.map((u) => ({ id: u.id, faces: u.faces })),
    ...geom.pins.map((p) => ({ id: p.id, faces: p.faces })),
  ];
  for (const e of els)
    for (const kind of faces) {
      const face = e.faces[kind];
      const px = faceCornersPx(cam, face);
      const H = cardHomography(face.uLen, face.vLen, px as never);
      if (!H) continue;
      const M = [H[0], H[1], H[2], H[3], H[4], H[5], H[6], H[7], 1];
      const det =
        M[0] * (M[4] * M[8] - M[5] * M[7]) -
        M[1] * (M[3] * M[8] - M[5] * M[6]) +
        M[2] * (M[3] * M[7] - M[4] * M[6]);
      const inv = [
        (M[4] * M[8] - M[5] * M[7]) / det,
        (M[2] * M[7] - M[1] * M[8]) / det,
        (M[1] * M[5] - M[2] * M[4]) / det,
        (M[5] * M[6] - M[3] * M[8]) / det,
        (M[0] * M[8] - M[2] * M[6]) / det,
        (M[2] * M[3] - M[0] * M[5]) / det,
        (M[3] * M[7] - M[4] * M[6]) / det,
        (M[1] * M[6] - M[0] * M[7]) / det,
        (M[0] * M[4] - M[1] * M[3]) / det,
      ];
      const x0 = Math.max(0, Math.floor(Math.min(...px.map((p) => p.x)))),
        x1 = Math.min(w - 1, Math.ceil(Math.max(...px.map((p) => p.x)))),
        y0 = Math.max(0, Math.floor(Math.min(...px.map((p) => p.y)))),
        y1 = Math.min(h - 1, Math.ceil(Math.max(...px.map((p) => p.y))));
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const X = x + 0.5,
            Y = y + 0.5;
          const d = inv[6] * X + inv[7] * Y + inv[8];
          const u = (inv[0] * X + inv[1] * Y + inv[2]) / d,
            v = (inv[3] * X + inv[4] * Y + inv[5]) / d;
          if (u < 0 || v < 0 || u > face.uLen || v > face.vLen) continue;
          const c = paint.colour(e.id, kind, u, v, face);
          if (!c) continue;
          const k = 4 * (y * w + x);
          for (let ch = 0; ch < 3; ch++)
            f32[k + ch] = c[ch] * gain * (1 + noise * (rnd() - 0.5) * 3.46);
        }
    }
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h * 4; i++)
    data[i] = i % 4 === 3 ? 255 : 255 * Math.min(1, f32[i]) ** (1 / 2.2);
  return { width: w, height: h, data, linear: true, dataF32: f32 };
}
