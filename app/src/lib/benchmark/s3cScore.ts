// Stage 3C see-through test: the registered noise floor, tolerances and verdicts
// (project/test-prints/s3c-seethrough/REGISTRATION.md). Takes readings and frozen predictions; fits nothing.
import type { RGB } from '../color';
import type { PlateMeasurements } from '../calibration/s3c/s3cPlateReadout';
import { PIECES, type Family } from './s3cPlate';
import { BGS, diff, valueAt, type Bg, type PieceModel } from './s3cModel';
import { quantile } from './score';

/** Pass limits (registration, "Tolerances"): the project's opaque-wall scale, colour differences in dE00. */
export const LIMITS = {
  colourMedian: 5,
  colourP90: 8,
  transmissionMedian: 5,
  contrastMedian: 5,
};
/** Noise floor factor of the project (z0.95 + z0.80, project/decisions.md). */
export const FLOOR = 2.486;

export type Arm = Record<string, PieceModel>;
export type Metric = 'colour' | 'transmission' | 'contrast';

const mean = (v: RGB[]): RGB =>
  [0, 1, 2].map((c) => v.reduce((a, x) => a + x[c], 0) / v.length) as RGB;

/** s from the replaced pieces (squared differences pooled, s^2 = sum d^2 / 2N) and f = 2.486 s, per metric. */
export function noiseFloor(m: PlateMeasurements): Record<Metric, number> {
  const d: Record<Metric, number[]> = {
    colour: [],
    transmission: [],
    contrast: [],
  };
  for (const p of Object.values(m.pieces)) {
    for (const bg of ['W', 'K'] as const)
      if (p[bg].length === 2) d.colour.push(diff(p[bg][0], p[bg][1]));
    if (p.T.length === 2) d.transmission.push(diff(p.T[0], p.T[1]));
    if (p.W.length === 2 && p.K.length === 2)
      d.contrast.push(diff(p.W[0], p.K[0]) - diff(p.W[1], p.K[1]));
  }
  const f = (v: number[]) =>
    v.length
      ? FLOOR * Math.sqrt(v.reduce((a, x) => a + x * x, 0) / (2 * v.length))
      : NaN;
  return {
    colour: f(d.colour),
    transmission: f(d.transmission),
    contrast: f(d.contrast),
  };
}

export interface Errors {
  piece: string;
  bg: Bg | 'contrast';
  error: number;
}
/** Errors of one arm on the pieces that have readings, predicted minus measured. */
export function errors(
  m: PlateMeasurements,
  arm: Arm,
  ids: string[],
): Errors[] {
  const rd = m.rd!;
  return ids.flatMap((id) => {
    const p = m.pieces[id];
    const pred = arm[id];
    if (!p || !pred) return [];
    const out: Errors[] = BGS.filter((bg) => p[bg].length > 0).map((bg) => ({
      piece: id,
      bg,
      error: diff(valueAt(pred, bg, rd), mean(p[bg])),
    }));
    if (p.W.length && p.K.length)
      out.push({
        piece: id,
        bg: 'contrast',
        error: Math.abs(diff(pred.W, pred.K) - diff(mean(p.W), mean(p.K))),
      });
    return out;
  });
}

export interface Stat {
  n: number;
  median: number;
  p90: number;
}
const stat = (v: number[]): Stat => ({
  n: v.length,
  median: v.length ? quantile(v, 0.5) : NaN,
  p90: v.length ? quantile(v, 0.9) : NaN,
});
export interface Summary {
  colour: Stat;
  transmission: Stat;
  contrast: Stat;
}
export const summarise = (e: Errors[]): Summary => ({
  colour: stat(
    e.filter((x) => x.bg === 'W' || x.bg === 'K').map((x) => x.error),
  ),
  transmission: stat(e.filter((x) => x.bg === 'T').map((x) => x.error)),
  contrast: stat(e.filter((x) => x.bg === 'contrast').map((x) => x.error)),
});

export type Verdict = 'pass' | 'fail' | 'cannot be verified' | 'incomplete';

/** Held-out pieces of a family that were not dropped. */
export const heldOut = (family: Family, m: PlateMeasurements) =>
  PIECES.filter(
    (p) =>
      p.family === family &&
      p.role === 'held-out' &&
      !m.dropped.some((d) => d.piece === p.n),
  ).map((p) => p.id);

/**
 * One family against the limits. 'cannot be verified' when a floor exceeds its median limit; 'incomplete' when a
 * reading is missing or its remaining light error exceeds the transmission limit minus the floor (retake, never skip).
 */
export function judge(
  m: PlateMeasurements,
  arm: Arm,
  family: Family,
): {
  verdict: Verdict;
  summary: Summary;
  errors: Errors[];
  retake: string[];
} {
  const ids = heldOut(family, m);
  const e = errors(m, arm, ids);
  const summary = summarise(e);
  const f = noiseFloor(m);
  const retake: string[] = [];
  for (const id of ids) {
    const p = m.pieces[id];
    if (!p || p.W.length < 2 || p.K.length < 2 || p.T.length < 2) {
      retake.push(`${id}: reading missing`);
      continue;
    }
    p.lightError.forEach((l, i) => {
      if (!(l <= LIMITS.transmissionMedian - f.transmission))
        retake.push(
          `${id}: light error ${l.toFixed(1)} in mask photo ${i + 1} above the limit`,
        );
    });
  }
  let verdict: Verdict;
  if (
    f.colour > LIMITS.colourMedian ||
    f.transmission > LIMITS.transmissionMedian ||
    f.contrast > LIMITS.contrastMedian
  )
    verdict = 'cannot be verified';
  else if (retake.length || !m.rd || ids.length === 0) verdict = 'incomplete';
  else
    verdict =
      summary.colour.median <= LIMITS.colourMedian &&
      summary.colour.p90 <= LIMITS.colourP90 &&
      summary.transmission.median <= LIMITS.transmissionMedian &&
      summary.contrast.median <= LIMITS.contrastMedian
        ? 'pass'
        : 'fail';
  return { verdict, summary, errors: e, retake };
}

/**
 * Standard uncertainty of the white board from the grey card (Type B), per channel: the difference from the level used
 * (rectangular) and the card's unknown surface gloss, in quadrature. Gloss: +-0.04 on patch 1E (all surface reflection
 * at index 1.5, assumed), rectangular, scaled from 1E to 0.85: 0.85 * 0.04 / 0.832 / sqrt 3 = 0.024.
 */
export function whiteUncertainty(
  m: PlateMeasurements,
  rW: number,
): RGB | undefined {
  if (!m.greyWhite.length) return undefined;
  return mean(m.greyWhite).map((v) =>
    Math.sqrt((v - rW) ** 2 / 3 + 0.024 ** 2),
  ) as RGB;
}
