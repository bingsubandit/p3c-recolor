// Which face of the card is in the photo. The card's two faces carry the same recipes, so a photo of the back reads
// every cell at its mirrored position while the black and white strips look the same: the fit would silently take each
// reading for the wrong recipe. The readings are compared with what the set's estimate predicts, as laid out and as
// mirrored. Own module (not cardMeasure.ts): the frozen intake of the evaluation must import no predictor code.
//
// Model. The cells form pairs that change places on the back (the mirrored columns; with an odd number of columns the
// strips are not symmetric, so a back photo is read upside down and the rows change places). For a pair, d is the
// difference of the two readings and e of the two predictions, in CIELAB. Front: d = e + error. Back: d = -e + error.
// Differences cancel what is common to all cells (exposure, a lightness bias of the estimate). The error is Gaussian,
// per channel, with variance n + 2 tau^2: n from the reading itself (the patch's standard error and the photo-to-photo
// scatter PHOTO_SD_DE00), tau the estimate's own error per cell, which is not known for a set (published colours or a
// calibration) and is therefore fitted by maximum likelihood under each hypothesis.
//
// Verdict. A side is named only when both hold, both at the guards' error rate alpha = GUARD_ALPHA:
//   1. the log likelihood ratio of that side is at least ln((1 - alpha) / alpha) (posterior odds with equal priors);
//   2. the pairs agree: an exact sign-flip test of sum <d, e> / variance (exchanging the two cells of a pair flips the
//      sign of its term; under "the estimate says nothing about the side" all 2^K sign patterns are equally likely).
//      It keeps one badly estimated pair from deciding, which the Gaussian likelihood alone would allow.
// Otherwise the answer is 'unknown' (similar colours, few pairs, a poor estimate, a noisy photo).
import { linToLab, type RGB } from '../color';
import { PHOTO_SD_DE00 } from './cardCoverage';
import { GUARD_ALPHA } from './guards';
import type { MeasuredNub } from './measure';
import type { CardPlan } from './card';

export type CardSide = 'front' | 'back' | 'unknown';

export interface CardSideResult {
  side: CardSide;
  /** log likelihood of "back" minus that of "front" */
  llr: number;
  /** pairs of cells both read */
  pairs: number;
}

type V3 = [number, number, number];

const lab = (lin: RGB): V3 => {
  const l = linToLab(lin);
  return [l[0], l[1], l[2]];
};
const sq = (v: V3) => v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** Variance per Lab channel of one reading: its patch's standard error and the scatter between photos. */
function readingVar(m: MeasuredNub): number {
  const patch = m.se
    ? sq(sub(lab(m.lin.map((v, c) => v + m.se![c]) as RGB), lab(m.lin)))
    : 0;
  return (patch + PHOTO_SD_DE00 ** 2) / 3;
}

interface Pair {
  d: V3;
  e: V3;
  n: number;
}

/** Log likelihood (up to a constant) of the pairs with d = sign * e, at the maximum likelihood tau^2 >= 0. */
function logLik(pairs: Pair[], sign: 1 | -1): number {
  const r = pairs.map((p) =>
    sq([
      p.d[0] - sign * p.e[0],
      p.d[1] - sign * p.e[1],
      p.d[2] - sign * p.e[2],
    ]),
  );
  const at = (t: number) =>
    pairs.reduce((s, p, i) => {
      const v = p.n + 2 * t;
      return s - 0.5 * (3 * Math.log(v) + r[i] / v);
    }, 0);
  // the score in tau^2 is negative beyond the largest r / 3, so the maximum lies in [0, that]; bisection on its sign
  const score = (t: number) =>
    pairs.reduce((s, p, i) => {
      const v = p.n + 2 * t;
      return s + r[i] / (v * v) - 3 / v;
    }, 0);
  let lo = 0,
    hi = Math.max(0, ...r) / 6;
  if (score(0) <= 0) return at(0);
  for (let k = 0; k < 50; k++) {
    const mid = (lo + hi) / 2;
    if (score(mid) > 0) lo = mid;
    else hi = mid;
  }
  return at((lo + hi) / 2);
}

/** Exact share of the sign patterns of `terms` whose sum reaches `dir` times the observed one. */
function signFlipP(terms: number[], dir: 1 | -1): number {
  let sums = [0];
  for (const t of terms) sums = sums.flatMap((s) => [s + t, s - t]);
  const obs = dir * terms.reduce((a, t) => a + t, 0);
  // a tolerance for the rounding of the sums, so the observed pattern counts itself
  const tol = 1e-9 * terms.reduce((a, t) => a + Math.abs(t), 0);
  return sums.filter((s) => s >= obs - tol).length / sums.length;
}

/** The plan cell that prints where cell `i` is seen when the back of the card is photographed. */
function mirrored(plan: CardPlan, i: number) {
  const n = plan.nubs[i];
  const upright = plan.cols % 2 === 0;
  const row = upright ? n.row : plan.rows - 1 - n.row;
  const col = upright ? plan.cols - 1 - n.col : n.col;
  return plan.nubs
    .slice(0, plan.cells)
    .find((m) => m.row === row && m.col === col);
}

/** Which face the readings of one photo show, judged against the plan's predicted colours. */
export function cardSide(
  nubs: readonly MeasuredNub[],
  plan: CardPlan,
): CardSideResult {
  const read = new Map(
    nubs.filter((m) => m.index < plan.cells).map((m) => [m.index, m]),
  );
  const pairs: Pair[] = [];
  for (const [i, a] of read) {
    const other = mirrored(plan, i);
    const b = other && other.index > i ? read.get(other.index) : undefined;
    if (!other || !b) continue;
    pairs.push({
      d: sub(lab(a.lin), lab(b.lin)),
      e: sub(plan.nubs[i].lab as V3, other.lab as V3),
      n: readingVar(a) + readingVar(b),
    });
  }
  if (!pairs.length) return { side: 'unknown', llr: 0, pairs: 0 };
  const llr = logLik(pairs, -1) - logLik(pairs, 1);
  // weights that do not change when a pair is flipped, so the sign-flip test stays exact
  const tau2 =
    pairs.reduce((s, p) => s + sq(p.d) + sq(p.e), 0) / (6 * pairs.length);
  const terms = pairs.map(
    (p) =>
      (p.d[0] * p.e[0] + p.d[1] * p.e[1] + p.d[2] * p.e[2]) /
      (p.n + 2 * tau2),
  );
  const need = Math.log((1 - GUARD_ALPHA) / GUARD_ALPHA);
  const side: CardSide =
    llr >= need && signFlipP(terms, -1) <= GUARD_ALPHA
      ? 'back'
      : -llr >= need && signFlipP(terms, 1) <= GUARD_ALPHA
        ? 'front'
        : 'unknown';
  return { side, llr, pairs: pairs.length };
}
