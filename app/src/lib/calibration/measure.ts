// Photo measurement: sample a median patch at each nub, convert to linear sRGB and normalize by a
// white reference so the numbers are comparable with the light model's white-normalised predictions.
import { srgbToLinear, type RGB } from '../color';
import { median } from './stats';

export interface ImageLike {
  width: number;
  height: number;
  /** RGBA, 8 bit */
  data: ArrayLike<number>;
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
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const i = (y * img.width + x) * 4;
      for (let c = 0; c < 3; c++) ch[c].push(img.data[i + c]);
    }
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

/** Patch half sizes from the nub spacing in pixels (nubs are 8 mm wide on an 11 mm pitch). */
export function patchSize(
  first: Pt,
  last: Pt,
  n: number,
): { halfW: number; halfH: number } {
  const spacing = Math.hypot(last.x - first.x, last.y - first.y) / (n - 1 || 1);
  return {
    halfW: Math.max(2, spacing * 0.15),
    halfH: Math.max(2, spacing * 0.1),
  };
}

/** Patch used for the paper reference: a larger box than a nub patch. */
export const paperHalf = (img: ImageLike): number =>
  Math.max(4, Math.round(Math.min(img.width, img.height) * 0.01));

export type NormMode = 'paper' | 'white' | 'kw';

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

const floor = (v: number) => Math.max(1e-5, v);

/** Map a raw linear reading to the model's white-normalised linear scale. */
export function normalizeLin(raw: RGB, mode: NormMode, a: Anchors): RGB {
  const bW = a.whiteBase ?? DEFAULT_WHITE_BASE;
  const bK = a.blackBase ?? DEFAULT_BLACK_BASE;
  const out: RGB = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    let v: number;
    if (mode === 'paper') {
      if (!a.paper) throw new Error('No paper reference');
      v = (raw[c] / (a.paper[c] * PAPER_TO_WHITE)) * bW[c];
    } else if (mode === 'white') {
      if (!a.white) throw new Error('No white reference');
      v = (raw[c] / a.white[c]) * bW[c];
    } else {
      if (!a.white || !a.black) throw new Error('No black/white references');
      const den = a.white[c] - a.black[c];
      if (den <= 0)
        throw new Error('White reference is not brighter than black');
      v = ((raw[c] - a.black[c]) / den) * (bW[c] - bK[c]) + bK[c];
    }
    out[c] = floor(v);
  }
  return out;
}

/** One photographed row: where its nubs are and which plan nub each position is. */
export interface RowShot {
  image: ImageLike;
  /** plan nub indices in left-to-right (first-to-last click) order */
  nubIndices: number[];
  /** nub centers in image px (interpolated, possibly hand-adjusted) */
  centers: Pt[];
  paper?: Pt;
}

export interface MeasuredNub {
  index: number;
  raw: RGB;
  lin: RGB;
}

/**
 * Measure every nub of one shot. `refs` are the plan indices of the K/W reference nubs of this row
 * (used for the 'white' and 'kw' modes).
 */
export function measureShot(
  shot: RowShot,
  mode: NormMode,
  refs: { black: number; white: number },
  bases?: { whiteBase?: RGB; blackBase?: RGB },
): MeasuredNub[] {
  const n = shot.centers.length;
  const { halfW, halfH } = patchSize(shot.centers[0], shot.centers[n - 1], n);
  const raws = shot.centers.map((p) =>
    samplePatch(shot.image, p.x, p.y, halfW, halfH),
  );
  const at = (idx: number) => raws[shot.nubIndices.indexOf(idx)];
  const anchors: Anchors = {
    ...bases,
    white: at(refs.white),
    black: at(refs.black),
  };
  if (shot.paper) {
    const h = paperHalf(shot.image);
    anchors.paper = samplePatch(shot.image, shot.paper.x, shot.paper.y, h);
  }
  return raws.map((raw, i) => ({
    index: shot.nubIndices[i],
    raw,
    lin: normalizeLin(raw, mode, anchors),
  }));
}
