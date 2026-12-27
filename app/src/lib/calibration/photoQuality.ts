// Photo quality checks for calibration photos, run before fitting. Pure: takes the image and the marked
// nub rows (the same PhotoShot the measurement uses) and returns a list of issues, each with a severity
// ('block': the measurement would be wrong, retake; 'warn': usable but less accurate) and a plain-English
// retake instruction. Thresholds are in QUALITY, calibrated on real phone photos of the test prints
// (notes beside the values).
import { srgbToLinear, type RGB } from '../color';
import { STRIP } from '../strip';
import {
  CLIP_LIN,
  NORM_LABEL,
  chooseNorm,
  samplePatch,
  W_UNIFORM_TOL,
  bandBoxes,
  diagnoseBands,
  paperHalf,
  patchSize,
  rowSpacing,
  type Box,
  type ImageLike,
  type PhotoShot,
  type Pt,
  type RowRefs,
} from './measure';
import { median } from './stats';
import { LOW_CONTRAST_MESSAGE } from './referenceContrast';

export type Severity = 'block' | 'warn';
export type IssueCode =
  | 'cut-off'
  | 'low-resolution'
  | 'clipped-highlights'
  | 'no-colour'
  | 'crushed-shadows'
  | 'white-balance'
  | 'processing'
  | 'blur'
  | 'glare'
  | 'uneven-light'
  | 'lighting-gradient'
  | 'low-contrast'
  | 'no-reference'
  | 'reference-fallback'
  /** card: the black strips read brighter than the white ones, so the corners do not match it */
  | 'strips-swapped'
  | 'back-of-card'
  | 'outline-off'
  /** card: a cell's own strips or measuring spot failed a guard; the cell is left out, never filled in from other strips */
  | 'cell-unreadable'
  // v3 plate only (calibration/v3/quality.ts)
  | 'camera-fit'
  | 'yaw'
  | 'top-glare'
  | 'paper-under-plate'
  | 'wrong-photo'
  // robust pipeline (calibration/v3/robust.ts): warnings only
  | 'light-uncertainty'
  | 'inconclusive-class';

export interface QualityIssue {
  code: IssueCode;
  severity: Severity;
  /** what is wrong with the photo */
  message: string;
  /** what to do about it, in plain English */
  retake: string;
  /** plan nub indices (0-based, as in the plan) the issue is about; empty: the whole photo */
  nubs: number[];
  /** v3 plate: global numbers (0-based) of the reference pins the issue is about */
  pins?: number[];
  /** the measured quantity behind the issue, for debugging and tests */
  value?: number;
}

/** Thresholds. 'warn' and 'block' pairs: a value past `warn` is flagged, past `block` it stops the fit. */
export const QUALITY = {
  /** Fraction of a nub's footprint that must be inside the frame: a reference below `refMinVisible` blocks. */
  refMinVisible: 0.97,
  minVisible: 0.95,
  /** Pixels across one nub (its diameter) and pixels in the smallest sample box. */
  nubPxWarn: 50,
  nubPxBlock: 25,
  boxPxWarn: 100,
  boxPxBlock: 25,
  /** sRGB value (0-255) at or above which a channel counts as clipped, and at or below which as crushed. */
  clipLevel: 250,
  crushLevel: 2,
  /** Fraction of a box's pixels that must be clipped / crushed to count. */
  clipFrac: 0.25,
  clipFracRef: 0.5,
  crushFrac: 0.5,
  /** Linear max / min channel ratio of the white references. */
  tintWarn: 1.5,
  tintBlock: 2.0,
  /** Black reference / white reference (mean linear); a healthy print reads about 0.03. */
  blackToWhiteWarn: 0.12,
  blackToWhiteBlock: 0.25,
  /** Edge width (px, 10-90% rise estimate) relative to the nub diameter, median over the nubs. */
  blurWarn: 0.09,
  blurBlock: 0.18,
  /** Skip blur on a nub whose neighbourhood spans less than this many sRGB levels. */
  blurMinContrast: 30,
  /** Brightest / darkest white band across a row. */
  gradientWarn: 2.0,
  gradientBlock: 4.0,
  /** |W(colour height) / W(band height) - 1| on the row's white nub. */
  verticalWarn: 0.3,
  verticalBlock: 0.6,
  /** Fraction of the nubs that fall back to the row references from which the problem is a block. */
  majority: 0.5,
} as const;

export const hasBlocking = (issues: QualityIssue[]): boolean =>
  issues.some((i) => i.severity === 'block');

// ---- pixel helpers ----------------------------------------------------------------------------------

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Share of a rectangle that lies inside the image (0 to 1). */
export function visibleFraction(img: ImageLike, r: Rect): number {
  const w = Math.max(1e-9, r.x1 - r.x0),
    h = Math.max(1e-9, r.y1 - r.y0);
  const vx = Math.min(r.x1, img.width) - Math.max(r.x0, 0);
  const vy = Math.min(r.y1, img.height) - Math.max(r.y0, 0);
  return Math.max(0, Math.min(1, vx / w)) * Math.max(0, Math.min(1, vy / h));
}

export interface BoxStats {
  /** pixels sampled (the box clamped to the image, as samplePatch does) */
  n: number;
  /** the whole box is inside the image */
  inside: boolean;
  /** median per channel, linear */
  lin: RGB;
  /** fraction of pixels with any channel at or above QUALITY.clipLevel / all channels at or below crushLevel */
  clip: number;
  crush: number;
}

export function boxStats(img: ImageLike, b: Box): BoxStats {
  const x0 = Math.max(0, Math.floor(b.cx - b.halfW));
  const x1 = Math.min(img.width - 1, Math.ceil(b.cx + b.halfW));
  const y0 = Math.max(0, Math.floor(b.cy - b.halfH));
  const y1 = Math.min(img.height - 1, Math.ceil(b.cy + b.halfH));
  const ch: number[][] = [[], [], []];
  const f32 = img.linear ? img.dataF32 : undefined;
  const lins: number[][] = [[], [], []];
  let clip = 0,
    crush = 0,
    n = 0;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const i = (y * img.width + x) * 4;
      const r = img.data[i],
        g = img.data[i + 1],
        bl = img.data[i + 2];
      ch[0].push(r);
      ch[1].push(g);
      ch[2].push(bl);
      if (f32) for (let c = 0; c < 3; c++) lins[c].push(f32[i + c]);
      if (Math.max(r, g, bl) >= QUALITY.clipLevel) clip++;
      if (Math.max(r, g, bl) <= QUALITY.crushLevel) crush++;
      n++;
    }
  const inside =
    b.cx - b.halfW >= 0 &&
    b.cx + b.halfW <= img.width - 1 &&
    b.cy - b.halfH >= 0 &&
    b.cy + b.halfH <= img.height - 1;
  return {
    n,
    inside,
    lin: !n
      ? [0, 0, 0]
      : f32
        ? (lins.map((v) => median(v)) as RGB)
        : (ch.map((v) => srgbToLinear(median(v) / 255)) as RGB),
    clip: n ? clip / n : 0,
    crush: n ? crush / n : 0,
  };
}

const mean = (v: ArrayLike<number>): number =>
  Array.from(v).reduce((a, x) => a + x, 0) / Math.max(1, v.length);
const medOf = (v: number[]): number => (v.length ? median(v) : NaN);

/**
 * How wide the sharpest edges around a nub are, in px: the local contrast divided by the 98th percentile
 * Sobel slope (an ideal one-pixel step reads 2). Undefined when the area has too little contrast to tell.
 */
export function edgeWidth(img: ImageLike, r: Rect): number | undefined {
  const x0 = Math.max(1, Math.floor(r.x0)),
    x1 = Math.min(img.width - 2, Math.ceil(r.x1));
  const y0 = Math.max(1, Math.floor(r.y0)),
    y1 = Math.min(img.height - 2, Math.ceil(r.y1));
  if (x1 - x0 < 4 || y1 - y0 < 4) return undefined;
  const w = x1 - x0 + 3;
  const h = y1 - y0 + 3;
  const lum = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = ((y0 - 1 + y) * img.width + (x0 - 1 + x)) * 4;
      lum[y * w + x] =
        0.2126 * img.data[i] +
        0.7152 * img.data[i + 1] +
        0.0722 * img.data[i + 2];
    }
  const grads: number[] = [];
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const gx =
        (lum[p - w + 1] +
          2 * lum[p + 1] +
          lum[p + w + 1] -
          lum[p - w - 1] -
          2 * lum[p - 1] -
          lum[p + w - 1]) /
        8;
      const gy =
        (lum[p + w - 1] +
          2 * lum[p + w] +
          lum[p + w + 1] -
          lum[p - w - 1] -
          2 * lum[p - w] -
          lum[p - w + 1]) /
        8;
      grads.push(Math.hypot(gx, gy));
    }
  const sortedL = Array.from(lum).sort((a, b) => a - b);
  const q = (a: number[], f: number) => a[Math.floor(f * (a.length - 1))];
  const contrast = q(sortedL, 0.95) - q(sortedL, 0.05);
  if (contrast < QUALITY.blurMinContrast) return undefined;
  grads.sort((a, b) => a - b);
  const g = q(grads, 0.98);
  return g > 1e-6 ? contrast / g : undefined;
}

// ---- geometry of the marked nubs ------------------------------------------------------------------

export interface NubGeom {
  index: number;
  ref?: 'K' | 'W';
  centre: Box;
  k?: Box;
  w?: Box;
  wTop?: Box;
  wBottom?: Box;
  /** where the whole nub should be (px) */
  footprint: Rect;
  /** nub diameter in px */
  dia: number;
}

export function rowGeometry(
  photo: PhotoShot,
  row: PhotoShot['rows'][number],
): NubGeom[] {
  const n = row.centers.length;
  if (n < 2 || n !== row.nubIndices.length) return [];
  const spacing = rowSpacing(row.centers);
  if (!(spacing > 0)) return [];
  const kind = photo.kind ?? 'wall';
  const banded = photo.markerZ !== undefined && kind === 'wall';
  const pxMm = spacing / STRIP.pitch;
  const dia = STRIP.nubDiameter * pxMm;
  const { halfW, halfH } = patchSize(
    row.centers[0],
    row.centers[n - 1],
    n,
    kind,
  );
  const ref = (idx: number): 'K' | 'W' | undefined =>
    idx === row.refs.black && !row.refs.missing?.black
      ? 'K'
      : idx === row.refs.white && !row.refs.missing?.white
        ? 'W'
        : undefined;
  return row.centers.map((p: Pt, i): NubGeom => {
    const index = row.nubIndices[i];
    if (banded) {
      const z = photo.markerZ!;
      const b = bandBoxes(p, spacing, z);
      return {
        index,
        ref: ref(index),
        centre: b.colour,
        k: b.k,
        w: b.w,
        wTop: b.wTop,
        wBottom: b.wBottom,
        footprint: {
          x0: p.x - dia / 2,
          x1: p.x + dia / 2,
          y0: p.y - (STRIP.bandedWallHeight - z) * pxMm,
          y1: p.y + z * pxMm,
        },
        dia,
      };
    }
    const tall = (kind === 'cone' ? STRIP.coneHeight : STRIP.wallHeight) * pxMm;
    return {
      index,
      ref: ref(index),
      centre: { cx: p.x, cy: p.y, halfW, halfH },
      footprint: {
        x0: p.x - dia / 2,
        x1: p.x + dia / 2,
        y0: p.y - tall / 2,
        y1: p.y + tall / 2,
      },
      dia,
    };
  });
}

const list = (nubs: number[]): string =>
  nubs.length === 1
    ? `nub ${nubs[0] + 1}`
    : `nubs ${nubs.map((i) => i + 1).join(', ')}`;
const uniq = (v: number[]): number[] =>
  Array.from(new Set(v)).sort((a, b) => a - b);
const pinList = (pins: number[]): string =>
  pins.length === 1
    ? `pin ${pins[0] + 1}`
    : `pins ${pins.map((i) => i + 1).join(', ')}`;
const pct = (f: number): string => `${Math.round(f * 100)}%`;

/** Direction of a colour cast from the linear white reference. */
function castName(w: RGB): string {
  const m = mean(w);
  const hi = w.indexOf(Math.max(...w));
  const lo = w.indexOf(Math.min(...w));
  if (hi === 2) return lo === 0 ? 'blue' : 'blue-green';
  if (hi === 0) return lo === 2 ? 'orange or yellow' : 'pink or red';
  return m > 0 && lo === 1 ? 'green' : 'green or yellow';
}

// ---- the checks -------------------------------------------------------------------------------------

/** One marked row as the checks see it: the feature geometry in px and which features are the references. */
export interface QualityRow {
  nubs: NubGeom[];
  /**
   * v3 plate: the reference pins of the row (NubGeom.ref 'K' or 'W', index = global pin number, centre = the pin's
   * box at wall or top height). When present they replace the single reference nubs: every reference check takes
   * the robust median of the pins of a colour and fails only when most of them fail.
   */
  pins?: NubGeom[];
  refs: RowRefs;
  /** 1-based row number used in messages */
  label: number;
}

export interface QualityOpts {
  /** per-nub K and W bands exist (enables the band, glare and light checks) */
  banded: boolean;
  /** clicked paper patch, if any */
  paper?: Pt;
  /**
   * Robust pipeline (v3): lighting is measured and propagated as uncertainty (calibration/v3/robust.ts), so the
   * uneven-light and lighting-gradient checks are not run, and the black-to-white and blur checks only warn.
   */
  robust?: boolean;
}

/** Run every photo quality check on a photo of the nub plates (banded or old). */
export function photoQuality(photo: PhotoShot): QualityIssue[] {
  const banded =
    photo.markerZ !== undefined && (photo.kind ?? 'wall') === 'wall';
  const rows = photo.rows.map(
    (r, i): QualityRow => ({
      nubs: rowGeometry(photo, r),
      refs: r.refs,
      label: i + 1,
    }),
  );
  return photoQualityFromFeatures(photo.image, rows, {
    banded,
    paper: photo.paper,
  });
}

/**
 * Run every photo quality check on a generic feature list. An empty list means nothing was found (or nothing
 * is marked yet). The nub plates reach this through rowGeometry (see photoQuality); the v3 plate builds the
 * same geometry from its camera model.
 */
export function photoQualityFromFeatures(
  img: ImageLike,
  allRows: QualityRow[],
  opts: QualityOpts,
): QualityIssue[] {
  const { banded } = opts;
  const issues: QualityIssue[] = [];
  const rows = allRows.filter((r) => r.nubs.length > 0);
  if (!rows.length) return issues;
  const all = rows.flatMap((r) => r.nubs);
  const total = all.length;

  // 1. nubs cut off by the frame --------------------------------------------------------------------
  const refCut: number[] = [],
    otherCut: number[] = [];
  for (const g of all) {
    const boxes = [g.centre, g.k, g.w].filter((b): b is Box => !!b);
    const frac = visibleFraction(img, g.footprint);
    const out = boxes.some((b) => !boxStats(img, b).inside);
    if (
      g.ref
        ? frac < QUALITY.refMinVisible || out
        : frac < QUALITY.minVisible || out
    )
      (g.ref ? refCut : otherCut).push(g.index);
  }
  if (refCut.length)
    issues.push({
      code: 'cut-off',
      severity: 'block',
      nubs: uniq(refCut),
      message: `The ${refCut.length === 1 ? 'black or white reference' : 'reference nubs'} (${list(uniq(refCut))}) ${refCut.length === 1 ? 'is' : 'are'} cut off by the edge of the photo, so its reading is wrong.`,
      retake:
        'Retake with the whole plate in frame and some empty space beyond the first and last nub on both sides.',
    });
  if (otherCut.length)
    issues.push({
      code: 'cut-off',
      severity: 'warn',
      nubs: uniq(otherCut),
      message: `${list(uniq(otherCut))} ${otherCut.length === 1 ? 'is' : 'are'} partly outside the photo.`,
      retake:
        'Step back or re-centre the plate so every nub is fully in frame. These nubs will be less accurate.',
    });
  // the reference pins of the rows: cut off by the frame (a block only when most of a row's pins are)
  const pinCut: number[] = [];
  for (const { pins = [] } of rows) {
    const bad = pins
      .filter(
        (g) =>
          visibleFraction(img, g.footprint) < QUALITY.refMinVisible ||
          !boxStats(img, g.centre).inside,
      )
      .map((g) => g.index);
    pinCut.push(...bad);
    if (bad.length)
      issues.push({
        code: 'cut-off',
        severity:
          bad.length / pins.length >= QUALITY.majority ? 'block' : 'warn',
        nubs: [],
        pins: uniq(bad),
        message: `The reference ${bad.length === 1 ? 'pin' : 'pins'} (${pinList(uniq(bad))}) ${bad.length === 1 ? 'is' : 'are'} cut off by the edge of the photo, so ${bad.length === 1 ? 'its' : 'their'} reading is wrong${bad.length / pins.length >= QUALITY.majority ? '' : '; the other pins of the colour are used'}.`,
        retake:
          'Retake with the whole plate in frame and some empty space beyond the first and last pin on both sides.',
      });
  }
  if (opts.paper) {
    const h = paperHalf(img);
    const paper = { cx: opts.paper.x, cy: opts.paper.y, halfW: h, halfH: h };
    if (!boxStats(img, paper).inside)
      issues.push({
        code: 'cut-off',
        severity: 'warn',
        nubs: [],
        message: 'The white paper patch reaches past the edge of the photo.',
        retake: 'Click a spot of the paper that is well inside the photo.',
      });
  }
  {
    // 2. too few pixels per nub ----------------------------------------------------------------------------
    const px = all.map((g) => ({
      g,
      box: Math.min(
        ...[g.centre, g.k, g.w]
          .filter((b): b is Box => !!b)
          .map((b) => boxStats(img, b).n),
      ),
    }));
    const diaMin = Math.min(...all.map((g) => g.dia));
    const boxMin = Math.min(...px.map((p) => p.box));
    const lowest = Math.min(
      diaMin / QUALITY.nubPxBlock,
      boxMin / QUALITY.boxPxBlock,
    );
    const bad = (nubPx: number, boxPx: number) =>
      px.filter((p) => p.g.dia < nubPx || p.box < boxPx).map((p) => p.g.index);
    const block = bad(QUALITY.nubPxBlock, QUALITY.boxPxBlock);
    const warn = bad(QUALITY.nubPxWarn, QUALITY.boxPxWarn);
    if (warn.length)
      issues.push({
        code: 'low-resolution',
        severity: block.length ? 'block' : 'warn',
        nubs: uniq(block.length ? block : warn),
        value: lowest,
        message: `Each nub is only about ${Math.round(diaMin)} px across (the smallest sample box holds ${boxMin} pixels), too few for a steady reading.`,
        retake:
          'Move the camera closer or zoom in so the plate fills the frame, and use the full resolution of the camera.',
      });
  }

  // 3. clipped highlights / crushed shadows -----------------------------------------------------------
  const clippedRef: number[] = [],
    clippedW: number[] = [],
    clippedColour: number[] = [],
    crushedK: number[] = [];
  const wReads: { index: number; lin: RGB }[] = [];
  const kReads: { index: number; lin: RGB }[] = [];
  for (const g of all) {
    const c = boxStats(img, g.centre);
    if (g.ref === 'W') wReads.push({ index: g.index, lin: c.lin });
    if (g.ref === 'K') kReads.push({ index: g.index, lin: c.lin });
    if (g.ref === 'W') {
      if (c.lin.some((v) => v >= CLIP_LIN) || c.clip >= QUALITY.clipFracRef)
        clippedRef.push(g.index);
    } else if (c.clip >= QUALITY.clipFrac) clippedColour.push(g.index);
    if (g.ref === 'K' && c.crush >= QUALITY.crushFrac) crushedK.push(g.index);
    if (g.w) {
      const w = boxStats(img, g.w);
      if (g.ref !== 'W') wReads.push({ index: g.index, lin: w.lin });
      if (w.clip >= QUALITY.clipFracRef || w.lin.some((v) => v >= CLIP_LIN))
        clippedW.push(g.index);
    }
    if (g.k) {
      const k = boxStats(img, g.k);
      if (g.ref !== 'K') kReads.push({ index: g.index, lin: k.lin });
      if (k.crush >= QUALITY.crushFrac) crushedK.push(g.index);
    }
  }
  // reference pins: the median of a colour's pins is the reading; a problem is a block only when most pins have it
  const clippedPinsW: number[] = [],
    crushedPinsK: number[] = [];
  for (const { pins = [] } of rows) {
    const ws = pins.filter((g) => g.ref === 'W'),
      ks = pins.filter((g) => g.ref === 'K');
    for (const g of ws) {
      const c = boxStats(img, g.centre);
      wReads.push({ index: g.index, lin: c.lin });
      if (c.lin.some((v) => v >= CLIP_LIN) || c.clip >= QUALITY.clipFracRef)
        clippedPinsW.push(g.index);
    }
    for (const g of ks) {
      const c = boxStats(img, g.centre);
      kReads.push({ index: g.index, lin: c.lin });
      if (c.crush >= QUALITY.crushFrac) crushedPinsK.push(g.index);
    }
    const most =
      clippedPinsW.length / Math.max(1, ws.length) >= QUALITY.majority;
    if (clippedPinsW.length)
      issues.push({
        code: 'clipped-highlights',
        severity: most ? 'block' : 'warn',
        nubs: [],
        pins: uniq(clippedPinsW),
        message: `The white reference ${clippedPinsW.length === 1 ? 'pin' : 'pins'} (${pinList(uniq(clippedPinsW))}) ${clippedPinsW.length === 1 ? 'is' : 'are'} overexposed: ${clippedPinsW.length === 1 ? 'its' : 'their'} brightest channel is at or near 255${most ? ', so the colours cannot be scaled' : '; the other white pins are used'}.`,
        retake:
          'Retake in dimmer light or lower the exposure (tap a white pin and slide the brightness down) so the white pins read light grey, not pure white.',
      });
    if (crushedPinsK.length)
      issues.push({
        code: 'crushed-shadows',
        severity: 'warn',
        nubs: [],
        pins: uniq(crushedPinsK),
        message: `The black reference ${crushedPinsK.length === 1 ? 'pin' : 'pins'} (${pinList(uniq(crushedPinsK))}) read${crushedPinsK.length === 1 ? 's' : ''} pure black (0): the shadows are crushed, so dark colours cannot be told apart.`,
        retake:
          'Retake with more light or a higher exposure so the black pins read very dark grey rather than 0.',
      });
  }
  if (clippedRef.length)
    issues.push({
      code: 'clipped-highlights',
      severity: 'block',
      nubs: uniq(clippedRef),
      message: `The white reference (${list(uniq(clippedRef))}) is overexposed: its brightest channel is at or near 255, so it cannot be used to scale the colours.`,
      retake:
        'Retake in dimmer light or lower the exposure (tap the white nub and slide the brightness down) so the white nub reads light grey, not pure white.',
    });
  const wMany = clippedW.length / Math.max(1, total) >= QUALITY.majority;
  if (clippedW.length && !clippedRef.length)
    issues.push({
      code: 'clipped-highlights',
      severity: wMany ? 'block' : 'warn',
      nubs: uniq(clippedW),
      message: `The white band of ${list(uniq(clippedW))} is overexposed (at or near 255).`,
      retake:
        'Retake with less light on the plate or a lower exposure; avoid a lamp or window shining straight onto the nubs.',
    });
  const colourOnly = uniq(clippedColour).filter((i) => !clippedW.includes(i));
  if (colourOnly.length)
    issues.push({
      code: 'clipped-highlights',
      severity: 'warn',
      nubs: colourOnly,
      message: `${list(colourOnly)} ${colourOnly.length === 1 ? 'has' : 'have'} highlights at or near 255 in a colour channel, so the true colour is lost.`,
      retake:
        'Retake with a lower exposure so the brightest nub is not pure white; a bright reflection also does this.',
    });
  if (crushedK.length)
    issues.push({
      code: 'crushed-shadows',
      severity: 'warn',
      nubs: uniq(crushedK),
      message: `The black reference (${list(uniq(crushedK))}) reads pure black (0): the shadows are crushed, so dark colours cannot be told apart.`,
      retake:
        'Retake with more light or a higher exposure so the black nub reads very dark grey rather than 0.',
    });

  // 1b. do the row references give a usable normalization (same decision the measurement makes) ---
  const noRef: number[] = [];
  let lowContrastRef = false;
  for (const { refs, label, nubs, pins } of rows) {
    if (pins?.length) {
      // reference pins: usable = in frame and neither clipped (W) nor crushed (K); fewer than 2 of a colour is none
      const usable = (c: 'K' | 'W') =>
        pins.filter(
          (g) =>
            g.ref === c &&
            !pinCut.includes(g.index) &&
            !(c === 'W' ? clippedPinsW : crushedPinsK).includes(g.index),
        );
      const med = (gs: NubGeom[]): RGB | undefined => {
        const r = gs.map((g) => boxStats(img, g.centre).lin);
        return r.length >= 2
          ? ([0, 1, 2].map((c) => medOf(r.map((v) => v[c]))) as RGB)
          : undefined;
      };
      const uW = usable('W'),
        uK = usable('K');
      const paper = opts.paper
        ? samplePatch(img, opts.paper.x, opts.paper.y, paperHalf(img))
        : undefined;
      const choice = chooseNorm({ white: med(uW), black: med(uK), paper });
      if (choice.refusal) {
        lowContrastRef = true;
        noRef.push(...pins.map((g) => g.index));
        continue;
      }
      if (!paper && (uW.length < 2 || uK.length < 2)) {
        noRef.push(...pins.map((g) => g.index));
        continue;
      }
      const known = pinCut.length || clippedPinsW.length || crushedPinsK.length;
      if (choice.method && choice.method !== 'kw' && !known)
        issues.push({
          code: 'reference-fallback',
          severity: 'warn',
          nubs: [],
          pins: uniq(pins.map((g) => g.index)),
          message: `Row ${label} cannot use both the black and the white reference pins (${choice.reasons.join('; ')}); it is normalized by ${NORM_LABEL[choice.method]} instead, which is less accurate.`,
          retake:
            'Make sure the black and white reference pins are in frame, lit like the units and not glared; or include a white paper in the photo and click it.',
        });
      continue;
    }
    if (refs.white === undefined && refs.black === undefined) continue;
    const lin = (r: 'K' | 'W') => {
      const g = nubs.find((n) => n.ref === r);
      return g ? boxStats(img, g.centre).lin : undefined;
    };
    const paper = opts.paper
      ? samplePatch(img, opts.paper.x, opts.paper.y, paperHalf(img))
      : undefined;
    const choice = chooseNorm({
      white: lin('W'),
      black: lin('K'),
      paper,
      missing: refs.missing,
    });
    // a reference that is cut off or clipped was reported above; do not repeat it as a fallback
    const known = nubs.some(
      (n) =>
        n.ref && (refCut.includes(n.index) || clippedRef.includes(n.index)),
    );
    if (choice.refusal) lowContrastRef = true;
    if (!choice.method) noRef.push(...nubs.map((n) => n.index));
    else if (
      choice.method !== 'kw' &&
      !known &&
      // a row that has only one reference by design is not a fallback
      refs.black !== undefined &&
      refs.white !== undefined
    )
      issues.push({
        code: 'reference-fallback',
        severity: 'warn',
        nubs: uniq(nubs.filter((n) => n.ref).map((n) => n.index)),
        message: `Row ${label} cannot use both black and white reference nubs (${choice.reasons.join('; ')}); it is normalized by ${NORM_LABEL[choice.method]} instead, which is less accurate.`,
        retake:
          'Make sure the black and white reference nubs are in frame, lit like the others and not marked missing; or include a white paper in the photo and click it.',
      });
  }
  if (noRef.length)
    issues.push({
      code: 'no-reference',
      severity: 'block',
      nubs: [],
      message: lowContrastRef
        ? LOW_CONTRAST_MESSAGE
        : rows.some((r) => r.pins?.length)
          ? 'No usable black or white reference in at least one row (a row needs at least 2 usable reference pins of each colour), and no paper marked, so the colours cannot be scaled.'
          : 'No usable black or white reference in at least one row, and no paper marked, so the colours cannot be scaled.',
      retake: rows.some((r) => r.pins?.length)
        ? 'Retake with the reference pins in frame and lit like the units, or put a white sheet of paper in the photo and click it.'
        : 'Retake with the reference nubs in frame and lit like the others, or put a white sheet of paper in the photo and click it.',
    });

  // 4. white balance and phone processing, from the white / black references --------------------
  if (wReads.length) {
    const w: RGB = [0, 1, 2].map((c) =>
      medOf(wReads.map((r) => r.lin[c])),
    ) as RGB;
    const lo = Math.max(1e-6, Math.min(...w));
    const tint = Math.max(...w) / lo;
    const clipped = new Set([...clippedRef, ...clippedW]);
    const pinsW = rows
      .flatMap((r) => r.pins ?? [])
      .filter((g) => g.ref === 'W');
    if (clippedPinsW.length / Math.max(1, pinsW.length) >= QUALITY.majority)
      clipped.add(-1);
    if (tint > QUALITY.tintWarn && !clipped.size)
      issues.push({
        code: 'white-balance',
        severity: tint > QUALITY.tintBlock ? 'block' : 'warn',
        nubs: [],
        value: tint,
        message: `The white reference looks strongly ${castName(w)} (its strongest channel is ${tint.toFixed(1)} times its weakest, a neutral white would be near 1), so the colour cast is heavy.`,
        retake:
          'Retake under white daylight-type light (a warm or coloured lamp or a coloured wall nearby causes this), or set the phone white balance by tapping the white nub or the paper.',
      });
  }
  if (wReads.length && kReads.length) {
    const wM = medOf(wReads.map((r) => mean(r.lin)));
    const kM = medOf(kReads.map((r) => mean(r.lin)));
    const ratio = kM / Math.max(1e-6, wM);
    if (ratio > QUALITY.blackToWhiteWarn)
      issues.push({
        code: 'processing',
        severity:
          ratio > QUALITY.blackToWhiteBlock && !opts.robust ? 'block' : 'warn',
        nubs: [],
        value: ratio,
        message: `The black reference reads ${pct(ratio)} as bright as the white one (normally about 3%). That points to HDR, night mode or auto-brightening flattening the photo, or to a glare or reflection on the black.`,
        retake:
          'Turn off HDR, Night mode, Live Photo and any filters and take a plain JPEG; keep the light off the front of the nubs.',
      });
  }

  // 5. glare, uneven light, lighting gradient (banded plate: per-nub bands; on the old plate a glared black
  // reference shows as the black-to-white ratio above) -----------------------
  if (banded) {
    const glare: number[] = [],
      uneven: number[] = [],
      flat: number[] = [];
    const wLum: { index: number; lum: number }[] = [];
    for (const g of all) {
      if (g.ref || !g.k || !g.w || !g.wTop || !g.wBottom) continue;
      const K = boxStats(img, g.k).lin,
        W = boxStats(img, g.w).lin;
      const flaw = diagnoseBands(
        K,
        W,
        boxStats(img, g.wTop).lin,
        boxStats(img, g.wBottom).lin,
      );
      if (flaw?.code === 'glare') glare.push(g.index);
      else if (flaw?.code === 'uneven') uneven.push(g.index);
      else if (flaw?.code === 'flat') flat.push(g.index);
      if (!flaw) wLum.push({ index: g.index, lum: mean(W) });
    }
    const nonRef = all.filter((g) => !g.ref).length;
    const frac = (n: number[]) => n.length / Math.max(1, nonRef);
    if (glare.length)
      issues.push({
        code: 'glare',
        severity: 'warn',
        nubs: uniq(glare),
        message: `Glare or a reflection lights the black band of ${list(uniq(glare))}; those nubs fall back to the row references.`,
        retake:
          'Retake with the light higher or to the side and the camera a little above the plate, so no lamp or window reflects off the nubs.',
      });
    if (uneven.length && !opts.robust)
      issues.push({
        code: 'uneven-light',
        severity: frac(uneven) >= QUALITY.majority ? 'block' : 'warn',
        nubs: uniq(uneven),
        value: frac(uneven),
        message: `The white band is unevenly lit (more than ${pct(W_UNIFORM_TOL)} lighter at one end) on ${list(uniq(uneven))}: a shadow edge or a strong light gradient crosses them; those nubs fall back to the row references.`,
        retake:
          'Retake with soft, even light from above the camera (no hard shadows, no lamp close to one side).',
      });
    if (flat.length)
      issues.push({
        code: 'low-contrast',
        severity: frac(flat) >= QUALITY.majority ? 'block' : 'warn',
        nubs: uniq(flat),
        message: `The white band is not clearly brighter than the black band on ${list(uniq(flat))}.`,
        retake:
          'Retake with brighter, even light and the exposure set so the white nub is light grey.',
      });
    // brightness spread of the white bands along each row (what the per-nub correction has to absorb)
    for (const { nubs } of opts.robust ? [] : rows) {
      const lums = nubs
        .map((g) => wLum.find((w) => w.index === g.index)?.lum)
        .filter((v): v is number => v !== undefined);
      if (lums.length < 3) continue;
      const spread = Math.max(...lums) / Math.max(1e-6, Math.min(...lums));
      if (spread > QUALITY.gradientWarn) {
        const dark = nubs
          .filter((g) => {
            const l = wLum.find((w) => w.index === g.index)?.lum;
            return (
              l !== undefined && l < Math.max(...lums) / QUALITY.gradientWarn
            );
          })
          .map((g) => g.index);
        issues.push({
          code: 'lighting-gradient',
          severity: spread > QUALITY.gradientBlock ? 'block' : 'warn',
          nubs: uniq(dark),
          value: spread,
          message: `The light across the plate varies ${spread.toFixed(1)} times between the brightest and darkest nub (${dark.length ? list(uniq(dark)) + ' are the dark end' : 'darkest end'}), more than the per-nub correction can cancel.`,
          retake:
            'Light the plate evenly: a lamp or window straight above or behind the camera, further away, with no other lamp to one side.',
        });
        break;
      }
    }
    // vertical light: the row's white nub at colour height vs its white band
    for (const { nubs } of opts.robust ? [] : rows) {
      const w = nubs.find((g) => g.ref === 'W');
      if (!w?.w) continue;
      const band = boxStats(img, w.w).lin;
      const col = boxStats(img, w.centre).lin;
      const dev = Math.max(
        ...col.map((v, c) => Math.abs(v / Math.max(1e-6, band[c]) - 1)),
      );
      if (dev > QUALITY.verticalWarn) {
        issues.push({
          code: 'lighting-gradient',
          severity: dev > QUALITY.verticalBlock ? 'block' : 'warn',
          nubs: [w.index],
          value: dev,
          message: `The light changes strongly with height on the white nub (${pct(dev)} between its white band and its colour wall), more than the vertical correction can fix.`,
          retake:
            'Light the plate from straight above the camera so the top and bottom of the nubs get the same light; avoid a low lamp in front.',
        });
        break;
      }
    }
  }
  {
    // 6. blur ---------------------------------------------------------------------------------------------
    const rel: { index: number; v: number }[] = [];
    for (const g of all) {
      const pad = 0.1 * g.dia;
      const w = edgeWidth(img, {
        ...g.footprint,
        x0: g.footprint.x0 - pad,
        x1: g.footprint.x1 + pad,
      });
      if (w !== undefined) rel.push({ index: g.index, v: w / g.dia });
    }
    if (rel.length >= 3) {
      const m = medOf(rel.map((r) => r.v));
      if (m > QUALITY.blurWarn) {
        const worst = rel
          .filter((r) => r.v > QUALITY.blurWarn)
          .map((r) => r.index);
        issues.push({
          code: 'blur',
          severity: m > QUALITY.blurBlock && !opts.robust ? 'block' : 'warn',
          nubs: uniq(worst),
          value: m,
          message: `The photo is blurry: edges are smeared over about ${pct(m)} of a nub width (sharp is under ${pct(QUALITY.blurWarn)}), so band edges bleed into each other.`,
          retake:
            'Hold the phone steady (rest it on something or use the timer), tap the plate to focus, and keep it at least 20 cm away so it can focus.',
        });
      }
    }
  }
  return issues;
}
