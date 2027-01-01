// Measuring a photo of the calibration card (card.ts). The user marks the card's four outer corners; a
// homography from the card face (mm) to the photo places every sample window from the layout. Each cell is
// normalised two-point ('kw', normalizeLin) with black and white read over the same rows of the card (same height,
// so a vertical lighting gradient cancels). The white at a cell comes from the row's white strips around it (`whiteAt`).
// The black at a cell is interpolated (in ln) between the two black strips that enclose it (`blackAt`): sheen on a
// strip's surface can fade across the patch, so one strip's level is not the patch's. The card-wide references, which give the K and W nubs and serve a set without a
// black or a white (paper), are the black strips' full-height readings and the white strips' row readings.
// A white strip is judged and read only on the row windows that are used (rows with a readable patch): a shadow
// elsewhere on the strip (the light falls off steeply near the foot) says nothing about a window that is not read.
// Measurement guards (set N Amendment 5, guards.ts): a window whose position error (from the corners' covariance) can
// carry it off its patch (G3), that straddles an edge (G4) or is clipped (G5) is not read; a cell whose own black or
// white strip is flawed is NOT filled in from the card's other strips (Maia, Dec 13: decisions only from correct
// data): the cell is unreadable and the photo has to be retaken.
import { linearToSrgb, srgbToLinear, type RGB } from '../color';
import {
  CLIP_LIN,
  DEFAULT_BLACK_BASE,
  DEFAULT_WHITE_BASE,
  MAX_NUB_BLACK,
  NORM_LABEL,
  W_BLEED,
  chooseNorm,
  diagnoseBands,
  WHITE_CLIPPED_TEXT,
  normalizeLin,
  relativeToRefs,
  paperHalf,
  samplePatch,
  type Anchors,
  type ImageLike,
  type MeasuredNub,
  type Pt,
  type RowMeasurement,
} from './measure';
import {
  HAND_CLICK_SIGMA_PX,
  MAD_TO_SIGMA,
  MEDIAN_SE_FACTOR,
  PIX_CORR,
  clippingTest,
  containment,
  containmentZ,
  insetPx,
  maxSemiAxis,
  normalUpper,
  GUARD_ALPHA,
  propagate2,
  homogeneity,
  type Containment,
  type WindowSample,
} from './guards';
import { median } from './stats';
import { encodedToLinearSrgb } from './photoDecode';
import { CARD } from './cardGeometry';
import type { CardPlan } from './card';
import type { QualityIssue } from './photoQuality';
import { LOW_CONTRAST_MESSAGE } from './lowContrastMessage';
import { EXPOSURE_NOTE } from './photoText';

/** Corners in click order: top left, top right, bottom right, bottom left (as seen in the photo). */
export type Corners = [Pt, Pt, Pt, Pt];

export interface CardShot {
  image: ImageLike;
  corners: Corners;
  paper?: Pt;
  /** the user marked a reference as unusable */
  missing?: { black?: boolean; white?: boolean };
  /**
   * Covariance (px^2, 8 x 8: x0 y0 x1 y1 ...) of the four corners: the detector's own (CardDetection.cov) when the
   * corners are its result. Absent: the corners were placed by hand, each coordinate independent with
   * HAND_CLICK_SIGMA_PX (clicks.ts: an unsnapped or hand click, 1.5 px).
   */
  cornerCov?: number[][];
}

// ---- homography -----------------------------------------------------------------------------------

/** 3x3 projective map as 8 numbers (h33 = 1): (u, v) card mm to photo px. */
export type Homography = number[];

/** Solve the 4-point DLT for the card rectangle [0,w] x [0,h] -> the four clicked corners. */
export function cardHomography(
  w: number,
  h: number,
  c: Corners,
): Homography | null {
  const src: [number, number][] = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ];
  const A: number[][] = [];
  src.forEach(([u, v], i) => {
    const { x, y } = c[i];
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x, x]);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y, y]);
  });
  // Gaussian elimination with partial pivoting
  const n = 8;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++)
      if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    if (Math.abs(A[p][i]) < 1e-12) return null;
    [A[i], A[p]] = [A[p], A[i]];
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = A[r][i] / A[i][i];
      for (let k = i; k <= n; k++) A[r][k] -= f * A[i][k];
    }
  }
  return A.map((row, i) => row[n] / row[i]);
}

export function project(H: Homography, u: number, v: number): Pt {
  const d = H[6] * u + H[7] * v + 1;
  return {
    x: (H[0] * u + H[1] * v + H[2]) / d,
    y: (H[3] * u + H[4] * v + H[5]) / d,
  };
}

/** A window on the card face, mm. */
export interface Win {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

/** Linear sRGB of one pixel (nearest), honouring RAW floats and the colour space like samplePatch. */
function pixelLin(img: ImageLike, x: number, y: number): RGB {
  const px = Math.min(img.width - 1, Math.max(0, Math.round(x)));
  const py = Math.min(img.height - 1, Math.max(0, Math.round(y)));
  const i = (py * img.width + px) * 4;
  const f32 = img.linear ? img.dataF32 : undefined;
  if (f32) return [f32[i], f32[i + 1], f32[i + 2]];
  if (img.colorSpace && img.colorSpace !== 'srgb')
    return encodedToLinearSrgb(
      img.data[i],
      img.data[i + 1],
      img.data[i + 2],
      img.colorSpace,
    );
  return [
    srgbToLinear(img.data[i] / 255),
    srgbToLinear(img.data[i + 1] / 255),
    srgbToLinear(img.data[i + 2] / 255),
  ];
}

/** Whether a pixel holds no colour at all, in the decoded values (before any conversion that could round). */
function isGrey(img: ImageLike, x: number, y: number): boolean {
  const px = Math.min(img.width - 1, Math.max(0, Math.round(x)));
  const py = Math.min(img.height - 1, Math.max(0, Math.round(y)));
  const i = (py * img.width + px) * 4;
  const d = (img.linear && img.dataF32) || img.data;
  return d[i] === d[i + 1] && d[i] === d[i + 2];
}

/** What a card window reads: its median colour, and what guards G4 and G5 need. */
export interface WinRead {
  med: RGB;
  /** linear luma of each grid point with its distance (card mm) to the window's nearest edge */
  luma: WindowSample[];
  /** share of grid points with any channel at or above CLIP_LIN */
  clipFrac: number;
  /** photo pixels in the window (its projected area) and photo pixels per grid point */
  areaPx: number;
  pxPerSample: number;
  /** quantisation step of the luma (linear units): one 8-bit level at the window's brightness; 0 for float data */
  lumaLsb: number;
  /** every sampled pixel has R = G = B as decoded */
  grey: boolean;
}

/** Read the photo pixels of a card window (a grid of points through the homography; about 1.5 px apart). */
export function readWin(img: ImageLike, H: Homography, w: Win): WinRead {
  const a = project(H, w.u0, w.v0),
    b = project(H, w.u1, w.v0),
    c = project(H, w.u1, w.v1),
    d = project(H, w.u0, w.v1);
  const side = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y);
  const nu = Math.min(
    48,
    Math.max(3, Math.ceil(Math.max(side(a, b), side(d, c)) / 1.5)),
  );
  const nv = Math.min(
    48,
    Math.max(3, Math.ceil(Math.max(side(a, d), side(b, c)) / 1.5)),
  );
  const ch: number[][] = [[], [], []];
  const luma: WindowSample[] = [];
  let clip = 0;
  let grey = true;
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const u = w.u0 + ((i + 0.5) / nu) * (w.u1 - w.u0),
        v = w.v0 + ((j + 0.5) / nv) * (w.v1 - w.v0);
      const p = project(H, u, v);
      const l = pixelLin(img, p.x, p.y);
      grey &&= isGrey(img, p.x, p.y);
      for (let k = 0; k < 3; k++) ch[k].push(l[k]);
      if (l.some((x) => x >= CLIP_LIN)) clip++;
      luma.push({
        d: Math.min(u - w.u0, w.u1 - u, v - w.v0, w.v1 - v),
        s: u - (w.u0 + w.u1) / 2,
        t: v - (w.v0 + w.v1) / 2,
        l: 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2],
      });
    }
  const n = nu * nv;
  const areaPx =
    Math.abs(
      [a, b, c, d].reduce((s, p, i) => {
        const q = [a, b, c, d][(i + 1) % 4];
        return s + (p.x * q.y - q.x * p.y);
      }, 0),
    ) / 2;
  const mLuma = median(luma.map((p) => p.l));
  const e0 = linearToSrgb(Math.max(0, Math.min(1, mLuma)));
  const lumaLsb =
    img.linear && img.dataF32
      ? 0
      : Math.abs(srgbToLinear(Math.min(1, e0 + 1 / 255)) - srgbToLinear(e0));
  return {
    med: ch.map((v) => median(v)) as RGB,
    luma,
    lumaLsb,
    clipFrac: clip / n,
    areaPx,
    pxPerSample: Math.max(1, areaPx / n),
    grey,
  };
}

/** Median linear colour of the photo pixels of a card window (a grid of points through the homography). */
export function sampleWin(img: ImageLike, H: Homography, w: Win): RGB {
  return readWin(img, H, w).med;
}

/** Size in photo px of a window (the smaller side, from its centre lines). */
export function winPx(H: Homography, w: Win): number {
  const um = (w.u0 + w.u1) / 2,
    vm = (w.v0 + w.v1) / 2;
  const wd = Math.hypot(
    project(H, w.u1, vm).x - project(H, w.u0, vm).x,
    project(H, w.u1, vm).y - project(H, w.u0, vm).y,
  );
  const ht = Math.hypot(
    project(H, um, w.v1).x - project(H, um, w.v0).x,
    project(H, um, w.v1).y - project(H, um, w.v0).y,
  );
  return Math.min(wd, ht);
}

// ---- windows --------------------------------------------------------------------------------------

/** Window of a strip at the rows [v0, v1]: centred, `CARD.kWindowW` (1.2 mm) wide for black, `CARD.wWindowW` (2 mm) for white. */
export function stripWin(
  s: { kind: 'black' | 'white'; u0: number; u1: number },
  v0: number,
  v1: number,
): Win {
  const half = (s.kind === 'black' ? CARD.kWindowW : CARD.wWindowW) / 2;
  const m = (s.u0 + s.u1) / 2;
  return { u0: m - half, u1: m + half, v0, v1 };
}

/** The measured patch of a cell: the CARD.patch square at its centre. */
export function cellWin(c: {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}): Win {
  const um = (c.u0 + c.u1) / 2,
    vm = (c.v0 + c.v1) / 2,
    h = CARD.patch / 2;
  return { u0: um - h, u1: um + h, v0: vm - h, v1: vm + h };
}

/** The strips beside a cell (plan.strips index = column, column + 1): its black one and its white one. */
export function cellStrips(plan: CardPlan, col: number) {
  const a = plan.strips[col],
    b = plan.strips[col + 1];
  return a.kind === 'black' ? { k: a, w: b } : { k: b, w: a };
}

/** One white strip's reading on a row: position, linear colour and the relative standard error of its median. */
export interface WhitePoint {
  u: number;
  rgb: RGB;
  relErr: number;
}

/** The two points (ascending u) whose line gives the value at `at`: the ones around it, else the two nearest. */
function pairAt(pts: readonly { u: number }[], at: number): number {
  let i = 0;
  while (i < pts.length - 2 && at > pts[i + 1].u) i++;
  return i;
}

/**
 * The weight of each point's y in the white at `at`, points in ascending u: linear interpolation between the two
 * usable strips around `at` (across the gap when a strip between them is missing); beyond the first or last usable
 * strip, the line of the two strips at that end, continued (extrapolation, whose error `whiteRelVar` makes grow
 * with the distance). One point: its value.
 */
export function whiteWeights(
  pts: readonly { u: number }[],
  at: number,
): number[] {
  const w = pts.map(() => 0);
  if (pts.length < 2) return w.map(() => 1);
  const i = pairAt(pts, at);
  const t = (at - pts[i].u) / (pts[i + 1].u - pts[i].u);
  w[i] = 1 - t;
  w[i + 1] = t;
  return w;
}

/** The white at `at` from the points (ascending u) of a row; none: NaN. */
export function whiteAt(
  pts: readonly { u: number; y: number }[],
  at: number,
): number {
  const w = whiteWeights(pts, at);
  return pts.length ? pts.reduce((a, p, i) => a + w[i] * p.y, 0) : NaN;
}

/**
 * The variance, in units of sigma^2, of the white at `at` about the truth there, under the model of `whiteRelVar`:
 * between two strips at distances a and b, a b / (a + b) (a Brownian bridge); beyond the end by a, with the two end
 * strips d apart, a (a + d) / d (the field's own step, a, plus the slope carried on from those two, (a / d)^2 d);
 * with one strip, a.
 */
function whiteSpread(pts: readonly { u: number }[], at: number): number {
  if (pts.length < 2) return Math.abs(at - pts[0].u);
  const i = pairAt(pts, at);
  const a = at - pts[i].u,
    b = pts[i + 1].u - at;
  const d = a + b;
  if (a >= 0 && b >= 0) return (a * b) / d;
  const beyond = -Math.min(a, b);
  return (beyond * (beyond + d)) / d;
}

/**
 * Relative variance, per channel, of the white read at `at` from the row `pts`. Model (universal kriging with a
 * linear drift): along a row ln W is a linear trend of the light plus a random field with a linear variogram of
 * slope sigma^2, and each strip is read with its sampling error. The trend cancels in the difference r of a strip
 * from the line of its two neighbours, whose variance is sigma^2 a b / (a + b) plus the sampling errors carried
 * through that line: sigma^2 is the mean of (r^2 - sampling) / (a b / (a + b)) over every such triple of the card's
 * rows (`rows`; not below 0). The variance is sigma^2 `whiteSpread` plus the sampling errors through the weights.
 * Without three usable strips in any row sigma^2 cannot be estimated and only the sampling errors are known.
 */
export function whiteRelVar(
  rows: readonly (readonly WhitePoint[])[],
  pts: readonly WhitePoint[],
  at: number,
): RGB {
  const sampling = (of: readonly WhitePoint[], u: number) =>
    whiteWeights(of, u).reduce((s, w, i) => s + (w * of[i].relErr) ** 2, 0);
  const sum: RGB = [0, 0, 0];
  let n = 0;
  for (const row of rows)
    for (let i = 1; i + 1 < row.length; i++) {
      const p = row[i],
        pair = [row[i - 1], row[i + 1]];
      for (let c = 0; c < 3; c++) {
        const fit = whiteAt(
          pair.map((q) => ({ u: q.u, y: q.rgb[c] })),
          p.u,
        );
        const r = fit > 0 ? (p.rgb[c] - fit) / fit : 0;
        sum[c] +=
          (r * r - p.relErr ** 2 - sampling(pair, p.u)) /
          whiteSpread(pair, p.u);
      }
      n++;
    }
  const s = sampling(pts, at);
  const g = whiteSpread(pts, at);
  return sum.map((v) => (n ? Math.max(0, v / n) * g : 0) + s) as RGB;
}

// ---- the black at a cell --------------------------------------------------------------------------

/** A usable black strip's reading on a row: the strip's centre (card mm) and linear colour, every channel above 0. */
export interface BlackPoint {
  u: number;
  rgb: RGB;
}

/**
 * The photo's black variogram. Model: ln K along the card is a random field with a linear variogram,
 * E[(ln K(a) - ln K(b))^2] = sigma^2 |a - b| (per channel). `rows` hold each row's usable black strips; sigma^2 is
 * the mean over all rows of the squared steps between consecutive ones, each divided by its distance (with no gap:
 * the mean squared step between neighbouring strips over their spacing). Undefined when no row has two strips.
 */
export function blackVariogram(
  rows: readonly (readonly BlackPoint[])[],
): RGB | undefined {
  const sum: RGB = [0, 0, 0];
  let n = 0;
  for (const row of rows) {
    const pts = [...row].sort((a, b) => a.u - b.u);
    for (let i = 1; i < pts.length; i++) {
      const d = pts[i].u - pts[i - 1].u;
      for (let c = 0; c < 3; c++)
        sum[c] += Math.log(pts[i].rgb[c] / pts[i - 1].rgb[c]) ** 2 / d;
      n++;
    }
  }
  return n ? (sum.map((v) => v / n) as RGB) : undefined;
}

/**
 * The black at card position `at`, from the cell's own black strip and, when usable, the black strip on the cell's
 * other side (`other`). With both: ln K is interpolated linearly in position, the best linear prediction under the
 * linear variogram, with error variance sigma^2 a b / (a + b), a and b the distances to the two strips (a Brownian
 * bridge). With the own strip alone (no other, or an own reading with no logarithm): its reading, with the variance
 * the variogram gives for its distance, sigma^2 a. Without sigma^2 no variance can be estimated and none is given.
 * `relVar` is the variance of ln K, which is the relative variance of K.
 */
export function blackAt(
  own: BlackPoint,
  other: BlackPoint | undefined,
  at: number,
  sigma2: RGB | undefined,
): { black: RGB; relVar: RGB } {
  const a = Math.abs(at - own.u);
  const two = other && own.rgb.every((v) => v > 0) ? other : undefined;
  const b = two ? Math.abs(two.u - at) : 0;
  const black = two
    ? (own.rgb.map((v, c) =>
        Math.exp((b * Math.log(v) + a * Math.log(two.rgb[c])) / (a + b)),
      ) as RGB)
    : own.rgb;
  const d = two ? (a * b) / (a + b) : a;
  return { black, relVar: (sigma2?.map((s) => s * d) ?? [0, 0, 0]) as RGB };
}

// ---- measurement ----------------------------------------------------------------------------------

export interface CardMeasurement extends RowMeasurement {
  /**
   * Cells (plan indices) that could not be read from this photo, with why in plain words: a flawed black or white
   * strip of their own (glare, clipped, uneven light, marked missing), or a measuring window that may lie off its
   * patch (G3), straddles an edge (G4) or is clipped (G5). They are left out: no other strips stand in for them.
   */
  unreadable: Map<number, string>;
  /** window sizes (px, smaller side) of the patch and of the narrowest strip window */
  patchPx: number;
  stripPx: number;
  /** a corner lies outside the photo */
  cutOff: boolean;
  /** the strips planned as black read brighter than those planned as white */
  stripsSwapped: boolean;
  /** no sampled pixel of any patch holds colour: a black-and-white photo */
  noColour: boolean;
  /** white strips read at or above the clip level (indices of plan.strips) */
  clippedStrips: number[];
  /** the guards of this photo: windows tested, and where the corners' covariance came from */
  guards: {
    windows: number;
    /** z of G3 */
    z: number;
    failedG3: number;
    failedG4: number;
    failedG5: number;
    cov: 'detector' | 'hand';
    /** largest 1-sigma position error (px) of any window corner */
    maxU: number;
  };
}

/** Plain words for the G3, G4 and G5 verdicts of a cell's windows (cardQuality shows them). */
export const GUARD_TEXT = {
  g3: 'the measuring spot may lie off its patch, because the card corners are not known precisely enough',
  g4: 'the measuring spot straddles an edge',
  g5: 'the measuring spot is over-exposed',
} as const;

export const STRIPS_SWAPPED_TEXT =
  'The black and white strips look swapped. Check that the corners match the card.';

/**
 * Whether the black strips read brighter than the white ones beyond their sampling error (one-sided, at the guards'
 * error rate): the corners then do not match the card. Only asked where the plan prints the white strips in the
 * white reference's filament and the black strips in another one; a set without white prints both dark, and its
 * strips have no expected order.
 */
function stripsReadSwapped(
  shot: CardShot,
  plan: CardPlan,
  H: Homography,
): boolean {
  const { black, white } = plan.refs;
  if (white === undefined || shot.missing?.black || shot.missing?.white)
    return false;
  const blackSlot =
    black === undefined ? plan.baseSlot : plan.nubs[black].recipe.slots[0];
  if (plan.nubs[white].recipe.slots[0] === blackSlot) return false;
  const [k, w] = (['black', 'white'] as const).map((kind) => {
    const reads = plan.strips
      .filter((s) => s.kind === kind)
      .map((s) => {
        const win = stripWin(s, CARD.patch / 2, plan.height - CARD.patch / 2);
        const m = median(readWin(shot.image, H, win).luma.map((p) => p.l));
        return { m, se: patchRelErr(shot.image, H, win) * m };
      });
    return {
      m: median(reads.map((r) => r.m)),
      se: Math.hypot(...reads.map((r) => r.se)) / reads.length,
    };
  });
  return k.m - w.m > normalUpper(GUARD_ALPHA) * Math.hypot(k.se, w.se);
}

/** Covariance of the 8 corner coordinates when each is placed independently with a standard deviation of `sigmaPx`. */
export const cornerCovOf = (sigmaPx: number): number[][] =>
  Array.from({ length: 8 }, (_, i) =>
    Array.from({ length: 8 }, (_, j) => (i === j ? sigmaPx ** 2 : 0)),
  );

/** A window to guard: the window read, the whole patch it must lie inside (card mm). */
interface GuardWin {
  key: string;
  win: Win;
  part: Win;
}

/** `stripWindowKeys` of the white strips. */
export const whiteWindowKeys = (plan: CardPlan) =>
  stripWindowKeys(plan, 'white');

/**
 * The guard (and verdict) key of each strip's window of one kind on each row with cells: `<strip>:<row>` to the key.
 * A strip beside a cell shares that cell's `k<cell>` or `w<cell>` window (a strip between two cells has two such keys
 * for the same window: one is used); one with no neighbouring cell in the row has `s<i>r<row>`.
 */
function stripWindowKeys(
  plan: CardPlan,
  kind: 'black' | 'white',
): Map<string, string> {
  const keys = new Map<string, string>();
  const cells = plan.nubs.filter((n) => n.kind === 'recipe');
  for (const n of cells) {
    const { k, w } = cellStrips(plan, n.col);
    if (k.nub < 0 || w.nub < 0) continue;
    const s = kind === 'black' ? k : w;
    const at = `${plan.strips.indexOf(s)}:${n.row}`;
    keys.set(at, `${kind[0]}${n.index}`);
  }
  const rows = new Set(cells.map((n) => n.row));
  plan.strips.forEach((s, i) => {
    if (s.kind !== kind || s.nub < 0) return;
    for (const row of rows)
      if (!keys.has(`${i}:${row}`)) keys.set(`${i}:${row}`, `s${i}r${row}`);
  });
  return keys;
}

export function measureCard(
  shot: CardShot,
  plan: CardPlan,
  bases?: { whiteBase?: RGB; blackBase?: RGB },
  /** filled with the guard verdict of every guarded window ('' = passed), by its key */
  verdicts?: Record<string, string>,
  /** filled with the usable black strips of each row read, by row */
  blacks?: Map<number, BlackPoint[]>,
): CardMeasurement {
  const img = shot.image;
  const H = cardHomography(plan.width, plan.height, shot.corners);
  if (!H)
    throw new Error('The four corners do not form a card; mark them again.');
  const stripsSwapped = stripsReadSwapped(shot, plan, H);
  const vAll = { v0: CARD.patch / 2, v1: plan.height - CARD.patch / 2 };
  const bandOf = (n: { v0: number; v1: number }) => ({
    v0: n.v0 + (CARD.cellH - CARD.patch) / 2,
    v1: n.v1 - (CARD.cellH - CARD.patch) / 2,
  });

  // ---- G3: where each window may land. The corners' covariance (the detector's, or independent hand clicks) is
  // propagated to every window corner through the homography: J is the 2 x 8 Jacobian of the corner's position in
  // the photo with respect to the 8 corner coordinates (central differences of 0.5 px, the homography is smooth).
  const covSource = shot.cornerCov ? 'detector' : 'hand';
  const cov = shot.cornerCov ?? cornerCovOf(HAND_CLICK_SIGMA_PX);
  const cornerVec = shot.corners.flatMap((p) => [p.x, p.y]);
  const shifted = cornerVec.flatMap((_, k) =>
    [0.5, -0.5].map((d) => {
      const v = cornerVec.slice();
      v[k] += d;
      return cardHomography(plan.width, plan.height, [
        { x: v[0], y: v[1] },
        { x: v[2], y: v[3] },
        { x: v[4], y: v[5] },
        { x: v[6], y: v[7] },
      ]);
    }),
  );
  const jac = (u: number, v: number): number[][] => {
    const rows: number[][] = [[], []];
    for (let k = 0; k < 8; k++) {
      const hp = shifted[2 * k],
        hm = shifted[2 * k + 1];
      if (!hp || !hm) {
        rows[0].push(0);
        rows[1].push(0);
        continue;
      }
      const a = project(hp, u, v),
        b = project(hm, u, v);
      rows[0].push(a.x - b.x);
      rows[1].push(a.y - b.y);
    }
    return rows;
  };
  const guardWins: GuardWin[] = [];
  const cellPart = (n: {
    u0: number;
    u1: number;
    v0: number;
    v1: number;
  }): Win => ({
    u0: n.u0,
    u1: n.u1,
    v0: n.v0,
    v1: n.v1,
  });
  const stripPart = (s: { u0: number; u1: number }): Win => ({
    u0: s.u0,
    u1: s.u1,
    v0: 0,
    v1: plan.height,
  });
  plan.strips.forEach((s, i) => {
    if (s.nub >= 0 && s.kind === 'black')
      guardWins.push({
        key: `s${i}`,
        win: stripWin(s, vAll.v0, vAll.v1),
        part: stripPart(s),
      });
  });
  for (const n of plan.nubs) {
    if (n.kind !== 'recipe') continue;
    guardWins.push({ key: `c${n.index}`, win: cellWin(n), part: cellPart(n) });
    const { k, w } = cellStrips(plan, n.col);
    if (k.nub < 0 || w.nub < 0) continue;
    const band = bandOf(n);
    guardWins.push(
      {
        key: `k${n.index}`,
        win: stripWin(k, band.v0, band.v1),
        part: stripPart(k),
      },
      {
        key: `w${n.index}`,
        win: stripWin(w, band.v0, band.v1),
        part: stripPart(w),
      },
    );
  }
  // a strip is guarded on each row window it is read on (one verdict for one window; a cell's own windows are
  // listed above)
  const whiteKey = stripWindowKeys(plan, 'white');
  const blackKey = stripWindowKeys(plan, 'black');
  const rowBand = (row: number) =>
    bandOf({ v0: row * CARD.cellH, v1: (row + 1) * CARD.cellH });
  for (const [at, key] of [...whiteKey, ...blackKey]) {
    if (!key.startsWith('s')) continue;
    const [i, row] = at.split(':').map(Number);
    const band = rowBand(row);
    guardWins.push({
      key,
      win: stripWin(plan.strips[i], band.v0, band.v1),
      part: stripPart(plan.strips[i]),
    });
  }
  const z = containmentZ(guardWins.length);
  const g3 = new Map<string, Containment>();
  let maxU = 0;
  for (const g of guardWins) {
    const corner = (w: Win): [number, number][] => [
      [w.u0, w.v0],
      [w.u1, w.v0],
      [w.u1, w.v1],
      [w.u0, w.v1],
    ];
    const part = corner(g.part).map(([u, v]) => project(H, u, v));
    let inset = Infinity,
      u = 0;
    for (const [cu, cv] of corner(g.win)) {
      inset = Math.min(inset, insetPx(part, project(H, cu, cv)));
      u = Math.max(u, maxSemiAxis(propagate2(jac(cu, cv), cov)));
    }
    maxU = Math.max(maxU, u);
    g3.set(g.key, containment(inset, u, z));
  }
  const nW = guardWins.length;
  const failed = { g3: 0, g4: 0, g5: 0 };
  /** Read a guarded window; `bad` says why it must not be used (undefined: usable). */
  const check = (
    key: string,
    w: Win,
  ): { read: WinRead; bad?: keyof typeof GUARD_TEXT } => {
    const read = readWin(img, H, w);
    const c = g3.get(key);
    if (c && !c.pass) {
      failed.g3++;
      return { read, bad: 'g3' };
    }
    const g4 = homogeneity(read.luma, nW, read.pxPerSample, read.lumaLsb);
    if (!g4.pass) {
      failed.g4++;
      return { read, bad: 'g4' };
    }
    if (!clippingTest(read.clipFrac, read.areaPx, 0.5, nW).pass) {
      failed.g5++;
      return { read, bad: 'g5' };
    }
    return { read };
  };

  const done = new Map<string, ReturnType<typeof check>>();
  const guarded = (key: string, w: Win) => {
    let r = done.get(key);
    if (!r) done.set(key, (r = check(key, w)));
    if (verdicts) verdicts[key] = r.bad ?? '';
    return r;
  };

  const med = (l: RGB[]): RGB | undefined =>
    l.length
      ? ([0, 1, 2].map((c) => median(l.map((r) => r[c]))) as RGB)
      : undefined;
  // the patches first: a row of the card is read only if it has a patch to serve
  const patches = new Map<number, ReturnType<typeof check>>();
  const readRows = new Set<number>();
  for (const n of plan.nubs) {
    if (n.kind !== 'recipe') continue;
    const g = guarded(`c${n.index}`, cellWin(n));
    patches.set(n.index, g);
    if (!g.bad) readRows.add(n.row);
  }
  // card-wide references: every usable black strip over its full height, every usable white strip over the row
  // windows read (their mean: the median of one or two rows)
  const fullK: RGB[] = [],
    fullW: RGB[] = [];
  const clippedStrips: number[] = [];
  /** the usable, unclipped white row readings, by row, in strip order */
  const rowWhites = new Map<number, WhitePoint[]>(
    [...readRows].map((r) => [r, []]),
  );
  plan.strips.forEach((s, i) => {
    if (s.nub < 0) return;
    if (s.kind === 'black') {
      const { read: rd, bad } = guarded(`s${i}`, stripWin(s, vAll.v0, vAll.v1));
      // a strip that fails G3 or G4 is not a reference
      if (bad === 'g3' || bad === 'g4') return;
      if (!tooBright(rd.med) && !shot.missing?.black) fullK.push(rd.med);
      return;
    }
    const own: RGB[] = [];
    let clipped = false;
    for (const row of [...readRows].sort((a, b) => a - b)) {
      const band = rowBand(row);
      const win = stripWin(s, band.v0, band.v1);
      const { read: rd, bad } = guarded(whiteKey.get(`${i}:${row}`)!, win);
      if (bad === 'g3' || bad === 'g4') continue;
      // a white strip that is clipped is reported as before
      if (rd.med.some((v) => v >= CLIP_LIN)) {
        clipped = true;
        continue;
      }
      own.push(rd.med);
      rowWhites.get(row)!.push({
        u: (s.u0 + s.u1) / 2,
        rgb: rd.med,
        relErr: patchRelErr(img, H, win),
      });
    }
    if (clipped) clippedStrips.push(i);
    if (own.length && !shot.missing?.white) fullW.push(med(own)!);
  });
  const anchors: Anchors = {
    ...bases,
    white: med(fullW),
    black: med(fullK),
  };
  if (shot.paper)
    anchors.paper = samplePatch(
      img,
      shot.paper.x,
      shot.paper.y,
      paperHalf(img),
    );
  const whiteBase = anchors.whiteBase ?? DEFAULT_WHITE_BASE;
  const blackBase = anchors.blackBase ?? DEFAULT_BLACK_BASE;
  const strict = chooseNorm({ ...anchors });
  const choice = strict.refusal
    ? chooseNorm({ ...anchors, keepLowContrast: true })
    : strict;
  if (!choice.method)
    throw new Error(
      `No usable reference${choice.reasons.length ? ` (${choice.reasons.join('; ')})` : ''}. ${stripsSwapped
        ? STRIPS_SWAPPED_TEXT
        : plan.refs.black !== undefined && plan.refs.white !== undefined
          ? 'Take a new photo with every strip readable.'
          : 'Mark the white paper or fix the reference strips.'}`,
    );
  const twoPoint = choice.method === 'kw';
  // the usable black strips of each row read, by row and strip index: what a cell's black may be interpolated from
  // besides its own strip (the own strip is judged per cell below). The variogram takes every strip reading that
  // passes G3 and G4, also a too bright one: leaving out the reflections would understate the error where they are
  // strong.
  const seenBlacks = new Map<number, BlackPoint[]>(
    [...readRows].map((r) => [r, []]),
  );
  const rowBlacks = new Map<number, Map<number, BlackPoint>>(
    [...readRows].map((r) => [r, new Map()]),
  );
  if (twoPoint && !shot.missing?.black && !shot.missing?.white)
    plan.strips.forEach((s, i) => {
      if (s.kind !== 'black' || s.nub < 0) return;
      // a strip that reads too bright as a whole lends its glare to no other cell
      const whole = guarded(`s${i}`, stripWin(s, vAll.v0, vAll.v1));
      const bright = whole.bad !== 'g3' && tooBright(whole.read.med);
      for (const row of readRows) {
        const key = blackKey.get(`${i}:${row}`);
        if (!key) continue;
        const band = rowBand(row);
        const { read: rd, bad } = guarded(key, stripWin(s, band.v0, band.v1));
        if (bad === 'g3' || bad === 'g4' || !rd.med.every((v) => v > 0))
          continue;
        const point = { u: (s.u0 + s.u1) / 2, rgb: rd.med };
        seenBlacks.get(row)!.push(point);
        if (!bright && !tooBright(rd.med)) rowBlacks.get(row)!.set(i, point);
      }
    });
  const sigmaK = blackVariogram([...seenBlacks.values()]);
  for (const [row, m] of rowBlacks) blacks?.set(row, [...m.values()]);
  const unreadable = new Map<number, string>();
  const nubs: MeasuredNub[] = [];
  let patchPx = Infinity,
    stripPx = Infinity;
  for (const n of plan.nubs) {
    let raw: RGB;
    let patchBad: keyof typeof GUARD_TEXT | undefined;
    if (n.kind === 'recipe') {
      const cw = cellWin(n);
      const g = patches.get(n.index)!;
      raw = g.read.med;
      patchBad = g.bad;
      patchPx = Math.min(patchPx, winPx(H, cw));
    } else
      raw =
        (n.kind === 'black' ? anchors.black : anchors.white) ??
        ([0, 0, 0] as RGB);
    const row = (): MeasuredNub => ({
      index: n.index,
      raw,
      lin: normalizeLin(raw, choice.method!, anchors),
      rel: relativeToRefs(raw, choice.method!, anchors),
      refK: anchors.black,
      refW: anchors.white,
      stripK: null,
      stripW: null,
      norm: choice.method!,
      whiteBase,
      blackBase,
      perNub: false,
    });
    if (n.kind !== 'recipe') {
      // reference strips: measured against the card-wide references (they have nothing of their own)
      if (
        raw.every((v) => v === 0) &&
        !anchors[n.kind === 'black' ? 'black' : 'white']
      )
        continue;
      nubs.push(row());
      continue;
    }
    if (patchBad) {
      unreadable.set(n.index, GUARD_TEXT[patchBad]);
      continue;
    }
    if (!twoPoint) {
      nubs.push(row());
      continue;
    }
    const { k, w } = cellStrips(plan, n.col);
    if (k.nub < 0 || w.nub < 0) {
      nubs.push(row());
      continue;
    }
    const band = bandOf(n);
    const kw = stripWin(k, band.v0, band.v1);
    const ww = stripWin(w, kw.v0, kw.v1);
    stripPx = Math.min(stripPx, winPx(H, kw), winPx(H, ww));
    const gk = guarded(`k${n.index}`, kw);
    const gw = guarded(`w${n.index}`, ww);
    // the strips' own clipping is the existing 'clipped' flaw (diagnoseBands), so G5 is not asked of a strip here
    const stripBad = [gk.bad, gw.bad].find((b) => b === 'g3' || b === 'g4');
    if (stripBad) {
      unreadable.set(
        n.index,
        `${GUARD_TEXT[stripBad]} (its own black or white strip)`,
      );
      continue;
    }
    const Kown = gk.read.med;
    const Wr = gw.read.med;
    // no top-vs-bottom percentage test of the white strip (the banded plate's 4 %): its window passed G4 above,
    // whose ring-core and step tests refuse a shadow edge or a step and pass smooth shading, which cancels at the
    // cell's centre (the strip window and the cell share their middle height)
    const flaw = diagnoseBands(Kown, Wr);
    if (flaw || shot.missing?.black || shot.missing?.white) {
      // Maia, Dec 13: no fallback to the card's other strips; the cell is unreadable
      unreadable.set(
        n.index,
        flaw ? flaw.text : 'a reference was marked as unusable',
      );
      continue;
    }
    // white at the cell's centre, from the usable white strips of its row around it (`whiteAt`); with fewer than
    // two, the strip beside the cell
    const rowW = rowWhites.get(n.row) ?? [];
    const uc = (n.u0 + n.u1) / 2;
    const whites: readonly WhitePoint[] =
      rowW.length >= 2
        ? rowW
        : [{ u: (w.u0 + w.u1) / 2, rgb: Wr, relErr: patchRelErr(img, H, ww) }];
    const Wc = [0, 1, 2].map((c) =>
      whiteAt(
        whites.map((p) => ({ u: p.u, y: p.rgb[c] })),
        uc,
      ),
    ) as RGB;
    const W = Wc.map((v) => v * W_BLEED) as RGB;
    // the black at the cell's centre: between its own strip and the black strip beyond its white one
    const ik = plan.strips.indexOf(k);
    const { black: K, relVar: kVar } = blackAt(
      { u: (k.u0 + k.u1) / 2, rgb: Kown },
      rowBlacks.get(n.row)?.get(2 * plan.strips.indexOf(w) - ik),
      uc,
      sigmaK,
    );
    const bases2 = { white: W, black: K, whiteBase, blackBase };
    const lin = normalizeLin(raw, 'kw', bases2);
    const rel = relativeToRefs(raw, 'kw', bases2);
    // standard error of the cell's value from the patch alone: the median of n_eff = area / PIX_CORR independent
    // samples (guards.ts straddleTest), per channel, carried through the same normalisation
    // the white's own standard error
    const fW = whiteRelVar([...rowWhites.values()], whites, uc).map(
      Math.sqrt,
    ) as RGB;
    const bases3 = {
      ...bases2,
      white: W.map((v, c) => v * (1 + fW[c])) as RGB,
    };
    const bases4 = {
      ...bases2,
      black: K.map((v, c) => v * (1 + Math.sqrt(kVar[c]))) as RGB,
    };
    nubs.push({
      index: n.index,
      raw,
      lin,
      se: quadrature(
        quadrature(
          patchSe(img, H, cellWin(n), raw, bases2, lin),
          normalizeLin(raw, 'kw', bases3),
          lin,
        ),
        normalizeLin(raw, 'kw', bases4),
        lin,
      ),
      rel,
      relSe: quadrature(
        quadrature(
          patchRelSe(img, H, cellWin(n), raw, bases2, rel),
          relativeToRefs(raw, 'kw', bases3),
          rel,
        ),
        relativeToRefs(raw, 'kw', bases4),
        rel,
      ),
      refK: K,
      refW: W,
      stripK: k === plan.strips[n.col] ? n.col : n.col + 1,
      stripW: w === plan.strips[n.col] ? n.col : n.col + 1,
      norm: 'kw',
      whiteBase,
      blackBase,
      perNub: true,
      bands: { k: K, w: Wr },
    });
  }
  const inFrame = (p: Pt) =>
    p.x >= 0 && p.y >= 0 && p.x <= img.width - 1 && p.y <= img.height - 1;
  return {
    nubs,
    method: choice.method,
    reasons: choice.reasons,
    ...(strict.refusal ? { refusal: strict.refusal } : {}),
    unreadable,
    patchPx: Number.isFinite(patchPx) ? patchPx : 0,
    stripPx: Number.isFinite(stripPx) ? stripPx : 0,
    cutOff: !shot.corners.every(inFrame),
    stripsSwapped,
    noColour: plan.nubs
      .filter((n) => n.kind === 'recipe')
      .every((n) => readWin(img, H, cellWin(n)).grey),
    clippedStrips,
    guards: {
      windows: nW,
      z,
      failedG3: failed.g3,
      failedG4: failed.g4,
      failedG5: failed.g5,
      cov: covSource,
      maxU,
    },
  };
}

/** The 0.1 limit of a black reference. */
const tooBright = (rgb: RGB) => (rgb[0] + rgb[1] + rgb[2]) / 3 > MAX_NUB_BLACK;

/** Relative sampling error of a patch's median (sigma / median, then the median's standard error). */
function patchRelErr(img: ImageLike, H: Homography, w: Win): number {
  const r = readWin(img, H, w);
  const med = r.luma.map((p) => p.l);
  const m = median(med);
  const mad = median(med.map((x) => Math.abs(x - m)));
  // relative spread of the patch's luma, applied to each channel: sigma / median, then the median's standard
  // error sqrt(pi / 2) sigma / sqrt(n_eff), n_eff = area / PIX_CORR
  return m > 0
    ? (MEDIAN_SE_FACTOR * MAD_TO_SIGMA * mad) /
        m /
        Math.sqrt(Math.max(1, r.areaPx / PIX_CORR))
    : 0;
}

/** Per-channel standard error of a cell's normalised colour from the sampling error of its patch's median. */
function patchSe(
  img: ImageLike,
  H: Homography,
  w: Win,
  raw: RGB,
  bases: { white: RGB; black: RGB; whiteBase: RGB; blackBase: RGB },
  lin: RGB,
): RGB {
  const f = patchRelErr(img, H, w);
  const raw2 = raw.map((v) => v * (1 + f)) as RGB;
  const lin2 = normalizeLin(raw2, 'kw', bases);
  return lin2.map((v, c) => Math.abs(v - lin[c])) as RGB;
}

/** The same sampling error as `patchSe`, in the reference-relative scale (no bases). */
function patchRelSe(
  img: ImageLike,
  H: Homography,
  w: Win,
  raw: RGB,
  bases: { white: RGB; black: RGB },
  rel: RGB,
): RGB {
  const f = patchRelErr(img, H, w);
  const rel2 = relativeToRefs(raw.map((v) => v * (1 + f)) as RGB, 'kw', bases);
  return rel2.map((v, c) => Math.abs(v - rel[c])) as RGB;
}

/** Two independent standard errors, per channel: the patch's and the white's (the shift `shifted - value`). */
const quadrature = (se: RGB, shifted: RGB, value: RGB): RGB =>
  se.map((v, c) => Math.hypot(v, shifted[c] - value[c])) as RGB;

// ---- photo quality --------------------------------------------------------------------------------

/**
 * The card prints both reference strips and this photo's reading does not rest on them. Nothing stands in for a
 * reference of the card (release plan 3A): the photo has to be taken again. A card without printed references
 * (the set lacks a black or a white) keeps the paper rule (docs/standing-rules.md).
 */
export const cardStripsFailed = (m: CardMeasurement, plan: CardPlan): boolean =>
  plan.refs.black !== undefined &&
  plan.refs.white !== undefined &&
  m.method !== 'kw';

/**
 * The patch readings a calibration may use: none when they would rest on one strip colour only (a black or a white
 * reference alone), or when the marked paper stood in for a failed strip. "Fit anyway" cannot bring them back: the
 * photo has to be taken again (release plan 3A, no calibration after a failed reference).
 */
export const cardReadings = (
  m: CardMeasurement,
  plan: CardPlan,
): CardMeasurement['nubs'] =>
  m.noColour ||
  cardStripsFailed(m, plan) ||
  m.method === 'white' ||
  m.method === 'black'
    ? []
    : m.nubs;

export const NO_COLOUR_TEXT =
  'Black-and-white photo. Turn the filter off and retake.';

const STRIPS_RETAKE =
  'Retake: whole card in frame, strips uncovered and evenly lit, no glare.';

/** Issues of a card photo (same shape as photoQuality's, so the dialog shows them the same way). */
export function cardQuality(
  m: CardMeasurement | string | null,
  plan: CardPlan,
): QualityIssue[] {
  const issues: QualityIssue[] = [];
  if (m === null) return issues;
  const printed =
    plan.refs.black !== undefined && plan.refs.white !== undefined;
  if (typeof m === 'string') {
    issues.push({
      code: 'no-reference',
      severity: 'block',
      nubs: [],
      message: m,
      retake: printed
        ? STRIPS_RETAKE
        : 'Retake with the whole card and its strips evenly lit, or add white paper and click it.',
    });
    return issues;
  }
  // nothing else about such a photo matters
  if (m.noColour)
    return [
      {
        code: 'no-colour',
        severity: 'block',
        nubs: [],
        message: 'No patch in this photo holds any colour.',
        retake: NO_COLOUR_TEXT,
      },
    ];
  if (m.cutOff)
    issues.push({
      code: 'cut-off',
      severity: 'block',
      nubs: [],
      message: 'A corner of the card is outside the photo.',
      retake: 'Retake with the whole card in frame, or re-mark the corners.',
    });
  if (m.stripsSwapped)
    issues.push({
      code: 'strips-swapped',
      severity: 'block',
      nubs: [],
      message: STRIPS_SWAPPED_TEXT,
      retake: 'Place the corners again, number 1 on the first patch.',
    });
  // the white too bright for the camera: the existing clipping verdicts (a white strip at the clip level, over its
  // full height or beside a cell), said once instead of as failed strips and unreadable patches
  const washed = [...m.unreadable]
    .filter(([, why]) => why === WHITE_CLIPPED_TEXT)
    .map(([i]) => i);
  const failedBright = cardStripsFailed(m, plan) && m.clippedStrips.length > 0;
  if (m.clippedStrips.length || washed.length)
    issues.push({
      code: 'clipped-highlights',
      severity: failedBright || washed.length ? 'block' : 'warn',
      nubs: washed.sort((a, b) => a - b),
      message: 'White too bright: retake with brightness down.',
      retake: EXPOSURE_NOTE,
    });
  if (failedBright) {
    // said above
  } else if (cardStripsFailed(m, plan))
    issues.push({
      code: 'no-reference',
      severity: 'block',
      nubs: [],
      message: `The card's black and white strips cannot be read in this photo (${m.reasons.join('; ')}), so its colours cannot be used.`,
      retake: STRIPS_RETAKE,
    });
  else if (m.refusal)
    issues.push({
      code: 'no-reference',
      severity: 'block',
      nubs: [],
      message: LOW_CONTRAST_MESSAGE,
      retake:
        'Retake with the strips evenly lit, or add white paper and click it.',
    });
  else if (m.method === 'paper')
    issues.push({
      code: 'reference-fallback',
      severity: 'warn',
      nubs: [],
      message: `The card's black and white strips cannot both be used (${m.reasons.join('; ')}); it is normalized by ${NORM_LABEL[m.method]} instead, which is less accurate.`,
      retake: 'Retake: all strips in frame, evenly lit, no glare.',
    });
  else if (m.method !== 'kw')
    issues.push({
      code: 'no-reference',
      severity: 'block',
      nubs: [],
      message: `The card's black and white strips cannot both be used (${m.reasons.join('; ')}) and no paper is marked, so the colours cannot be scaled.`,
      retake:
        'Retake with all strips evenly lit and unglared, or add white paper and click it.',
    });
  const rest = [...m.unreadable].filter(
    ([, why]) => why !== WHITE_CLIPPED_TEXT,
  );
  if (rest.length) {
    const idx = rest.map(([i]) => i).sort((a, b) => a - b);
    issues.push({
      code: 'cell-unreadable',
      severity: idx.length / plan.cells >= 0.5 ? 'block' : 'warn',
      nubs: idx,
      message: `${idx.length} patch${idx.length === 1 ? '' : 'es'} could not be read from this photo (${[...new Set(rest.map(([, why]) => why))].join('; ')}). ${idx.length === 1 ? 'It is' : 'They are'} left out, and no other strips are used in ${idx.length === 1 ? 'its' : 'their'} place.`,
      retake:
        'Retake: whole card, square on, even soft light, no glare; mark corners precisely.',
    });
  }
  if (m.patchPx > 0 && m.patchPx < 12)
    issues.push({
      code: 'low-resolution',
      severity: m.patchPx < 6 ? 'block' : 'warn',
      nubs: [],
      message: `The card is small in the photo (one patch is ${m.patchPx.toFixed(0)} px across).`,
      retake: 'Move closer so the card fills most of the frame.',
    });
  return issues;
}
