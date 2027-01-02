// Synthetic photos of the calibration card under a pinhole camera, for the detector tests (cardDetect.ts):
// any in-plane rotation, tilt up to a few tens of degrees, scale, lighting gradient, glare spot, sensor noise,
// camera blur, JPEG, and a cluttered background (paper sheet, table texture, dark objects). Truth corners come
// from the same camera model (card face outer corners, top left / top right / bottom right / bottom left in
// card orientation, pixel centres at +0.5). Deterministic (seeded).
import jpeg from 'jpeg-js';
import { hexToLin, linToHex } from '../../src/lib/color';
import { CARD, type CardPlan } from '../../src/lib/calibration/card';
import type { ImageLike } from '../../src/lib/calibration/measure';

export interface Pt {
  x: number;
  y: number;
}

export interface SceneOpts {
  width?: number;
  height?: number;
  /** card width in the photo as a fraction of the photo width (before tilt) */
  size?: number;
  /** in-plane rotation, degrees */
  roll?: number;
  /** tilt about the card's vertical axis and horizontal axis, degrees */
  yaw?: number;
  pitch?: number;
  /** card centre in the photo, fractions */
  cx?: number;
  cy?: number;
  /** lighting: multiplicative linear field, direction in degrees and strength (0 = flat) */
  lightDir?: number;
  light?: number;
  /** additive glare spot: centre in card mm, radius mm, strength 0..1 */
  glare?: { u: number; v: number; r: number; k: number };
  /**
   * shading of the card face along its height (card coordinates): multiplied by 1 + k (v / h - 1/2) + q (v / h - 1/2)^2,
   * the smooth light a window or a lamp casts across a 20 mm strip
   */
  cardShade?: { k: number; q?: number };
  /** a shadow edge across the card face: everything from v = `v` mm down is darkened by the factor 1 - k */
  shadow?: { v: number; k: number };
  /**
   * the card seen from slightly above with light from behind (APC_0057, 0059): the top faces show as a band of
   * `depth` mm beyond v = 0 in the colour of the column below, times `k` (k > 1: lit brighter than the face)
   */
  topFace?: { depth: number; k: number };
  /** white strips' last `depth` mm under the top brighter by the factor 1 + k (the solid top shell behind the wall) */
  shellGlow?: { depth: number; k: number };
  /** the face darkens toward the foot: times 1 - k exp(-(h - v) / depth) (the foot and table shade it) */
  footShade?: { depth: number; k: number };
  /** Gaussian noise sigma (8-bit levels) */
  noise?: number;
  /** camera blur sigma, px */
  blur?: number;
  /** JPEG quality 1..100 (omitted: none) */
  jpegQuality?: number;
  background?: 'paper' | 'table' | 'busy' | 'dark';
  /** push the cell colours away from the prediction */
  shift?: boolean;
  /** the cells' colours in plan order (default SCENE_CELLS.fogra; fewer than the plan has: used round again) */
  cells?: readonly string[];
  seed?: number;
  /** colour of a card's empty cells, printed in its base filament (omitted: the grey the older scenes used) */
  blank?: string;
  /**
   * draw the card as the solid it is (wall, cheeks, top faces, foot), each point where the camera sees it, instead of
   * a face with a flat foot in its plane. The top faces take `topFace.k` (1 without it); `topFace.depth` is unused.
   */
  solid?: boolean;
  /** hide the card (the same scene without it: for refusal tests) */
  noCard?: boolean;
}

/**
 * The colours of the 16 cells of the default card (`planCard()`: the built-in CMYKW set, in plan order), written out so
 * that a change of the shipped generic table or of the built-in hexes cannot change a detector test unseen. `fogra` is
 * the table with the FOGRA39 process solids (cyan #0097DA, magenta #D80B7B, yellow #F7E000), `nominal` the one before.
 * The reference strips are the black and the white of the same card.
 */
export const SCENE_CELLS = {
  fogra: [
    '#C92772',
    '#E5D027',
    '#78737B',
    '#634C2F',
    '#DA9688',
    '#706C28',
    '#5A2653',
    '#584F50',
    '#278CCA',
    '#6E5C53',
    '#255163',
    '#8B425E',
    '#5D6168',
    '#908131',
    '#866AA2',
    '#546A6C',
  ],
  nominal: [
    '#DC2782',
    '#E1DB27',
    '#78737B',
    '#6C4735',
    '#E1938D',
    '#726627',
    '#66265C',
    '#584F50',
    '#277CC7',
    '#6E5656',
    '#244F61',
    '#904268',
    '#595A6D',
    '#927A32',
    '#8C65AB',
    '#526072',
  ],
} as const;
export const SCENE_BLACK = '#272727';
export const SCENE_WHITE = '#E1E2E0';

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

/** smooth value noise in [0,1] on a lattice of the given spacing */
function valueNoise(seed: number, cell: number) {
  const r = rng(seed);
  const N = 64;
  const tab = Float32Array.from({ length: N * N }, () => r());
  return (x: number, y: number) => {
    const fx = x / cell,
      fy = y / cell;
    const x0 = Math.floor(fx),
      y0 = Math.floor(fy);
    const ax = fx - x0,
      ay = fy - y0;
    const sx = ax * ax * (3 - 2 * ax),
      sy = ay * ay * (3 - 2 * ay);
    const g = (i: number, j: number) =>
      tab[(((j % N) + N) % N) * N + (((i % N) + N) % N)];
    return (
      (g(x0, y0) * (1 - sx) + g(x0 + 1, y0) * sx) * (1 - sy) +
      (g(x0, y0 + 1) * (1 - sx) + g(x0 + 1, y0 + 1) * sx) * sy
    );
  };
}

function matMul(a: number[], b: number[]): number[] {
  const o = new Array(9).fill(0);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      for (let k = 0; k < 3; k++) o[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
  return o;
}

function inv3(m: number[]): number[] {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h,
    B = -(d * i - f * g),
    C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [
    A / det,
    -(b * i - c * h) / det,
    (b * f - c * e) / det,
    B / det,
    (a * i - c * g) / det,
    -(a * f - c * d) / det,
    C / det,
    -(a * h - b * g) / det,
    (a * e - b * d) / det,
  ];
}

export function renderScene(
  plan: CardPlan,
  o: SceneOpts = {},
): { image: ImageLike; corners: [Pt, Pt, Pt, Pt]; ms: number } {
  const t0 = performance.now();
  const W = o.width ?? 1200,
    H = o.height ?? 900;
  const size = o.size ?? 0.7;
  const rad = (d: number) => (d * Math.PI) / 180;
  // pinhole: card plane through the origin, camera at distance D along z; focal length f px
  const f = 1.2 * W;
  const pxPerMm = (size * W) / plan.width;
  const D = f / pxPerMm;
  const cy_ = Math.cos(rad(o.yaw ?? 0)),
    sy_ = Math.sin(rad(o.yaw ?? 0));
  const cp = Math.cos(rad(o.pitch ?? 0)),
    sp = Math.sin(rad(o.pitch ?? 0));
  const cr = Math.cos(rad(o.roll ?? 0)),
    sr = Math.sin(rad(o.roll ?? 0));
  const Ry = [cy_, 0, sy_, 0, 1, 0, -sy_, 0, cy_];
  const Rp = [1, 0, 0, 0, cp, -sp, 0, sp, cp];
  const Rr = [cr, -sr, 0, sr, cr, 0, 0, 0, 1];
  const R = matMul(Rr, matMul(Rp, Ry));
  // card (u,v mm; centred) -> camera X = R [x,y,0] + [0,0,D]; image = f X/Z + centre
  const cx0 = (o.cx ?? 0.5) * W,
    cy0 = (o.cy ?? 0.5) * H;
  const K = [f, 0, cx0, 0, f, cy0, 0, 0, 1];
  // plane homography: [u-w/2, v-h/2, 1] -> pixel
  const T = [1, 0, -plan.width / 2, 0, 1, -plan.height / 2, 0, 0, 1];
  const M = matMul(K, matMul([R[0], R[1], 0, R[3], R[4], 0, R[6], R[7], D], T));
  const proj = (u: number, v: number): Pt => {
    const d = M[6] * u + M[7] * v + M[8];
    return {
      x: (M[0] * u + M[1] * v + M[2]) / d,
      y: (M[3] * u + M[4] * v + M[5]) / d,
    };
  };
  const corners: [Pt, Pt, Pt, Pt] = [
    proj(0, 0),
    proj(plan.width, 0),
    proj(plan.width, plan.height),
    proj(0, plan.height),
  ];
  const Mi = inv3(M);
  const rand = rng(o.seed ?? 1);
  // colours
  const kHex = SCENE_BLACK;
  const wHex = SCENE_WHITE;
  const kLin = hexToLin(kHex),
    wLin = hexToLin(wHex);
  const palette = o.cells ?? SCENE_CELLS.fogra;
  const blankLin = o.blank ? hexToLin(o.blank) : [0.12, 0.12, 0.12];
  const cellCol = plan.nubs.slice(0, plan.cells).map((n, i) => {
    const l = hexToLin(palette[i % palette.length]);
    return o.shift && n.recipe.slots.length === 1 && n.recipe.slots[0] <= 3
      ? l.map((v, c) => Math.min(1, v * [0.8, 1.15, 0.9][c]))
      : l;
  });
  const foot = hexToLin('#141414');
  const paper = hexToLin('#d9d6cf');
  const bg = o.background ?? 'paper';
  const n1 = valueNoise(11 + (o.seed ?? 1), 40),
    n2 = valueNoise(23 + (o.seed ?? 1), 9),
    n3 = valueNoise(5 + (o.seed ?? 1), 230);
  // dark objects and a paper sheet in the photo plane (pixels)
  const objs: {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    lin: number;
  }[] = [];
  if (bg === 'busy') {
    const r = rng(77 + (o.seed ?? 1));
    for (let i = 0; i < 14; i++) {
      const x0 = r() * W,
        y0 = r() * H;
      objs.push({
        x0,
        y0,
        x1: x0 + 20 + r() * 220,
        y1: y0 + 8 + r() * 160,
        lin: r() < 0.5 ? 0.04 + r() * 0.1 : 0.5 + r() * 0.4,
      });
    }
  }
  // sample index tables: column class by u (0.05 mm steps)
  const du = 0.05;
  const nu = Math.ceil(plan.width / du) + 1;
  const stripAt = new Int8Array(nu).fill(-1);
  const cellCol0 = new Int16Array(nu).fill(-1);
  plan.strips.forEach((s, i) => {
    for (
      let k = Math.floor(s.u0 / du);
      k <= Math.ceil(s.u1 / du) && k < nu;
      k++
    )
      if (k * du >= s.u0 && k * du <= s.u1) stripAt[k] = i;
  });
  const cellIndex = (u: number, v: number): number => {
    for (let i = 0; i < plan.cells; i++) {
      const n = plan.nubs[i];
      if (u >= n.u0 && u <= n.u1 && v >= n.v0 && v <= n.v1) return i;
    }
    return -1;
  };
  void cellCol0;
  /** the face's colour at (u, v) mm, with what is drawn on the face */
  const faceColour = (u: number, v: number): number[] => {
    const si = stripAt[Math.min(nu - 1, Math.round(u / du))];
    let lin: number[];
    if (si >= 0) lin = plan.strips[si].kind === 'black' ? kLin : wLin;
    else {
      const ci = cellIndex(u, v);
      lin = ci >= 0 ? cellCol[ci] : blankLin;
    }
    if (
      o.shellGlow &&
      v < o.shellGlow.depth &&
      si >= 0 &&
      plan.strips[si].kind === 'white'
    ) {
      const f = 1 + o.shellGlow.k;
      lin = lin.map((c) => c * f);
    }
    if (o.footShade) {
      const f =
        1 - o.footShade.k * Math.exp(-(plan.height - v) / o.footShade.depth);
      lin = lin.map((c) => c * f);
    }
    if (o.cardShade) {
      const t = v / plan.height - 0.5;
      const f = 1 + o.cardShade.k * t + (o.cardShade.q ?? 0) * t * t;
      lin = lin.map((c) => c * f);
    }
    if (o.shadow && v >= o.shadow.v) {
      const f = 1 - o.shadow.k;
      lin = lin.map((c) => c * f);
    }
    if (o.glare) {
      const gd = Math.hypot(u - o.glare.u, v - o.glare.v) / o.glare.r;
      const gk = o.glare.k * Math.exp(-gd * gd);
      lin = lin.map((c) => Math.min(1.2, c + gk));
    }
    return lin;
  };
  /** the colour a column shows on its top face */
  const topColour = (u: number): number[] => {
    const si = stripAt[Math.min(nu - 1, Math.round(u / du))];
    const ci = si >= 0 ? -1 : cellIndex(u, 0.01);
    const base =
      si >= 0
        ? plan.strips[si].kind === 'black'
          ? kLin
          : wLin
        : ci >= 0
          ? cellCol[ci]
          : blankLin;
    return base.map((c) => Math.min(1, c * (o.topFace?.k ?? 1)));
  };
  // the solid, in card mm (u along the face, v down it, w into the wall), and the camera's place in it
  const eye = [
    plan.width / 2 - D * R[6],
    plan.height / 2 - D * R[7],
    -D * R[8],
  ];
  /** where the ray enters the box (slab method): the distance along it and the axis of the face it enters by */
  const enter = (d: number[], lo: number[], hi: number[]) => {
    let near = 0,
      far = Infinity,
      axis = 0;
    for (let i = 0; i < 3; i++) {
      const a = (lo[i] - eye[i]) / d[i],
        b = (hi[i] - eye[i]) / d[i];
      if (Math.min(a, b) > near) {
        near = Math.min(a, b);
        axis = i;
      }
      far = Math.min(far, Math.max(a, b));
    }
    return near > 0 && near <= far ? { t: near, axis } : undefined;
  };
  const solidColour = (px: number, py: number): number[] | undefined => {
    const r = [(px - cx0) / f, (py - cy0) / f, 1];
    const d = [0, 1, 2].map(
      (i) => R[i] * r[0] + R[3 + i] * r[1] + R[6 + i] * r[2],
    );
    const wall = enter(d, [0, 0, 0], [plan.width, plan.height, CARD.depth]);
    const base = enter(
      d,
      [-CARD.footSide, plan.height, -CARD.footFront],
      [
        plan.width + CARD.footSide,
        plan.height + CARD.footThickness,
        CARD.depth + CARD.footBack,
      ],
    );
    if (base && (!wall || base.t < wall.t)) return foot;
    if (!wall) return undefined;
    const u = eye[0] + wall.t * d[0],
      v = eye[1] + wall.t * d[1];
    if (wall.axis === 2) return faceColour(u, v);
    if (wall.axis === 1) return topColour(u);
    // a cheek is the side of the end strip
    const end = plan.strips[u < plan.width / 2 ? 0 : plan.strips.length - 1];
    return end.kind === 'black' ? kLin : wLin;
  };
  const ss = 2;
  const buf = new Float32Array(W * H * 3);
  const ld = rad(o.lightDir ?? 20);
  const lk = o.light ?? 0.25;
  const bgLin = (x: number, y: number): number[] => {
    if (bg === 'dark') return [0.03, 0.03, 0.035];
    // paper sheet behind the card: a large lighter rectangle; table elsewhere
    const sheet = x > W * 0.08 && x < W * 0.92 && y > H * 0.06 && y < H * 0.94;
    let base: number[];
    if (bg === 'paper') base = paper;
    else {
      const t = 0.5 + 0.5 * (n1(x, y) - 0.5) + 0.25 * (n2(x, y) - 0.5);
      const wood = hexToLin('#8a6a4a');
      const tab = wood.map((c) => c * (0.5 + t));
      base = sheet
        ? paper.map((c, i) => c * 0.8 + 0.05 * (n2(x, y) - 0.5) + 0 * tab[i])
        : tab;
    }
    let l = base.map((c) => c * (0.85 + 0.3 * n3(x, y)));
    for (const ob of objs)
      if (x >= ob.x0 && x <= ob.x1 && y >= ob.y0 && y <= ob.y1)
        l = [ob.lin, ob.lin, ob.lin * 0.95];
    return l;
  };
  const light = (x: number, y: number) =>
    0.82 *
    (1 + lk * ((x / W - 0.5) * Math.cos(ld) + (y / H - 0.5) * Math.sin(ld)));
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let r = 0,
        g = 0,
        b = 0;
      for (let sy = 0; sy < ss; sy++)
        for (let sx = 0; sx < ss; sx++) {
          const px = x + (sx + 0.5) / ss,
            py = y + (sy + 0.5) / ss;
          let lin: number[] | undefined;
          if (!o.noCard && o.solid) lin = solidColour(px, py);
          else if (!o.noCard) {
            const d = Mi[6] * px + Mi[7] * py + Mi[8];
            const u = (Mi[0] * px + Mi[1] * py + Mi[2]) / d;
            const v = (Mi[3] * px + Mi[4] * py + Mi[5]) / d;
            if (
              o.topFace &&
              u >= 0 &&
              u <= plan.width &&
              v < 0 &&
              v >= -o.topFace.depth
            )
              lin = topColour(u);
            else if (u >= 0 && u <= plan.width && v >= 0 && v <= plan.height)
              lin = faceColour(u, v);
            else if (
              u >= -CARD.footSide &&
              u <= plan.width + CARD.footSide &&
              v > plan.height &&
              v < plan.height + CARD.footFront
            )
              lin = foot;
          }
          if (!lin) lin = bgLin(px, py);
          const L = light(px, py);
          r += lin[0] * L;
          g += lin[1] * L;
          b += lin[2] * L;
        }
      const i = (y * W + x) * 3;
      buf[i] = r / (ss * ss);
      buf[i + 1] = g / (ss * ss);
      buf[i + 2] = b / (ss * ss);
    }
  // camera blur (separable Gaussian) in linear light
  let src = buf;
  if ((o.blur ?? 0.7) > 0) {
    const sg = o.blur ?? 0.7;
    const rr = Math.ceil(3 * sg);
    const k = Array.from({ length: 2 * rr + 1 }, (_, i) =>
      Math.exp(-((i - rr) ** 2) / (2 * sg * sg)),
    );
    const ks = k.reduce((a, b) => a + b, 0);
    const tmp = new Float32Array(buf.length);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        for (let c = 0; c < 3; c++) {
          let s = 0;
          for (let i = -rr; i <= rr; i++)
            s +=
              k[i + rr] *
              buf[(y * W + Math.min(W - 1, Math.max(0, x + i))) * 3 + c];
          tmp[(y * W + x) * 3 + c] = s / ks;
        }
    const out = new Float32Array(buf.length);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        for (let c = 0; c < 3; c++) {
          let s = 0;
          for (let i = -rr; i <= rr; i++)
            s +=
              k[i + rr] *
              tmp[(Math.min(H - 1, Math.max(0, y + i)) * W + x) * 3 + c];
          out[(y * W + x) * 3 + c] = s / ks;
        }
    src = out;
  }
  const data = new Uint8ClampedArray(W * H * 4);
  const noise = o.noise ?? 0;
  const gauss = () => {
    const a = Math.max(1e-9, rand()),
      b = rand();
    return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * b);
  };
  const enc = (c: number) => {
    const v = Math.min(1, Math.max(0, c));
    return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  };
  void linToHex;
  for (let i = 0; i < W * H; i++) {
    for (let c = 0; c < 3; c++)
      data[i * 4 + c] =
        enc(src[i * 3 + c]) * 255 + (noise ? gauss() * noise : 0);
    data[i * 4 + 3] = 255;
  }
  let image: ImageLike = { width: W, height: H, data };
  if (o.jpegQuality) {
    const enc2 = jpeg.encode(
      { data: Buffer.from(data.buffer), width: W, height: H },
      o.jpegQuality,
    );
    const dec = jpeg.decode(enc2.data, { useTArray: true });
    image = { width: W, height: H, data: dec.data };
  }
  return { image, corners, ms: performance.now() - t0 };
}

export type NonCard =
  | 'noise'
  | 'gradient'
  | 'stripes'
  | 'barcode'
  | 'checker'
  | 'grid'
  | 'blocks'
  | 'paper'
  | 'table';

/** Images that are not a card but have edges, stripes or texture (the detector must refuse them). */
export function renderNonCard(
  kind: NonCard,
  seed = 1,
  W = 1200,
  H = 900,
): ImageLike {
  const r = rng(seed * 7919 + 13);
  const data = new Uint8ClampedArray(W * H * 4);
  const n1 = valueNoise(seed + 3, 30),
    n2 = valueNoise(seed + 9, 7);
  const ang = r() * Math.PI;
  const ca = Math.cos(ang),
    sa = Math.sin(ang);
  const period = 20 + r() * 80;
  const bars: number[] = [];
  for (let x = 0, v = 0; x < 3000; x += 6 + r() * 60, v ^= 1) bars.push(x, v);
  const rects = Array.from({ length: 30 }, () => ({
    x: r() * W,
    y: r() * H,
    w: 20 + r() * 200,
    h: 20 + r() * 150,
    l: r() * 255,
  }));
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const a = x * ca + y * sa,
        b = -x * sa + y * ca;
      let v = 128;
      switch (kind) {
        case 'noise':
          v = r() * 255;
          break;
        case 'gradient':
          v = 40 + (x / W) * 180 + (y / H) * 30;
          break;
        case 'stripes':
          v = Math.floor(a / (period / 2)) % 2 ? 30 : 225;
          break;
        case 'barcode': {
          let cur = 0;
          for (let i = 0; i < bars.length; i += 2)
            if (a + 1500 >= bars[i]) cur = bars[i + 1];
          v = cur ? 30 : 225;
          break;
        }
        case 'checker':
          v =
            (Math.floor(a / (period / 2)) + Math.floor(b / (period / 2))) % 2
              ? 30
              : 225;
          break;
        case 'grid':
          v = a % period < 3 || b % period < 3 ? 40 : 215;
          break;
        case 'blocks': {
          v = 200;
          for (const q of rects)
            if (x > q.x && x < q.x + q.w && y > q.y && y < q.y + q.h) v = q.l;
          break;
        }
        case 'paper':
          v = 215 + 6 * (n1(x, y) - 0.5);
          break;
        case 'table':
          v = 110 + 60 * (n1(x, y) - 0.5) + 40 * (n2(x, y) - 0.5);
          break;
      }
      const i = (y * W + x) * 4;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v * 0.95;
      data[i + 3] = 255;
    }
  return { width: W, height: H, data };
}

/** Nearest-neighbour upscale by an integer factor (a 12 MP photo for timing from a smaller render). */
export function upscale(img: ImageLike, k: number): ImageLike {
  const W = img.width * k,
    H = img.height * k;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const s = (Math.floor(y / k) * img.width + Math.floor(x / k)) * 4;
      const d = (y * W + x) * 4;
      for (let c = 0; c < 4; c++) data[d + c] = img.data[s + c] as number;
    }
  return { width: W, height: H, data };
}
