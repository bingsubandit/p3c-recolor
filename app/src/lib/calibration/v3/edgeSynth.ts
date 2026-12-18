// Synthetic renders for the edge registration tests: a flat grey per solid face of the plate model (plateSolids), seen
// through a known pinhole camera, drawn with a ray caster (nearest face per sub-pixel), blurred by 1 px and noised.
// No colour model: the grey of a face is any function of (solid, plane), so a test can permute them.
import { blur } from '../cardDetect';
import type { ImageLike } from '../measure';
import { cameraCentre, decomposePinhole } from './camera';
import type { PlateSolid } from './registration';
import { solidVertices } from './edgeRegister';
import { project } from './camera';
import type { CameraModel, V3 } from './types';

/** Seeded generator (mulberry32) and a normal deviate, so the tests are deterministic. */
export function seeded(seed: number): { u: () => number; n: () => number } {
  let a = seed >>> 0;
  const u = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    u,
    n: () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()),
  };
}

export interface FaceMap {
  /** solid index and plane index of the nearest face per sub-pixel; -1 background */
  solid: Int16Array;
  plane: Int16Array;
  width: number;
  height: number;
  ss: number;
}

/** Nearest solid face per sub-pixel (ss x ss per pixel). */
export function faceMap(
  solids: PlateSolid[],
  cam: CameraModel,
  width: number,
  height: number,
  ss = 2,
): FaceMap {
  const W = width * ss,
    H = height * ss;
  const solid = new Int16Array(W * H).fill(-1);
  const plane = new Int16Array(W * H).fill(-1);
  const zbuf = new Float64Array(W * H).fill(Infinity);
  const C = cameraCentre(cam);
  const pp = cam.principal!;
  const { f, R } = decomposePinhole(cam.P, pp);
  // camera-frame ray (x - cx, y - cy, f) rotated into the plate frame: rows of R are the camera axes
  solids.forEach((planes, si) => {
    const vs = solidVertices(planes).map((v) => project(cam, v.x));
    const x0 = Math.max(0, Math.floor(Math.min(...vs.map((v) => v.x))) - 1);
    const x1 = Math.min(
      width - 1,
      Math.ceil(Math.max(...vs.map((v) => v.x))) + 1,
    );
    const y0 = Math.max(0, Math.floor(Math.min(...vs.map((v) => v.y))) - 1);
    const y1 = Math.min(
      height - 1,
      Math.ceil(Math.max(...vs.map((v) => v.y))) + 1,
    );
    for (let sy = y0 * ss; sy < (y1 + 1) * ss; sy++)
      for (let sx = x0 * ss; sx < (x1 + 1) * ss; sx++) {
        const px = (sx + 0.5) / ss,
          py = (sy + 0.5) / ss;
        const cx = (px - pp.x) / f,
          cy = (py - pp.y) / f;
        const dir: V3 = [0, 1, 2].map(
          (q) => R[0][q] * cx + R[1][q] * cy + R[2][q],
        ) as V3;
        let t0 = 0,
          t1 = Infinity,
          enter = -1;
        let empty = false;
        for (let k = 0; k < planes.length; k++) {
          const { n, d } = planes[k];
          const den = n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2];
          const num = d - (n[0] * C[0] + n[1] * C[1] + n[2] * C[2]);
          if (Math.abs(den) < 1e-14) {
            if (num < 0) {
              empty = true;
              break;
            }
            continue;
          }
          const t = num / den;
          if (den < 0) {
            if (t > t0) {
              t0 = t;
              enter = k;
            }
          } else t1 = Math.min(t1, t);
          if (t0 > t1) {
            empty = true;
            break;
          }
        }
        if (empty || enter < 0 || t0 <= 0) continue;
        const i = sy * W + sx;
        if (t0 < zbuf[i]) {
          zbuf[i] = t0;
          solid[i] = si;
          plane[i] = enter;
        }
      }
  });
  return { solid, plane, width, height, ss };
}

/**
 * Grey image of a face map: `grey(solid, plane)` per face (0..255), `bg` for the background, the sub-pixels averaged,
 * blurred once (the optical blur, binomial sigma 1 px) and normal noise `sigma` added per pixel and channel.
 */
export function renderFaces(
  fm: FaceMap,
  grey: (solid: number, plane: number) => number,
  o: { bg?: number; sigma?: number; rng?: () => number } = {},
): ImageLike {
  const { width: w, height: h, ss } = fm;
  const W = w * ss;
  const d = new Float32Array(w * h);
  const bg = o.bg ?? 205;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let j = 0; j < ss; j++)
        for (let i = 0; i < ss; i++) {
          const k = (y * ss + j) * W + x * ss + i;
          s += fm.solid[k] < 0 ? bg : grey(fm.solid[k], fm.plane[k]);
        }
      d[y * w + x] = s / (ss * ss);
    }
  const b = blur({ w, h, d });
  const data = new Float32Array(w * h * 4);
  const sg = o.sigma ?? 0;
  const gauss = o.rng ?? (() => 0);
  for (let i = 0; i < w * h; i++) {
    for (let c = 0; c < 3; c++) data[i * 4 + c] = b.d[i] + sg * gauss();
    data[i * 4 + 3] = 255;
  }
  return { width: w, height: h, data };
}

/** A deterministic grey in [40, 200] per face, spread so that adjacent faces differ (a hash of solid and plane). */
export const hashGrey = (solid: number, plane: number, salt = 0): number => {
  let x = (solid * 7919 + plane * 104729 + salt * 15485863) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
  return 40 + ((x >>> 8) % 1600) / 10;
};
