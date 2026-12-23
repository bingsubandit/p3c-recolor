// Photo measurement: sample a median patch at each nub, convert to linear sRGB and normalize by the
// row's own black/white reference nubs (two-point; automatic fallbacks) so the numbers are comparable with the light model's white-normalised predictions.
import { SCALE_FLOOR, srgbToLinear, type RGB } from '../color';
import { median } from './stats';
import { encodedToLinearSrgb, type PhotoColorSpace } from './photoDecode';
import { STRIP } from '../stripGeometry';
import {
  MIN_REFERENCE_CONTRAST,
  REQUIRE_PAPER_WHEN_LOW_CONTRAST,
  minReferenceContrast,
} from './referenceContrastCore';

export interface ImageLike {
  width: number;
  height: number;
  /** RGBA, 8 bit */
  data: ArrayLike<number>;
  /**
   * RAW photos: the pixels are already linear. `dataF32` is RGBA linear-light floats (0..1, same pixel
   * grid as `data`); patch reading then skips the sRGB curve. `data` stays as an sRGB 8-bit display copy.
   */
  linear?: true;
  dataF32?: ArrayLike<number>;
  /** colour space of `data` (default sRGB) */
  colorSpace?: PhotoColorSpace;
}
export interface Pt {
  x: number;
  y: number;
}

/** A white nub reads about this fraction of what the paper reads (paper is brighter than 3-wall white PLA). */
export const PAPER_TO_WHITE = 0.9;
/** White-normalised linear value the model assigns to the white filament (model.measuredBase[4]). */
export const DEFAULT_WHITE_BASE: RGB = [0.85, 0.85, 0.85];
export const DEFAULT_BLACK_BASE: RGB = [0.0221, 0.0223, 0.0255];

/** What a photo shows: the vertical walls (side view) or the 45 degree cones (view from above). */
export type PhotoKind = 'wall' | 'cone';

/** Median of a half-width x half-height box around (cx, cy), per channel in sRGB, returned as linear RGB. */
export function samplePatch(
  img: ImageLike,
  cx: number,
  cy: number,
  halfW: number,
  halfH: number = halfW,
): RGB {
  const x0 = Math.max(0, Math.floor(cx - halfW));
  const x1 = Math.min(img.width - 1, Math.ceil(cx + halfW));
  const y0 = Math.max(0, Math.floor(cy - halfH));
  const y1 = Math.min(img.height - 1, Math.ceil(cy + halfH));
  const ch: number[][] = [[], [], []];
  const f32 = img.linear ? img.dataF32 : undefined;
  if (!f32 && img.colorSpace && img.colorSpace !== 'srgb') {
    // convert each pixel to linear sRGB (float, unclamped), then take the median per channel
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = (y * img.width + x) * 4;
        const l = encodedToLinearSrgb(
          img.data[i],
          img.data[i + 1],
          img.data[i + 2],
          img.colorSpace,
        );
        for (let c = 0; c < 3; c++) ch[c].push(l[c]);
      }
    return ch.map((v) => median(v)) as RGB;
  }
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const i = (y * img.width + x) * 4;
      for (let c = 0; c < 3; c++) ch[c].push((f32 ?? img.data)[i + c]);
    }
  if (f32) return ch.map((v) => median(v)) as RGB;
  return ch.map((v) => srgbToLinear(median(v) / 255)) as RGB;
}

/** n points evenly spaced from first to last (inclusive). */
export function nubCenters(first: Pt, last: Pt, n: number): Pt[] {
  if (n <= 1) return [{ ...first }];
  return Array.from({ length: n }, (_, i) => ({
    x: first.x + ((last.x - first.x) * i) / (n - 1),
    y: first.y + ((last.y - first.y) * i) / (n - 1),
  }));
}

/**
 * Patch half sizes from the nub spacing in pixels. A round nub reads best on the camera-facing center
 * column of its wall: about 40% of the apparent diameter wide and 60% of the wall height tall, so a
 * narrow specular highlight is rejected by the median.
 */
export function patchSize(
  first: Pt,
  last: Pt,
  n: number,
  kind: PhotoKind = 'wall',
): { halfW: number; halfH: number } {
  const spacing = Math.hypot(last.x - first.x, last.y - first.y) / (n - 1 || 1);
  if (kind === 'cone') {
    // roof photo (about 45 deg above): the camera-facing slope of the cone is a thin band, so a
    // smaller box than the wall patch; the user clicks its middle
    return {
      halfW: Math.max(2, ((spacing * STRIP.nubDiameter) / STRIP.pitch) * 0.12),
      halfH: Math.max(2, ((spacing * STRIP.coneHeight) / STRIP.pitch) * 0.2),
    };
  }
  const dia = (spacing * STRIP.nubDiameter) / STRIP.pitch;
  const wall = (spacing * STRIP.wallHeight) / STRIP.pitch;
  return {
    halfW: Math.max(2, dia * 0.2),
    halfH: Math.max(2, wall * 0.3),
  };
}

/** Patch used for the paper reference: a larger box than a nub patch. */
export const paperHalf = (img: ImageLike): number =>
  Math.max(4, Math.round(Math.min(img.width, img.height) * 0.01));

/** 'black' only removes the black offset (no brightness scale); it is a last resort. */
export type NormMode = 'paper' | 'white' | 'kw' | 'black';

export interface Anchors {
  /** raw linear reading of the paper patch */
  paper?: RGB;
  /** raw linear readings of the white / black reference nubs (of this photo) */
  white?: RGB;
  black?: RGB;
  /** model values the references should map to (white-normalised linear) */
  whiteBase?: RGB;
  blackBase?: RGB;
}

const floor = (v: number) => Math.max(SCALE_FLOOR, v);

/**
 * Reference-relative reading of a raw linear value: no model enters. 'kw': (raw - K) / (W - K); 'white': raw / W;
 * 'paper': raw / (paper * PAPER_TO_WHITE); all unfloored. 'black' has no relative scale (it only removes the
 * black offset: rel = raw - K, in raw units); it is not a score target (see `isRelative`).
 */
export function relativeToRefs(raw: RGB, mode: NormMode, a: Anchors): RGB {
  const out: RGB = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    if (mode === 'paper') {
      if (!a.paper) throw new Error('No paper reference');
      out[c] = raw[c] / (a.paper[c] * PAPER_TO_WHITE);
    } else if (mode === 'black') {
      if (!a.black) throw new Error('No black reference');
      out[c] = raw[c] - a.black[c];
    } else if (mode === 'white') {
      if (!a.white) throw new Error('No white reference');
      out[c] = raw[c] / a.white[c];
    } else {
      if (!a.white || !a.black) throw new Error('No black/white references');
      const den = a.white[c] - a.black[c];
      if (den <= 0)
        throw new Error('White reference is not brighter than black');
      out[c] = (raw[c] - a.black[c]) / den;
    }
  }
  return out;
}

/** True when `relativeToRefs` gives a reference-relative value (every mode but 'black'). */
export const isRelative = (mode: NormMode): boolean => mode !== 'black';

/**
 * Map a reference-relative value onto the model's scale (the customer's fit input), floored at 1e-5. Only
 * the bases enter. 'kw': rel * (bW - bK) + bK; 'white' and 'paper': rel * bW; 'black': rel + bK.
 */
export function toModelScale(
  rel: RGB,
  mode: NormMode,
  a: Pick<Anchors, 'whiteBase' | 'blackBase'>,
): RGB {
  return unfloored(rel, mode, a).map(floor) as RGB;
}

/**
 * The channels whose reading on the model scale is at or below 0 before the floor. 0 is the smallest reflectance the
 * model can produce, so such a reading is outside what it can match (a colour outside linear sRGB, clipped by the
 * decoder): project/research/card-clip-prereg-2026-12.md.
 */
export function outOfRange(
  rel: RGB,
  mode: NormMode,
  a: Pick<Anchors, 'whiteBase' | 'blackBase'>,
): number[] {
  return unfloored(rel, mode, a).flatMap((v, c) => (v <= 0 ? [c] : []));
}

/**
 * The flag of one measured nub, as a field to spread into it (absent when every channel is in range): a channel is out
 * of range when its raw reading is at or below 0 in the working space (the decoder clipped it) or its scaled reading
 * is (`outOfRange`). The raw condition does not depend on how dark the black reference read. Readings that were stored
 * without their raw values have the scaled condition alone.
 */
export function rangeFlag(
  raw: RGB,
  rel: RGB,
  mode: NormMode,
  a: Pick<Anchors, 'whiteBase' | 'blackBase'>,
): { outOfRange?: number[] } {
  const scaled = outOfRange(rel, mode, a);
  const c = [0, 1, 2].filter((i) => raw[i] <= 0 || scaled.includes(i));
  return c.length ? { outOfRange: c } : {};
}

function unfloored(
  rel: RGB,
  mode: NormMode,
  a: Pick<Anchors, 'whiteBase' | 'blackBase'>,
): RGB {
  const bW = a.whiteBase ?? DEFAULT_WHITE_BASE;
  const bK = a.blackBase ?? DEFAULT_BLACK_BASE;
  const out: RGB = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const v =
      mode === 'kw'
        ? rel[c] * (bW[c] - bK[c]) + bK[c]
        : mode === 'black'
          ? rel[c] + bK[c]
          : rel[c] * bW[c];
    out[c] = v;
  }
  return out;
}

/** Map a raw linear reading to the model's white-normalised linear scale (= toModelScale of relativeToRefs). */
export function normalizeLin(raw: RGB, mode: NormMode, a: Anchors): RGB {
  return toModelScale(relativeToRefs(raw, mode, a), mode, a);
}

/** `normalizeLin` with the out-of-range flag of the same reading. */
export function scaledReading(
  raw: RGB,
  mode: NormMode,
  a: Anchors,
): { lin: RGB; outOfRange?: number[] } {
  const rel = relativeToRefs(raw, mode, a);
  return {
    lin: toModelScale(rel, mode, a),
    ...rangeFlag(raw, rel, mode, a),
  };
}

/** One photographed row: where its nubs are and which plan nub each position is. */
export interface RowShot {
  /**
   * Banded plate: height above the plinth top of the clicked point (the middle of the colour wall). Set:
   * every nub is normalized with its own black and white band (see measureBanded). Absent: old plate,
   * row-level references only.
   */
  markerZ?: number;
  image: ImageLike;
  /** plan nub indices in left-to-right (first-to-last click) order */
  nubIndices: number[];
  /** nub centers in image px (interpolated, possibly hand-adjusted) */
  centers: Pt[];
  paper?: Pt;
  kind?: PhotoKind;
}

export interface MeasuredNub {
  index: number;
  raw: RGB;
  lin: RGB;
  /** channels whose reading is at or below 0 before the floor (`outOfRange`); absent when there is none */
  outOfRange?: number[];
  /** normalization used for this nub's row, and the reference values it mapped to (see roof.ts) */
  norm?: NormMethod;
  whiteBase?: RGB;
  blackBase?: RGB;
  /** banded plate: true when this nub was normalized by its own black/white bands, false for the row references */
  perNub?: boolean;
  /** banded plate: why this nub fell back to the row references (shadow edge, glare, ...) */
  warning?: string;
  /**
   * card: the reading relative to the references that were used (unfloored, independent of the bases; 'black'
   * mode: the offset-removed raw value, see `isRelative`), its standard error, and the K and W readings it was
   * made against (W after the bleed factor). `stripK` and `stripW` are the indices in `plan.strips` of the
   * black and white strip beside the cell (null: card-wide references); they name that neighbour, not the
   * only source: `rel` uses the row's fitted white line at the cell centre when two or more white strips are
   * usable (cardMeasure.ts, `rowW`), so `refW` can differ from the reading of strip `stripW`.
   * `lin` = floor(toModelScale(rel)).
   */
  rel?: RGB;
  relSe?: RGB;
  refK?: RGB;
  refW?: RGB;
  stripK?: number | null;
  stripW?: number | null;
  /** card: standard error (per channel, normalised linear) of this value from its patch's sampling error; the cross-photo flag G6 (guards.ts) uses it */
  se?: RGB;
  /** banded plate: the nub's own K and W band readings (raw, decoded linear, before the W bleed factor): the v2 joint fit reads them as windows */
  bands?: { k: RGB; w: RGB };
}

export interface RowRefs {
  /** plan indices of this row's K / W reference nubs (absent: the plate has none) */
  black?: number;
  white?: number;
  /** the user marked the reference as unusable */
  missing?: { black?: boolean; white?: boolean };
}

function rawReadings(shot: RowShot): RGB[] {
  const n = shot.centers.length;
  const { halfW, halfH } = patchSize(
    shot.centers[0],
    shot.centers[n - 1],
    n,
    shot.kind,
  );
  return shot.centers.map((p) =>
    samplePatch(shot.image, p.x, p.y, halfW, halfH),
  );
}

function anchorsOf(
  shot: RowShot,
  raws: RGB[],
  refs: { black?: number; white?: number },
  bases?: { whiteBase?: RGB; blackBase?: RGB },
): Anchors {
  const at = (idx?: number) =>
    idx === undefined ? undefined : raws[shot.nubIndices.indexOf(idx)];
  const anchors: Anchors = {
    ...bases,
    white: at(refs.white),
    black: at(refs.black),
  };
  if (shot.paper) {
    const h = paperHalf(shot.image);
    anchors.paper = samplePatch(shot.image, shot.paper.x, shot.paper.y, h);
  }
  return anchors;
}

/** Measure every nub of one row with an explicit normalization mode. */
export function measureShot(
  shot: RowShot,
  mode: NormMode,
  refs: { black?: number; white?: number },
  bases?: { whiteBase?: RGB; blackBase?: RGB },
): MeasuredNub[] {
  const raws = rawReadings(shot);
  const anchors = anchorsOf(shot, raws, refs, bases);
  return raws.map((raw, i) => ({
    index: shot.nubIndices[i],
    raw,
    ...scaledReading(raw, mode, anchors),
  }));
}

/** sRGB 0.98 in linear light: a reference at or above this in any channel is clipped. */
export const CLIP_LIN = srgbToLinear(0.98);
/** A white reference must exceed the black one by this much (linear) in every channel. */
export const MIN_WK_MARGIN = 0.05;
/** See chooseNorm: false keeps the legacy fallback for a white reference that is not brighter than black. */
export const REFUSE_WHEN_WHITE_NOT_BRIGHTER = false;
/** A black reference reading brighter than this (mean, linear) is not black. */
export const MAX_BLACK_MEAN = 0.25;

export type NormMethod = 'kw' | 'paper' | 'white' | 'black';
export const NORM_LABEL: Record<NormMethod, string> = {
  kw: 'black + white reference nubs',
  paper: 'white paper',
  white: 'white reference nub only (one point)',
  black: 'black reference nub only (offset, no brightness scale)',
};

export interface NormChoice {
  method: NormMethod | null;
  /** why a better method was not used */
  reasons: string[];
  /** set when no method is returned because the black and white references are too alike and no paper is marked */
  refusal?: 'low-contrast';
}

/** Pick the normalization for one row from its raw reference readings (two-point unless a reference is unusable). */
export function chooseNorm(a: {
  white?: RGB;
  black?: RGB;
  paper?: RGB;
  missing?: { black?: boolean; white?: boolean };
  /** measure anyway in the old offset-only mode (the quality check still blocks the fit until overridden) */
  keepLowContrast?: boolean;
}): NormChoice {
  const reasons: string[] = [];
  let w = a.white,
    k = a.black;
  let lowContrast = false;
  if (a.missing?.white && w) {
    reasons.push('white reference marked missing');
    w = undefined;
  }
  if (a.missing?.black && k) {
    reasons.push('black reference marked missing');
    k = undefined;
  }
  if (w && w.some((v) => v >= CLIP_LIN)) {
    reasons.push('white reference is clipped');
    w = undefined;
  }
  if (w && k && w.some((v, c) => v < k![c] + MIN_WK_MARGIN)) {
    reasons.push('white reference is not clearly brighter than black');
    w = undefined;
    // legacy: a white that is not brighter than black at all keeps the old offset-only mode and its
    // 'reference-fallback' warning (pinned by photoQuality.snapshot.test.ts); flip to refuse it as well
    if (REFUSE_WHEN_WHITE_NOT_BRIGHTER) lowContrast = true;
  }
  if (k && k.reduce((x, y) => x + y, 0) / 3 > MAX_BLACK_MEAN) {
    reasons.push('black reference is not dark');
    k = undefined;
  }
  if (w && k && minReferenceContrast(w, k) < MIN_REFERENCE_CONTRAST) {
    reasons.push('black and white references are too alike');
    w = undefined;
    lowContrast = true;
  }
  if (w && k) return { method: 'kw', reasons };
  if (!a.white && !a.missing?.white) reasons.push('no white reference nub');
  if (!a.black && !a.missing?.black) reasons.push('no black reference nub');
  if (a.paper) return { method: 'paper', reasons };
  // no silent offset-only fallback for references that are too alike (REQUIRE_PAPER_WHEN_LOW_CONTRAST)
  if (lowContrast && REQUIRE_PAPER_WHEN_LOW_CONTRAST && !a.keepLowContrast)
    return { method: null, reasons, refusal: 'low-contrast' };
  if (w) return { method: 'white', reasons };
  if (k) return { method: 'black', reasons };
  return { method: null, reasons };
}

export interface RowMeasurement {
  nubs: MeasuredNub[];
  method: NormMethod;
  reasons: string[];
  /** the references are too alike and no paper is marked: numbers are kept only so the user can override the block */
  refusal?: 'low-contrast';
  /** banded plate: per-channel factor W(colour height) / W(band height) of the row's white nub, when it was applied */
  verticalCorrection?: RGB;
}

/** Measure one row, choosing the normalization automatically (see chooseNorm). Throws when nothing is usable. */
export function measureRow(
  shot: RowShot,
  refs: RowRefs,
  bases?: { whiteBase?: RGB; blackBase?: RGB },
): RowMeasurement {
  if (shot.markerZ !== undefined && (shot.kind ?? 'wall') === 'wall')
    return measureBanded(shot, shot.markerZ, refs, bases);
  const raws = rawReadings(shot);
  const anchors = anchorsOf(shot, raws, refs, bases);
  const strict = chooseNorm({ ...anchors, missing: refs.missing });
  // refused: the quality check blocks the fit with LOW_CONTRAST_MESSAGE; "Fit anyway" (an explicit user choice) can still use the offset-only numbers
  const choice = strict.refusal
    ? chooseNorm({ ...anchors, missing: refs.missing, keepLowContrast: true })
    : strict;
  if (!choice.method)
    throw new Error(
      `No usable reference${choice.reasons.length ? ` (${choice.reasons.join('; ')})` : ''}. Mark the white paper or fix the reference nubs.`,
    );
  // keep only the anchors the chosen method needs, so a bad one cannot leak in
  const whiteBase = anchors.whiteBase ?? DEFAULT_WHITE_BASE;
  const blackBase = anchors.blackBase ?? DEFAULT_BLACK_BASE;
  const nubs = raws.map((raw, i) => ({
    index: shot.nubIndices[i],
    raw,
    ...scaledReading(raw, choice.method!, anchors),
    norm: choice.method!,
    whiteBase,
    blackBase,
  }));
  return {
    nubs,
    method: choice.method,
    reasons: choice.reasons,
    ...(strict.refusal ? { refusal: strict.refusal } : {}),
  };
}

// ---- banded plate: per-nub black / white references ---------------------------------------------------

/** Sample windows in mm above the plinth top (STRIP.refBandK / refBandW set the bands: K 0-3, W 3-10, colour 10-18). */
export const BAND_PATCH_MM = {
  k: [0.4, 1.6],
  w: [5.5, 7.5],
  colour: [13, 17],
} as const;
/** The white band reads about 1% low (light bleeding into the black below and the colour above). */
export const W_BLEED = 1.01;
/** Vertical light correction applies when any channel of W(colour height)/W(band height) is off by more than this. */
export const VERTICAL_TOL = 0.015;
/** A nub's white patch whose top and bottom halves differ by more than this (relative) is not uniformly lit. */
export const W_UNIFORM_TOL = 0.04;
/** A nub's black band reading brighter than this (mean, linear) is glare, not black. */
export const MAX_NUB_BLACK = 0.1;

export interface Box {
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
}
export interface NubBoxes {
  k: Box;
  w: Box;
  /** top / bottom half of the white patch (for the uniformity check) */
  wTop: Box;
  wBottom: Box;
  colour: Box;
}

/**
 * Sample boxes of one banded nub, from its clicked point (the middle of the colour wall, markerZ mm above
 * the plinth top). Heights map to pixels with the nub pitch in pixels (spacing / STRIP.pitch mm), measured
 * upward (smaller image y) from the click. Width: the same 40% centre column as the old plate.
 */
export function bandBoxes(p: Pt, spacing: number, markerZ: number): NubBoxes {
  const pxMm = spacing / STRIP.pitch;
  const halfW = Math.max(2, STRIP.nubDiameter * pxMm * 0.2);
  const box = (z0: number, z1: number): Box => ({
    cx: p.x,
    cy: p.y - ((z0 + z1) / 2 - markerZ) * pxMm,
    halfW,
    halfH: Math.max(1, ((z1 - z0) / 2) * pxMm),
  });
  const [w0, w1] = BAND_PATCH_MM.w,
    wm = (w0 + w1) / 2;
  return {
    k: box(...BAND_PATCH_MM.k),
    w: box(w0, w1),
    wBottom: box(w0, wm),
    wTop: box(wm, w1),
    colour: box(...BAND_PATCH_MM.colour),
  };
}

/** Nub spacing in px along a row (first to last click). */
export const rowSpacing = (centers: Pt[]): number => {
  const n = centers.length;
  return n > 1
    ? Math.hypot(
        centers[n - 1].x - centers[0].x,
        centers[n - 1].y - centers[0].y,
      ) /
        (n - 1)
    : 0;
};

const sampleBox = (img: ImageLike, b: Box) =>
  samplePatch(img, b.cx, b.cy, b.halfW, b.halfH);

/** What is wrong with one banded nub's own black / white bands (a flawed nub falls back to the row references). */
export interface BandFlaw {
  code: 'uneven' | 'glare' | 'clipped' | 'flat';
  text: string;
  /** relative top-vs-bottom difference of the white band ('uneven' only) */
  skew?: number;
}

/**
 * Check one nub's black band K, white band Wr (and its top / bottom halves) before it is used for the
 * per-nub two-point normalization. Shared by measureBanded and the photo quality checks (photoQuality.ts).
 * Without `top` and `bot` the uniformity check is skipped: the card pipeline (cardMeasure.ts) tests its white strip
 * for shadow edges with G4 instead, which passes smooth shading and refuses steps.
 */
export function diagnoseBands(
  K: RGB,
  Wr: RGB,
  top?: RGB,
  bot?: RGB,
): BandFlaw | undefined {
  const skew =
    top && bot
      ? Math.max(
          ...top.map(
            (v, c) => Math.abs(v - bot[c]) / Math.max(1e-6, (v + bot[c]) / 2),
          ),
        )
      : 0;
  if (skew > W_UNIFORM_TOL)
    return {
      code: 'uneven',
      skew,
      text: `white band is unevenly lit (${(skew * 100).toFixed(0)}% top vs bottom): shadow edge?`,
    };
  if (K.reduce((a, v) => a + v, 0) / 3 > MAX_NUB_BLACK)
    return { code: 'glare', text: 'black band reads too bright: glare?' };
  if (Wr.some((v) => v >= CLIP_LIN))
    return { code: 'clipped', text: 'white band is clipped' };
  if (Wr.some((v, c) => v < K[c] + MIN_WK_MARGIN))
    return {
      code: 'flat',
      text: 'white band is not clearly brighter than black',
    };
  return undefined;
}

/**
 * Measure one row of a banded plate. Every interior nub is normalized with its own black band (K) and
 * white band (W) readings: the colour patch is mapped with normalizeLin 'kw' (so a lighting gradient,
 * soft shadow or glare cancels per nub). W is multiplied by W_BLEED, and by the vertical light ratio of the
 * row's white nub when that is clearly not 1. A nub with a non-uniform white patch or a too bright black
 * band falls back to the row references (the row's black / white nubs, or paper), with a warning. The
 * reference nubs themselves are measured against the row references (they are the same material all the
 * way up, so they have nothing of their own to normalize with).
 */
export function measureBanded(
  shot: RowShot,
  markerZ: number,
  refs: RowRefs,
  bases?: { whiteBase?: RGB; blackBase?: RGB },
): RowMeasurement {
  const spacing = rowSpacing(shot.centers);
  const boxes = shot.centers.map((p) => bandBoxes(p, spacing, markerZ));
  const colour = boxes.map((b) => sampleBox(shot.image, b.colour));
  const at = (idx?: number) =>
    idx === undefined ? -1 : shot.nubIndices.indexOf(idx);
  const iW = at(refs.white),
    iK = at(refs.black);
  // row references: the reference nubs' own colour patches (all white / all black up the whole wall)
  const anchors = anchorsOf(shot, colour, refs, bases);
  // vertical light: W at colour height vs W at band height on the white nub
  let vert: RGB | undefined;
  if (iW >= 0) {
    const wBand = sampleBox(shot.image, boxes[iW].w);
    const ratio = colour[iW].map((v, c) => v / Math.max(1e-6, wBand[c])) as RGB;
    if (ratio.some((r) => Math.abs(r - 1) > VERTICAL_TOL)) vert = ratio;
  }
  const strict = chooseNorm({ ...anchors, missing: refs.missing });
  // refused: the quality check blocks the fit with LOW_CONTRAST_MESSAGE; "Fit anyway" (an explicit user choice) can still use the offset-only numbers
  const choice = strict.refusal
    ? chooseNorm({ ...anchors, missing: refs.missing, keepLowContrast: true })
    : strict;
  if (!choice.method)
    throw new Error(
      `No usable reference${choice.reasons.length ? ` (${choice.reasons.join('; ')})` : ''}. Mark the white paper or fix the reference nubs.`,
    );
  const whiteBase = anchors.whiteBase ?? DEFAULT_WHITE_BASE;
  const blackBase = anchors.blackBase ?? DEFAULT_BLACK_BASE;
  const twoPoint = choice.method === 'kw';
  const nubs = colour.map((raw, i): MeasuredNub => {
    const row = (warning?: string): MeasuredNub => ({
      index: shot.nubIndices[i],
      raw,
      ...scaledReading(raw, choice.method!, anchors),
      norm: choice.method!,
      whiteBase,
      blackBase,
      perNub: false,
      ...(warning ? { warning } : {}),
    });
    if (i === iW || i === iK || !twoPoint) return row();
    const b = boxes[i];
    const K = sampleBox(shot.image, b.k);
    const Wr = sampleBox(shot.image, b.w);
    const top = sampleBox(shot.image, b.wTop);
    const bot = sampleBox(shot.image, b.wBottom);
    const flaw = diagnoseBands(K, Wr, top, bot);
    const warning = flaw?.text;
    if (warning) return row(`${warning}; using the row references`);
    const W = Wr.map((v, c) => v * W_BLEED * (vert ? vert[c] : 1)) as RGB;
    return {
      index: shot.nubIndices[i],
      raw,
      ...scaledReading(raw, 'kw', {
        white: W,
        black: K,
        whiteBase,
        blackBase,
      }),
      norm: 'kw',
      whiteBase,
      blackBase,
      perNub: true,
      bands: { k: K, w: Wr },
    };
  });
  return {
    nubs,
    method: choice.method,
    reasons: choice.reasons,
    ...(strict.refusal ? { refusal: strict.refusal } : {}),
    ...(vert ? { verticalCorrection: vert } : {}),
  };
}

/** One photo with several rows (each with its own clicked end points and references). */
export interface PhotoRow {
  nubIndices: number[];
  centers: Pt[];
  refs: RowRefs;
}
export interface PhotoShot {
  image: ImageLike;
  rows: PhotoRow[];
  paper?: Pt;
  /** default 'wall' */
  kind?: PhotoKind;
  /** banded plate: see RowShot.markerZ (wall photos only; the roof photo always uses row references) */
  markerZ?: number;
}

/** Measure all rows of one photo; a row that cannot be measured yields an error string. */
export function measurePhoto(
  photo: PhotoShot,
  bases?: { whiteBase?: RGB; blackBase?: RGB },
): (RowMeasurement | string | null)[] {
  return photo.rows.map((r) => {
    if (r.centers.length !== r.nubIndices.length) return null;
    try {
      return measureRow(
        {
          image: photo.image,
          nubIndices: r.nubIndices,
          centers: r.centers,
          paper: photo.paper,
          kind: photo.kind,
          markerZ: photo.markerZ,
        },
        r.refs,
        bases,
      );
    } catch (e) {
      return (e as Error).message;
    }
  });
}
