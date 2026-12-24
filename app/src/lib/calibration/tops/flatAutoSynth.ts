// Synthetic photos of the flat top print for the test of the automatic marking (flatAutoMark.ts): flatSynth.ts paints
// one sample per pixel, which moves an edge by up to half a pixel, too coarse to measure corner errors. Here edges are
// integrated over the pixel (4 x 4 samples), blurred, the white strips' edges wander as printed lines do, and the lens
// may distort. Gray only. Test support only.
import { cardHomography, project, type Corners } from '../cardMeasure';
import type { ImageLike, Pt } from '../measure';
import { unwarpPoint, warpPoint, type LensWarp } from '../raw/lens';
import { FLAT_LAYOUT as L, orientationCells } from './flatReadout';
import { lookAt, projectCam } from './topsSynth';

export interface AutoScene {
  width: number;
  height: number;
  /** any angle, degrees */
  turn: number;
  /** camera offset from above the plate centre, mm (from 320 mm) */
  shift: [number, number];
  /** the plate's longer side as a share of the photo's shorter side */
  fill: number;
  /** Gaussian blur, px */
  blur: number;
  /** total light change across the photo (0.26 = 26 %) and its direction, degrees */
  gradient: number;
  gradientDir: number;
  /** standard deviation of a printed edge about its line, mm, and the distance over which it wanders */
  rough: number;
  roughStep: number;
  /** sensor noise, linear light */
  noise: number;
  /** lens distortion: radial terms k1, k2 */
  lens?: [number, number];
}

/** A scene drawn at random over the range of conditions the marking must hold in. */
export function randomScene(rnd: () => number, k: number): AutoScene {
  const span = (a: number, b: number) => a + (b - a) * rnd();
  return {
    width: 2016,
    height: 1512,
    turn: span(0, 360),
    shift: [span(-40, 40), span(-40, 40)],
    fill: span(0.55, 0.68),
    blur: span(0.5, 2.5),
    gradient: k % 3 ? 0.26 : 0,
    gradientDir: span(0, 360),
    rough: k % 4 ? span(0.02, 0.1) : 0,
    roughStep: span(0.4, 3),
    noise: span(0.001, 0.008),
    ...(k % 2 ? { lens: [span(-0.04, 0.04), span(-0.02, 0.02)] } : {}),
  };
}

const gauss = (rnd: () => number) =>
  Math.sqrt(-2 * Math.log(Math.max(1e-12, rnd()))) *
  Math.cos(2 * Math.PI * rnd());

export function renderAuto(
  s: AutoScene,
  rnd: () => number,
): { image: ImageLike; lens?: LensWarp; corners: Pt[] } {
  const { width, height } = s;
  const [w, h] = L.size;
  const a = (s.turn * Math.PI) / 180;
  const c: [number, number, number] = [w / 2, h / 2, L.top];
  const dist = 320;
  const cam = lookAt(
    [c[0] + s.shift[0], c[1] + s.shift[1], c[2] + dist],
    c,
    [-Math.sin(a), Math.cos(a), 0],
    (s.fill * Math.min(width, height) * dist) / Math.max(w, h),
    width,
    height,
  );
  const lens: LensWarp | undefined = s.lens && {
    kind: 'rectilinear',
    planes: [{ kr: [1, s.lens[0], s.lens[1], 0], kt: [0, 0] }],
    cx: width / 2,
    cy: height / 2,
    m: Math.hypot(width, height) / 2,
  };
  const quad = (
    [
      [0, h],
      [w, h],
      [w, 0],
      [0, 0],
    ] as const
  ).map(([x, y]) => projectCam(cam, [x, y, L.top]));
  // corrected photo -> plate mm (x right, y back)
  const fwd = cardHomography(w, h, quad as unknown as Corners)!;
  const M = [...fwd, 1];
  const inv = [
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

  /** a wandering offset along an edge, mm */
  const wander = () => {
    const k = Array.from(
      { length: Math.ceil(Math.max(w, h) / s.roughStep) + 3 },
      () => s.rough * gauss(rnd),
    );
    return (t: number) => {
      const p = Math.max(0, t / s.roughStep + 1),
        i = Math.min(k.length - 2, Math.floor(p)),
        f = p - i;
      return k[i] * (1 - f) + k[i + 1] * f;
    };
  };
  const strips = L.white.map((r) => ({
    r,
    e: [wander(), wander(), wander(), wander()],
  }));
  const tiles = L.tiles.map((t) => ({ t, v: 0.03 + 0.62 * rnd() }));
  const free = orientationCells(L);
  const within = (
    r: { x0: number; x1: number; y0: number; y1: number },
    x: number,
    y: number,
  ) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
  const at = (x: number, y: number): number => {
    if (x < 0 || y < 0 || x > w || y > h) return 0.75;
    for (const { r, e } of strips)
      if (
        x >= r.x0 + e[0](y) &&
        x <= r.x1 + e[1](y) &&
        y >= r.y0 + e[2](x) &&
        y <= r.y1 + e[3](x)
      )
        return 0.7;
    if (free.some((f) => within(f, x, y))) return 0.02;
    return tiles.find((q) => within(q.t, x, y))?.v ?? 0.02;
  };

  // the inverse lens on a coarse grid, interpolated (the warp is smooth)
  const G = 16;
  const gw = Math.ceil(width / G) + 2,
    gh = Math.ceil(height / G) + 2;
  const grid: Pt[] = [];
  if (lens)
    for (let j = 0; j < gh; j++)
      for (let i = 0; i < gw; i++) grid.push(unwarpPoint(lens, i * G, j * G));
  const sample = (x: number, y: number) => {
    let X = x,
      Y = y;
    if (lens) {
      const i = Math.floor(x / G),
        j = Math.floor(y / G),
        fx = x / G - i,
        fy = y / G - j,
        k = j * gw + i;
      const mix = (key: 'x' | 'y') =>
        (1 - fy) * ((1 - fx) * grid[k][key] + fx * grid[k + 1][key]) +
        fy * ((1 - fx) * grid[k + gw][key] + fx * grid[k + gw + 1][key]);
      X = mix('x');
      Y = mix('y');
    }
    const d = inv[6] * X + inv[7] * Y + inv[8];
    return at(
      (inv[0] * X + inv[1] * Y + inv[2]) / d,
      h - (inv[3] * X + inv[4] * Y + inv[5]) / d,
    );
  };
  // samples at the pixel's corners and centre; where they differ, 4 x 4 samples
  const nodes = new Float32Array((width + 1) * (height + 1));
  for (let y = 0; y <= height; y++)
    for (let x = 0; x <= width; x++) nodes[y * (width + 1) + x] = sample(x, y);
  let img = new Float32Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const k = y * (width + 1) + x;
      let v = sample(x + 0.5, y + 0.5);
      if (
        nodes[k] !== Math.fround(v) ||
        nodes[k + 1] !== Math.fround(v) ||
        nodes[k + width + 1] !== Math.fround(v) ||
        nodes[k + width + 2] !== Math.fround(v)
      ) {
        v = 0;
        for (let j = 0; j < 4; j++)
          for (let i = 0; i < 4; i++)
            v += sample(x + (i + 0.5) / 4, y + (j + 0.5) / 4) / 16;
      }
      img[y * width + x] = v;
    }

  const r = Math.ceil(3 * s.blur);
  const kernel = Array.from({ length: 2 * r + 1 }, (_, i) =>
    Math.exp(-((i - r) ** 2) / (2 * s.blur ** 2)),
  );
  const sum = kernel.reduce((p, q) => p + q, 0);
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
  ]) {
    const out = new Float32Array(img.length);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        let v = 0;
        for (let i = -r; i <= r; i++) {
          const xx = Math.min(width - 1, Math.max(0, x + i * dx)),
            yy = Math.min(height - 1, Math.max(0, y + i * dy));
          v += kernel[i + r] * img[yy * width + xx];
        }
        out[y * width + x] = v / sum;
      }
    img = out;
  }

  const g = (s.gradientDir * Math.PI) / 180;
  const dataF32 = new Float32Array(4 * img.length);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const k = y * width + x;
      const t =
        ((x / width - 0.5) * Math.cos(g) + (y / height - 0.5) * Math.sin(g)) /
        (Math.abs(Math.cos(g)) + Math.abs(Math.sin(g)));
      const v = img[k] * (1 - s.gradient * t) + s.noise * gauss(rnd);
      dataF32[4 * k] = dataF32[4 * k + 1] = dataF32[4 * k + 2] = v;
      dataF32[4 * k + 3] = 1;
    }
  const corners = L.clicks.map(([x, y]) => {
    const p = project(fwd, x, h - y);
    return lens ? warpPoint(lens, p.x, p.y) : p;
  });
  return {
    image: {
      width,
      height,
      data: new Uint8ClampedArray(0),
      linear: true,
      dataF32,
    },
    lens,
    corners,
  };
}

/** True against reported error of one marking: per-coordinate squares of the mean of the two rounds. */
export function cornerError(rounds: [Pt[], Pt[]], truth: Pt[]) {
  const mean = rounds[0].map((p, i) => ({
    x: (p.x + rounds[1][i].x) / 2,
    y: (p.y + rounds[1][i].y) / 2,
  }));
  // both run clockwise; the start corner is free
  const shifted = [0, 1, 2, 3].map((k) =>
    mean.map((p, i) => {
      const t = truth[(i + k) % 4];
      return [p.x - t.x, p.y - t.y];
    }),
  );
  const sq = (e: number[][]) =>
    e.reduce((s, [x, y]) => s + x * x + y * y, 0) / 8;
  const e = shifted.sort((a, b) => sq(a) - sq(b))[0];
  return {
    meanSq: sq(e),
    worst: Math.max(...e.map(([x, y]) => Math.hypot(x, y))),
  };
}
