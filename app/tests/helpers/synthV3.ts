// Synthetic v3 photo renderer (WS6). Renders the F and T photos of a v3 plate from known per-surface linear
// colours through a pinhole camera, with the usual photographic damage as options: lighting gradient, vertical
// light fall-off, specular glare, per-photo gain / offset / gamma, blur, noise, 8-bit quantisation and JPEG.
//
// It builds on the WS3 stopgap scene (src/lib/calibration/v3/synth.ts: regions, lookAt, clicks), which stays in
// place for the WS3 tests, and adds the per-pixel world position, so lighting and glare act in plate
// coordinates. Colours come from a callback (see synthV3Truth.ts for truth colours from a predictor).
import jpeg from 'jpeg-js';
import { linearToSrgb, type RGB } from '../../src/lib/color';
import type { ImageLike } from '../../src/lib/calibration/measure';
import { project } from '../../src/lib/calibration/v3/camera';
import {
  exactClicks,
  lookAt,
  pieceFrame,
  regions,
  type Region,
} from '../../src/lib/calibration/v3/synth';
import type {
  CameraModel,
  ClickPoint,
  PlateV3Plan,
  V3,
} from '../../src/lib/calibration/v3/types';

export { cmykwPlan } from '../../src/lib/calibration/v3/synth';

/** Where the camera is. F defaults to 15 degrees above the front, T to straight above. */
export interface CameraSpec {
  /** Degrees above the plate (F 15, T 90). */
  elevationDeg?: number;
  /** Degrees of rotation about the vertical axis (F only matters). */
  yawDeg?: number;
  /** Focal length, px (default 4000). */
  f?: number;
  width?: number;
  height?: number;
}

export interface RenderOpts {
  camera?: CameraSpec;
  /** Image width, px (default 2400; height is 3/4 of it unless camera.height is given). */
  width?: number;
  /** Illumination multiplier at the left and right image edge, linearly interpolated (default [1, 1]). */
  gradient?: [number, number];
  /** Fractional change of the illumination per mm of height above z = 6 (default 0). */
  vertical?: number;
  /** A specular stripe across 20 % of the depth of the surface `feature` (a surface id), adding `amount` linear. */
  glare?: { feature: string; amount: number }[];
  /** Tone curve exponent applied to the linear value before sRGB encoding (default 1; ignored for raw). */
  gamma?: number;
  /** Per channel gain and offset (linear, before the tone curve). */
  gain?: RGB;
  offset?: RGB;
  /** Gaussian blur sigma, px. */
  blur?: number;
  /** Noise: sd relative to the signal (floor 0.02 of full scale), linear. */
  noise?: number;
  seed?: number;
  /** Linear 8-bit-scaled output for RAW photos: no sRGB encoding, gamma ignored. */
  raw?: boolean;
  /** Round to 8-bit integers (default: keep floats, so noise-free renders read back exactly). */
  quantize?: boolean;
  /** Piece the photo shows (index into plan.pieces, default 0: piece A). */
  piece?: number;
  /** Colour of the paper around the plate (linear grey, default 0.68). */
  paper?: number;
  /** Gaussian noise (px sd) added to the returned clicks. */
  clickNoisePx?: number;
}

export interface Rendered {
  image: ImageLike;
  clicks: ClickPoint[];
  camera: CameraModel;
  width: number;
  height: number;
}

/** A pinhole camera for a photo of the plan, framed as sceneCamera does (row fills 95 % of the width). */
export function cameraFor(
  plan: PlateV3Plan,
  photo: 'F' | 'T',
  c: CameraSpec = {},
  defaultWidth = 2400,
  piece = 0,
): { cam: CameraModel; width: number; height: number } {
  const width = c.width ?? defaultWidth;
  const height = c.height ?? Math.round((width * 3) / 4);
  const f = c.f ?? 4000 * (width / 2400);
  const { len, target } = pieceFrame(plan, photo, piece);
  const dist = (len * f) / (width * 0.95);
  const el = ((c.elevationDeg ?? (photo === 'F' ? 15 : 90)) * Math.PI) / 180;
  const yaw = ((c.yawDeg ?? 0) * Math.PI) / 180;
  const pos: V3 = [
    target[0] + dist * Math.cos(el) * Math.sin(yaw),
    target[1] - dist * Math.cos(el) * Math.cos(yaw),
    target[2] + dist * Math.sin(el),
  ];
  const up: V3 = el > 1.55 ? [0, 1, 0] : [0, 0, 1];
  return { cam: lookAt(pos, target, f, width, height, up), width, height };
}

/** mulberry32 */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (r: () => number): number =>
  Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

/** World point on the plane through p0 with normal n that the pixel (u, v) sees (solves a 3x3 system). */
function rayPlane(
  P: number[],
  u: number,
  v: number,
  p0: V3,
  n: V3,
): V3 | undefined {
  // rows: (P0 - u P2) . X = u P23 - P03 ; (P1 - v P2) . X = v P23 - P13 ; n . X = n . p0
  const A = [
    [P[0] - u * P[8], P[1] - u * P[9], P[2] - u * P[10]],
    [P[4] - v * P[8], P[5] - v * P[9], P[6] - v * P[10]],
    [n[0], n[1], n[2]],
  ];
  const b = [
    u * P[11] - P[3],
    v * P[11] - P[7],
    n[0] * p0[0] + n[1] * p0[1] + n[2] * p0[2],
  ];
  const det3 = (m: number[][]) =>
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
    m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
    m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const d = det3(A);
  if (Math.abs(d) < 1e-12) return undefined;
  const col = (k: number) =>
    det3(A.map((row, i) => row.map((x, j) => (j === k ? b[i] : x)))) / d;
  return [col(0), col(1), col(2)];
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

function blurPlane(src: Float32Array, w: number, h: number, sigma: number) {
  const rad = Math.ceil(3 * sigma);
  const k: number[] = [];
  let sum = 0;
  for (let i = -rad; i <= rad; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    k.push(v);
    sum += v;
  }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(src.length);
  const pass = (a: Float32Array, o: Float32Array, horiz: boolean) => {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let i = -rad; i <= rad; i++) {
          const xx = horiz ? Math.min(w - 1, Math.max(0, x + i)) : x;
          const yy = horiz ? y : Math.min(h - 1, Math.max(0, y + i));
          s += a[yy * w + xx] * k[i + rad];
        }
        o[y * w + x] = s;
      }
  };
  pass(src, tmp, true);
  pass(tmp, src, false);
}

/**
 * Render photo F or T of the plan. `colours(id)` returns the linear colour of a surface id (the ids of
 * `regions()`: F:pin:k, F:skinK:i, ..., T:top:i, T:pinTop:k, T:wedgeK:g:t; plus T:rowBase, T:stripBaseK, T:stripBaseW and bg);
 * undefined leaves the surface unpainted. Encoded value = tone(gain * light * colour + offset), with
 * tone(x) = x^gamma then sRGB encoding (identity for raw), so a reading decodes to the transformed truth.
 */
export function renderV3(
  plan: PlateV3Plan,
  photo: 'F' | 'T',
  colours: (id: string) => RGB | undefined,
  o: RenderOpts = {},
): Rendered {
  const { cam, width, height } = cameraFor(
    plan,
    photo,
    o.camera,
    o.width ?? 2400,
    o.piece ?? 0,
  );
  const g = plan.geometry;
  const N = width * height;
  const lin = [0, 1, 2].map(() => new Float32Array(N));
  const bg =
    colours('bg') ??
    ([o.paper ?? 0.68, o.paper ?? 0.68, o.paper ?? 0.68] as RGB);
  for (let c = 0; c < 3; c++) lin[c].fill(bg[c]);

  const flat = (
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z: number,
  ): V3[] => [
    [x0, y0, z],
    [x1, y0, z],
    [x1, y1, z],
    [x0, y1, z],
  ];
  const list: Region[] = [];
  const pc = plan.pieces[o.piece ?? 0];
  if (photo === 'T') {
    const sb = g.stripBase;
    if (pc.kind === 'row')
      list.push({
        id: 'T:rowBase',
        quad: flat(pc.base.x0, pc.base.x1, pc.base.y0, pc.base.y1, 1),
      });
    else {
      list.push({
        id: 'T:stripBaseK',
        quad: flat(sb.x0, sb.x1, sb.y0, sb.y0 + g.sd / 2, g.sbase),
      });
      list.push({
        id: 'T:stripBaseW',
        quad: flat(sb.x0, sb.x1, sb.y0 + g.sd / 2, sb.y1, g.sbase),
      });
    }
  }
  list.push(...regions(plan, photo, 1, o.piece ?? 0));

  const [gl, gr] = o.gradient ?? [1, 1];
  const vert = o.vertical ?? 0;
  for (const r of list) {
    const c = colours(r.id);
    if (!c) continue;
    const [p0, p1, , p3] = r.quad as [V3, V3, V3, V3];
    const e1 = sub(p1, p0),
      e2 = sub(p3, p0);
    const nrm = cross(e1, e2);
    const l2 = dot(e2, e2);
    const glare = (o.glare ?? [])
      .filter((q) => q.feature === r.id)
      .reduce((s, q) => s + q.amount, 0);
    const poly = r.quad.map((p) => project(cam, p));
    const xs = poly.map((p) => p.x),
      ys = poly.map((p) => p.y);
    const x0 = Math.max(0, Math.floor(Math.min(...xs)));
    const x1 = Math.min(width - 1, Math.ceil(Math.max(...xs)));
    const y0 = Math.max(0, Math.floor(Math.min(...ys)));
    const y1 = Math.min(height - 1, Math.ceil(Math.max(...ys)));
    const area = poly.reduce((s, p, i) => {
      const n = poly[(i + 1) % 4];
      return s + (p.x * n.y - n.x * p.y);
    }, 0);
    const sgn = area >= 0 ? 1 : -1;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5,
          py = y + 0.5;
        let inside = true;
        for (let i = 0; i < 4 && inside; i++) {
          const a = poly[i],
            b = poly[(i + 1) % 4];
          if (sgn * ((b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x)) < 0)
            inside = false;
        }
        if (!inside) continue;
        const X = rayPlane(cam.P, px, py, p0, nrm);
        if (!X) continue;
        const d = sub(X, p0);
        const t = dot(d, e2) / l2;
        const light = (gl + ((gr - gl) * px) / width) * (1 + vert * (X[2] - 6));
        const gAdd = glare && t >= 0.25 && t <= 0.45 ? glare : 0;
        const k = y * width + x;
        for (let ch = 0; ch < 3; ch++) lin[ch][k] = c[ch] * light + gAdd;
      }
  }

  if (o.blur) for (const p of lin) blurPlane(p, width, height, o.blur);

  const rnd = rng(o.seed ?? 1);
  const gain = o.gain ?? [1, 1, 1],
    off = o.offset ?? [0, 0, 0];
  const gamma = o.raw ? 1 : (o.gamma ?? 1);
  const out: Float32Array | Uint8ClampedArray = o.quantize
    ? new Uint8ClampedArray(N * 4)
    : new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    for (let ch = 0; ch < 3; ch++) {
      let v = lin[ch][i] * gain[ch] + off[ch];
      if (o.noise) v += o.noise * Math.max(Math.abs(v), 0.02) * gauss(rnd);
      v = Math.min(1, Math.max(0, v));
      v = gamma === 1 ? v : Math.pow(v, gamma);
      out[i * 4 + ch] = (o.raw ? v : linearToSrgb(v)) * 255;
    }
    out[i * 4 + 3] = 255;
  }

  let clicks = exactClicks(plan, photo, cam, o.piece ?? 0);
  if (o.clickNoisePx) {
    const cr = rng((o.seed ?? 1) + 7919);
    clicks = clicks.map((c) => ({
      world: c.world,
      px: {
        x: c.px.x + o.clickNoisePx! * gauss(cr),
        y: c.px.y + o.clickNoisePx! * gauss(cr),
      },
    }));
  }
  return {
    image: { width, height, data: out },
    clicks,
    camera: cam,
    width,
    height,
  };
}

/** Encode as JPEG at the given quality (1-100) and decode again: what a phone photo goes through. */
export function jpegRoundTrip(img: ImageLike, quality = 90): ImageLike {
  const data = Uint8Array.from(img.data as ArrayLike<number>, (v) =>
    Math.min(255, Math.max(0, Math.round(v))),
  );
  const enc = jpeg.encode(
    { data, width: img.width, height: img.height },
    quality,
  );
  const dec = jpeg.decode(enc.data, { useTArray: true });
  return { width: dec.width, height: dec.height, data: dec.data };
}

/** JPEG bytes of a rendered image (for the fixture script). */
export function jpegBytes(img: ImageLike, quality = 90): Uint8Array {
  const data = Uint8Array.from(img.data as ArrayLike<number>, (v) =>
    Math.min(255, Math.max(0, Math.round(v))),
  );
  return jpeg.encode(
    { data, width: img.width, height: img.height },
    quality,
  ).data;
}
