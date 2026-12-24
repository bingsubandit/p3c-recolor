// Synthetic photos of the 3C job-1 sessions for tests and the rehearsal (test support only, never imported by the app):
// planar scenes rendered through one homography (a tilted, slightly rotated camera), linear float pixels with Gaussian noise,
// clicks placed at the true corners plus click noise. The scene's true values come from a `SynthTruth` supplied by the caller
// (a toy in the unit tests, the forward model in the rehearsal), so what the intake reads can be compared with what was planted.
import type { RGB } from '../../color';
import { mulberry32 } from '../../benchmark/lightUtil';
import type { ImageLike } from '../measure';
import type { Corners } from '../cardMeasure';
import type { FaceClicks } from '../tops/topsReadout';
import {
  MANIFEST_SCHEMA,
  maskWindowCentre,
  type Layout,
  type Manifest,
  type PhotoSpec,
} from './s3cIntake';

export interface SynthTruth {
  /** linear reference-relative-model reflectance factor of a coupon over a board */
  refl: (name: string, over: 'K' | 'W') => RGB;
  /** backlit transmittance per channel of a coupon */
  T: (name: string) => RGB;
  /** diffuser reflectance per channel (frame 4) */
  rd: RGB;
}

export interface SynthOptions {
  seed: number;
  /** pixel noise sd, linear */
  noise: number;
  /** click noise sd, px (each of the two click sets) */
  clickSigma: number;
  /** exposure of the front-lit frames (W board reads gain x 0.85) */
  gain: number;
  /** open-window level of the backlit frames (fraction of full scale) */
  openLevel: number;
  /** dark level (ambient + black level) of the backlit frames */
  dark: number;
  /** flare in the blocked region, share of open */
  flare: number;
  /** sd of the frame-to-frame drift factor of the backlight */
  driftSd: number;
  /** a grey card in the frame-4 and reflected photos */
  greyCard: boolean;
  /** stray light on the K board in frame 4 (share of W) */
  kStray: number;
  /** veiling glare in frame 4 as v = V / (gain x r_W): an additive offset on every region (window, W, K, mask, grey card) */
  glare?: number;
  /** the same offset on the window and the mask only (the K and W boards unaffected): glare that differs at the window */
  glareNear?: number;
  /** per-photo exposure override (a clipped or too dark frame) */
  gainOf?: Record<string, number>;
  /** photos to leave out of the session */
  omit?: string[];
  /** render only the photos whose id passes (the others are left out of the manifest too; saves time in tests) */
  only?: (id: string) => boolean;
  /** pixels per mm */
  pxPerMm?: number;
}
export const SYNTH_DEFAULTS: SynthOptions = {
  seed: 1,
  noise: 0.002,
  clickSigma: 0.5,
  gain: 0.9,
  openLevel: 0.7,
  dark: 0.004,
  flare: 0.001,
  driftSd: 0.004,
  greyCard: true,
  kStray: 0.001,
};

type Mat9 = number[];
/** mm to px: a rotation of 2 degrees, scale, offset, and a mild perspective. */
function homography(pxPerMm: number): number[] {
  const th = (2 * Math.PI) / 180;
  return [
    pxPerMm * Math.cos(th),
    -pxPerMm * Math.sin(th),
    30,
    pxPerMm * Math.sin(th),
    pxPerMm * Math.cos(th),
    24,
    2e-5,
    1e-5,
  ];
}
function inverse(H: number[]): Mat9 {
  const [a, b, c, d, e, f, g, h] = H;
  const A = [a, b, c, d, e, f, g, h, 1];
  const det =
    A[0] * (A[4] * A[8] - A[5] * A[7]) -
    A[1] * (A[3] * A[8] - A[5] * A[6]) +
    A[2] * (A[3] * A[7] - A[4] * A[6]);
  return [
    (A[4] * A[8] - A[5] * A[7]) / det,
    (A[2] * A[7] - A[1] * A[8]) / det,
    (A[1] * A[5] - A[2] * A[4]) / det,
    (A[5] * A[6] - A[3] * A[8]) / det,
    (A[0] * A[8] - A[2] * A[6]) / det,
    (A[2] * A[3] - A[0] * A[5]) / det,
    (A[3] * A[7] - A[4] * A[6]) / det,
    (A[1] * A[6] - A[0] * A[7]) / det,
    (A[0] * A[4] - A[1] * A[3]) / det,
  ];
}
const proj = (H: number[], x: number, y: number) => {
  const d = H[6] * x + H[7] * y + 1;
  return {
    x: (H[0] * x + H[1] * y + H[2]) / d,
    y: (H[3] * x + H[4] * y + H[5]) / d,
  };
};

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
const inside = (r: Rect, x: number, y: number) =>
  x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;

export class Scene {
  readonly H: number[];
  readonly Hi: Mat9;
  readonly w: number;
  readonly h: number;
  private rnd: () => number;
  private o: SynthOptions;
  constructor(
    w: number,
    h: number,
    pxPerMm: number,
    rnd: () => number,
    o: SynthOptions,
  ) {
    this.w = w;
    this.h = h;
    this.rnd = rnd;
    this.o = o;
    this.H = homography(pxPerMm);
    this.Hi = inverse(this.H);
  }
  gauss(): number {
    return (
      Math.sqrt(-2 * Math.log(this.rnd() + 1e-12)) *
      Math.cos(2 * Math.PI * this.rnd())
    );
  }
  /** a table of standard normal draws, reused with a random start (per-pixel Box-Muller is too slow for full photos) */
  private static table: Float32Array | null = null;
  private noiseTable(): Float32Array {
    if (!Scene.table) {
      const t = new Float32Array(1 << 20);
      for (let i = 0; i < t.length; i++) t[i] = this.gauss();
      Scene.table = t;
    }
    return Scene.table;
  }
  render(paint: (x: number, y: number) => RGB): ImageLike {
    const tab = this.noiseTable();
    let ti = Math.floor(this.rnd() * tab.length);
    const f32 = new Float32Array(this.w * this.h * 4);
    const d8 = new Uint8ClampedArray(this.w * this.h * 4);
    for (let py = 0; py < this.h; py++)
      for (let px = 0; px < this.w; px++) {
        const X = px + 0.5,
          Y = py + 0.5;
        const dd = this.Hi[6] * X + this.Hi[7] * Y + this.Hi[8];
        const x = (this.Hi[0] * X + this.Hi[1] * Y + this.Hi[2]) / dd;
        const y = (this.Hi[3] * X + this.Hi[4] * Y + this.Hi[5]) / dd;
        const v = paint(x, y);
        const k = (py * this.w + px) * 4;
        for (let c = 0; c < 3; c++) {
          ti = (ti + 1) & (tab.length - 1);
          const n = Math.max(0, v[c] + this.o.noise * tab[ti]);
          f32[k + c] = n;
          const s = n <= 0.0031308 ? 12.92 * n : 1.055 * n ** (1 / 2.4) - 0.055;
          d8[k + c] = Math.round(Math.min(1, s) * 255);
        }
        f32[k + 3] = 1;
        d8[k + 3] = 255;
      }
    return {
      width: this.w,
      height: this.h,
      data: d8,
      linear: true,
      dataF32: f32,
    };
  }
  /** the face's four corners in click order (top left, top right, bottom right, bottom left), clicked twice with noise */
  clicks(r: Rect): FaceClicks {
    const pts = [
      [r.x0, r.y0],
      [r.x1, r.y0],
      [r.x1, r.y1],
      [r.x0, r.y1],
    ].map(([x, y]) => proj(this.H, x, y));
    const noisy = () =>
      pts.map((p) => ({
        x: p.x + this.o.clickSigma * this.gauss(),
        y: p.y + this.o.clickSigma * this.gauss(),
      })) as Corners;
    return { first: noisy(), repeat: noisy() };
  }
}

const scale = (v: RGB, k: number): RGB => [v[0] * k, v[1] * k, v[2] * k];
const add = (v: RGB, k: number): RGB => [v[0] + k, v[1] + k, v[2] + k];
const grey = (v: number): RGB => [v, v, v];

/** Board reflectances of the model's convention (the rig's boards) and the grey card's field. */
export const BOARD_K = 0.022;
export const BOARD_W = 0.85;

interface Placed {
  name: string;
  rect: Rect;
}

/**
 * A whole session: reflected photos (three coupon groups, over K and over W, twice each), the open flat field, the
 * samples and dark frames of two backlit groups (twice each), and frame 4 (front-lit and dark). Returns the manifest
 * (with the true clicks) and the images by photo id.
 */
export function makeSession(
  layout: Layout,
  truth: SynthTruth,
  options: Partial<SynthOptions> = {},
  rehearsal = true,
): {
  manifest: Manifest;
  images: Map<string, ImageLike>;
  groups: Record<string, string[]>;
} {
  const o: SynthOptions = { ...SYNTH_DEFAULTS, ...options };
  const rnd = mulberry32(o.seed);
  const ppm = o.pxPerMm ?? 3;
  const tiles = layout.coupons.filter((c) => c.kind === 'tile');
  const byMat = (m: string) =>
    tiles.filter((c) => c.name.includes(`${m} PETG`));
  const mist = tiles.filter((c) => c.name.includes('Mist Black'));
  const groups: Record<string, string[]> = {
    g1: byMat('clear')
      .filter((c) => c.thicknessMm <= 6)
      .map((c) => c.name),
    g2: byMat('teal')
      .filter((c) => c.thicknessMm <= 4)
      .map((c) => c.name),
    g3: tiles
      .filter(
        (c) =>
          (c.name.includes('clear PETG') && c.thicknessMm > 6) ||
          (c.name.includes('teal PETG') && c.thicknessMm > 4),
      )
      .map((c) => c.name),
    g4: mist.slice(0, 4).map((c) => c.name),
    g5: mist.slice(4).map((c) => c.name),
  };
  const sideOf = (n: string) =>
    layout.coupons.find((c) => c.name === n)!.sideMm;
  const images = new Map<string, ImageLike>();
  const photos: PhotoSpec[] = [];
  const omit = new Set(o.omit ?? []);
  const want = (id: string) => !omit.has(id) && (o.only ? o.only(id) : true);
  const gainFor = (id: string, d: number) => o.gainOf?.[id] ?? d;
  const push = (spec: PhotoSpec, img: ImageLike) => {
    photos.push(spec);
    images.set(spec.id, img);
  };

  // ---- reflected: boards K at x 0..100 and W at x 110..210, 60 mm deep
  const boardK: Rect = { x0: 0, y0: 0, x1: 100, y1: 60 };
  const boardW: Rect = { x0: 110, y0: 0, x1: 210, y1: 60 };
  const refK: Rect = { x0: 4, y0: 42, x1: 40, y1: 58 };
  const refW: Rect = { x0: 114, y0: 42, x1: 150, y1: 58 };
  const greyR: Rect = { x0: 30, y0: 66, x1: 62, y1: 98 };
  for (const [g, names] of Object.entries(groups)) {
    if (names.length === 0) continue;
    for (const rep of [1, 2])
      for (const over of ['K', 'W'] as const) {
        const id = `refl_${g}_${over}_${rep}`;
        if (!want(id)) continue;
        const gain = gainFor(id, o.gain);
        const scene = new Scene(210 * ppm + 120, 100 * ppm + 80, ppm, rnd, o);
        const base = over === 'K' ? boardK.x0 : boardW.x0;
        let x = base + 4;
        const placed: Placed[] = names.map((n) => {
          const s = sideOf(n);
          const y0 = 10 + rnd() * 2;
          const r = { x0: x, y0, x1: x + s, y1: y0 + s };
          x += s + 3;
          return { name: n, rect: r };
        });
        const paint = (px: number, py: number): RGB => {
          const light = gain * (1 + 0.004 * ((px - 100) / 100));
          for (const p of placed)
            if (inside(p.rect, px, py))
              return scale(truth.refl(p.name, over), light);
          if (inside(refK, px, py) || inside(boardK, px, py))
            return grey(BOARD_K * light);
          if (inside(refW, px, py) || inside(boardW, px, py))
            return grey(BOARD_W * light);
          if (inside(greyR, px, py) && o.greyCard) return grey(0.18 * light);
          return grey(0.3 * light);
        };
        const img = scene.render(paint);
        const clicks: Record<string, FaceClicks> = {
          'ref:K': scene.clicks(refK),
          'ref:W': scene.clicks(refW),
          ...(o.greyCard ? { grey: scene.clicks(greyR) } : {}),
        };
        for (const p of placed)
          clicks[`coupon:${p.name}`] = scene.clicks(p.rect);
        push(
          {
            id,
            file: `${id}.dng`,
            frame: 'reflected',
            group: g,
            repeat: rep,
            over,
            clicks,
          },
          img,
        );
      }
  }

  // ---- backlit: the mask 100 x 84 at the origin, refs beside it for frame 4
  const maskR: Rect = {
    x0: 0,
    y0: 0,
    x1: layout.mask.sizeMm[0],
    y1: layout.mask.sizeMm[1],
  };
  const half = layout.mask.windowMm / 2;
  const winRects: Rect[] = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => {
    const [cx, cy] = maskWindowCentre(layout, i);
    return { x0: cx - half, y0: cy - half, x1: cx + half, y1: cy + half };
  });
  const winRect = (i: number): Rect => winRects[i];
  const lightField = (x: number) => o.openLevel * (1 + 0.004 * ((x - 50) / 50));
  const maskScene = () =>
    new Scene(160 * ppm + 120, 90 * ppm + 80, ppm, rnd, o);
  const maskPhoto = (
    id: string,
    kind: 'open' | 'dark' | 'samples',
    placement: Record<string, string>,
    group?: string,
    rep?: number,
  ) => {
    if (!want(id)) return;
    const scene = maskScene();
    const drift = 1 + o.driftSd * scene.gauss();
    const back = kind === 'dark' ? 0 : 1;
    const winOf = (px: number, py: number) => {
      for (let i = 0; i < 9; i++) if (inside(winRects[i], px, py)) return i;
      return undefined;
    };
    const paint = (px: number, py: number): RGB => {
      const i = winOf(px, py);
      const amb = o.dark;
      if (i === undefined) {
        if (!inside(maskR, px, py)) return grey(amb);
        return grey(
          amb +
            back * o.flare * lightField(px) * (kind === 'samples' ? 1 : 0.8),
        );
      }
      const name = placement[String(i)];
      const T: RGB =
        kind === 'open' || name === undefined || name === 'open'
          ? [1, 1, 1]
          : truth.T(name);
      const amb2 = name && name !== 'open' ? amb + 0.002 : amb;
      const O = lightField(px);
      return add(scale(T, back * O * (kind === 'samples' ? drift : 1)), amb2);
    };
    const img = scene.render(paint);
    const clicks = { mask: scene.clicks(maskR) };
    push(
      {
        id,
        file: `${id}.dng`,
        frame: kind,
        group,
        repeat: rep,
        placement: kind === 'open' ? undefined : placement,
        clicks,
      },
      img,
    );
  };
  maskPhoto('open_1', 'open', {});
  const bl = [names8(tiles, 0, 8), names8(tiles, 8, 16)];
  bl.forEach((names, gi) => {
    if (names.length === 0) return;
    const placement: Record<string, string> = {};
    // window 4 (the centre) is the open control; coupons fill the others in order
    const wins = [0, 1, 2, 3, 5, 6, 7, 8];
    names.forEach((n, k) => (placement[String(wins[k])] = n));
    placement['4'] = 'open';
    const g = `b${gi + 1}`;
    for (const rep of [1, 2]) {
      maskPhoto(`samples_${g}_${rep}`, 'samples', placement, g, rep);
      maskPhoto(`dark_${g}_${rep}`, 'dark', placement, g, rep);
    }
  });

  // ---- frame 4: the mask, bare K and W regions and the grey card beside it
  const rK: Rect = { x0: 106, y0: 0, x1: 142, y1: 16 };
  const rW: Rect = { x0: 106, y0: 22, x1: 142, y1: 38 };
  const rG: Rect = { x0: 106, y0: 44, x1: 142, y1: 60 };
  for (const kind of ['rdFront', 'rdDark'] as const) {
    const id = kind === 'rdFront' ? 'rd_front' : 'rd_dark';
    if (!want(id)) continue;
    const scene = maskScene();
    const front = kind === 'rdFront';
    const g = gainFor(id, o.gain);
    const paint = (px: number, py: number): RGB => {
      const d4 = 0.003;
      if (!front) return grey(d4);
      const light = g * (1 + 0.004 * ((px - 50) / 100));
      const all = (o.glare ?? 0) * BOARD_W * light;
      const near = all + (o.glareNear ?? 0) * BOARD_W * light;
      for (let i = 0; i < 9; i++)
        if (inside(winRect(i), px, py))
          return add(scale(truth.rd, light), near + d4);
      if (inside(maskR, px, py)) return add(grey(BOARD_K * light + near), d4);
      if (inside(rK, px, py))
        return add(
          grey(BOARD_K * light + o.kStray * BOARD_W * light + all),
          d4,
        );
      if (inside(rW, px, py)) return add(grey(BOARD_W * light + all), d4);
      if (inside(rG, px, py) && o.greyCard)
        return add(grey(0.18 * light + all), d4);
      return add(grey(0.3 * light), d4);
    };
    const img = scene.render(paint);
    const clicks: Record<string, FaceClicks> = {
      mask: scene.clicks(maskR),
      'ref:K': scene.clicks(rK),
      'ref:W': scene.clicks(rW),
      ...(o.greyCard ? { grey: scene.clicks(rG) } : {}),
    };
    push({ id, file: `${id}.dng`, frame: kind, clicks }, img);
  }
  return {
    manifest: {
      schema: MANIFEST_SCHEMA,
      rehearsal,
      blackLevel: [0, 0, 0],
      photos,
    },
    images,
    groups,
  };
}

/** Coupon names of the backlit groups: tiles in layout order, `from` to `to` (exclusive). */
function names8(tiles: { name: string }[], from: number, to: number): string[] {
  return tiles.slice(from, to).map((c) => c.name);
}
