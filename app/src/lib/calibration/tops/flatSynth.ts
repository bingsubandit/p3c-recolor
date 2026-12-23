// Synthetic renders of the flat top print for tests and the rehearsal: a pinhole camera above the plate, every patch
// painted flat in linear light on a black plate, with a light gain that may vary across the photo, a sheen and pixel
// noise. Test support only.
import type { RGB } from '../../color';
import { cardHomography, type Corners } from '../cardMeasure';
import type { ImageLike, Pt } from '../measure';
import { FLAT_LAYOUT, type FlatLayout } from './flatReadout';
import { lookAt, projectCam, type Cam } from './topsSynth';
import type { FaceClicks } from './topsReadout';

export interface Pose {
  /** how the print lies under the camera, degrees anticlockwise: 0, 90, 180 or 270 */
  turn?: number;
  /** camera offset from straight above the plate centre, mm */
  shift?: [number, number];
  width?: number;
  height?: number;
}

/** A camera above the plate centre whose photo holds the whole plate in any turn. */
export function flatCamera(l: FlatLayout, pose: Pose = {}): Cam {
  const { turn = 0, shift = [8, -12], width = 1100, height = 1100 } = pose;
  const [w, h] = l.size;
  const a = (turn * Math.PI) / 180;
  const c: [number, number, number] = [w / 2, h / 2, l.top];
  const dist = 320;
  return lookAt(
    [c[0] + shift[0], c[1] + shift[1], c[2] + dist],
    c,
    [-Math.sin(a), Math.cos(a), 0],
    (0.82 * Math.min(width, height) * dist) / Math.max(w, h),
    width,
    height,
  );
}

/** Image positions of the four click corners. */
export const cornersPx = (cam: Cam, l: FlatLayout = FLAT_LAYOUT): Pt[] =>
  l.clicks.map(([x, y]) => projectCam(cam, [x, y, l.top]));

/**
 * Two rounds of clicks with Gaussian noise around the true corners. `start` shifts which corner is clicked first: a
 * wrong start corner.
 */
export function clickFlat(
  cam: Cam,
  rnd: () => number,
  sigma: number,
  start = 0,
  l: FlatLayout = FLAT_LAYOUT,
): FaceClicks {
  const tru = cornersPx(cam, l);
  const g = () =>
    Math.sqrt(-2 * Math.log(Math.max(1e-12, rnd()))) *
    Math.cos(2 * Math.PI * rnd());
  const round = () =>
    [0, 1, 2, 3].map((i) => {
      const p = tru[(i + start) % 4];
      return { x: p.x + sigma * g(), y: p.y + sigma * g() };
    }) as Corners;
  return { first: round(), repeat: round() };
}

export interface FlatScene {
  /** raw linear colour of each tile, by id */
  tile: (id: string) => RGB;
  white: RGB;
  black: RGB;
  /** light multiplier at a photo position given as fractions of width and height */
  light?: (fx: number, fy: number) => number;
  /** added light (linear, all channels) at a photo position: a sheen */
  sheen?: (fx: number, fy: number) => number;
  noise?: number;
}

/** Render the plate on white paper. */
export function renderFlat(
  cam: Cam,
  scene: FlatScene,
  rnd: () => number,
  l: FlatLayout = FLAT_LAYOUT,
): ImageLike {
  const width = cam.cx * 2,
    height = cam.cy * 2;
  const [w, h] = l.size;
  const corners = (
    [
      [0, h],
      [w, h],
      [w, 0],
      [0, 0],
    ] as const
  ).map(([x, y]) => projectCam(cam, [x, y, l.top]));
  const H = cardHomography(w, h, corners as unknown as Corners)!;
  const M = [...H, 1];
  const cof = [
    M[4] * M[8] - M[5] * M[7],
    M[2] * M[7] - M[1] * M[8],
    M[1] * M[5] - M[2] * M[4],
    M[5] * M[6] - M[3] * M[8],
    M[0] * M[8] - M[2] * M[6],
    M[2] * M[3] - M[0] * M[5],
    M[3] * M[7] - M[4] * M[6],
    M[1] * M[6] - M[0] * M[7],
    M[0] * M[4] - M[1] * M[3],
  ];
  const det = M[0] * cof[0] + M[1] * cof[3] + M[2] * cof[6];
  const inv = cof.map((v) => v / det);
  const paper: RGB = scene.white.map((v) => v * 1.05) as RGB;
  const at = (x: number, y: number): RGB => {
    if (x < 0 || y < 0 || x > w || y > h) return paper;
    const inside = (r: { x0: number; x1: number; y0: number; y1: number }) =>
      x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
    if (l.white.some(inside)) return scene.white;
    const t = l.tiles.find(inside);
    return t ? scene.tile(t.id) : scene.black;
  };
  const noise = scene.noise ?? 0.002;
  const f32 = new Float32Array(width * height * 4);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let py = 0; py < height; py++)
    for (let px = 0; px < width; px++) {
      const X = px + 0.5,
        Y = py + 0.5;
      const d = inv[6] * X + inv[7] * Y + inv[8];
      // plate mm with v measured from the back edge, as the corners above
      const u = (inv[0] * X + inv[1] * Y + inv[2]) / d,
        v = (inv[3] * X + inv[4] * Y + inv[5]) / d;
      const c = at(u, h - v);
      const gain = scene.light?.(X / width, Y / height) ?? 1;
      const add = scene.sheen?.(X / width, Y / height) ?? 0;
      const k = 4 * (py * width + px);
      for (let ch = 0; ch < 3; ch++) {
        const val = (c[ch] * gain + add) * (1 + noise * (rnd() - 0.5) * 3.46);
        f32[k + ch] = val;
        data[k + ch] = 255 * Math.min(1, Math.max(0, val)) ** (1 / 2.2);
      }
      f32[k + 3] = 1;
      data[k + 3] = 255;
    }
  return { width, height, data, linear: true, dataF32: f32 };
}
