// Which mix each sloped band of one colour takes (worker-safe, pure). The five design angles of
// topFaceRule.DESIGN_ANGLES have R (the wall mix) at 90 degrees; the four bands below it are chosen together.
//
// Each prediction is uncertain, and two mixes of the same filaments are uncertain in the same way. Model: the true
// colour of a mix is its prediction times exp(sigma z) per channel, z standard normal; two mixes' z correlate with
// rho = exp(-D / ERROR_LENGTH), D the share of the material that is another filament (half the L1 distance of the
// fractions). sigma is the one that puts the median dE00 between a predicted and a true wall colour of the table's
// mixes at ERROR_DE00. The "error" of a candidate at a design angle is the expected dE00 between its true colour
// there and the true colour of R's wall.
//
// Rule: the flat band takes the mix it is given (the one nearest the wall of R in the prediction: flat tops are the only
// band measured on prints and the most visible faces, so their colour is not traded for a smaller step; lead, Dec 27,
// after seeing development numbers). Of the sequences that take, at every sloped design angle, a mix whose expected
// error is within the engine noise (MC_TARGET_DE00) of the best one there, take the one whose largest predicted colour step at a band edge is smallest
// (then the smallest sum of steps, then the first candidate: R, then table order). A dynamic programme over the
// bands finds it exactly.
import { deltaE00, linToLab, type Lab, type RGB } from './color';
import { MC_TARGET_DE00 } from './lightmodel/photonBudget';
import { mulberry32 } from './rng';

/**
 * Median dE00 between the predicted and the printed colour of one mix, and the moved share over which the errors of
 * two mixes decorrelate. Both from the flat tops print (scored Dec 24; DEVELOPMENT data since, and tiles, not
 * slopes): nine pairs of R and S tiles, error length 0.50 (90 % interval 0.30 to 0.80)
 * (project/research/s3b-bands-2026-12-25.md, Q5).
 */
export const ERROR_DE00 = 5;
export const ERROR_LENGTH = 0.5;

/** Number of fixed draws of the expectation (half of them mirrored: antithetic, so odd terms cancel). */
const DRAWS = 256;
/** A linear channel is kept above this before it takes a log-normal factor or a Lab conversion. */
const FLOOR = 1e-4;

export interface SlopeCandidate {
  /** filament fraction by physical slot (index = slot - 1) */
  fractions: readonly number[];
  /** predicted linear colour (display scale) at an angle from horizontal */
  at: (angleDeg: number) => RGB;
}

const gauss = (rnd: () => number): number =>
  Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());

const floored = (v: RGB): RGB =>
  v.map((x) => Math.max(FLOOR, x)) as unknown as RGB;

const times = (v: RGB, z: ArrayLike<number>, o: number, s: number): RGB => [
  v[0] * Math.exp(s * z[o]),
  v[1] * Math.exp(s * z[o + 1]),
  v[2] * Math.exp(s * z[o + 2]),
];

const median = (v: number[]): number => {
  const s = v.sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** sigma of the log error such that the median dE00 over `walls` (display scale) is ERROR_DE00. */
export function errorSigma(walls: readonly RGB[]): number {
  if (!walls.length) return 0;
  const rnd = mulberry32(3);
  const v = walls.map(floored);
  const z = Float64Array.from({ length: v.length * 3 }, () => gauss(rnd));
  const lab = v.map((x) => linToLab(x));
  let sigma = 0.1;
  for (let k = 0; k < 20; k++)
    sigma *=
      ERROR_DE00 /
      median(
        v.map((x, i) => deltaE00(linToLab(times(x, z, i * 3, sigma)), lab[i])),
      );
  return sigma;
}

/** The draws, 6 per sample: 3 for the shared part (R's wall), 3 for a candidate's own part. */
const draws: Float64Array = (() => {
  const rnd = mulberry32(5);
  const z = new Float64Array(DRAWS * 6);
  for (let i = 0; i < (DRAWS / 2) * 6; i++) z[i] = gauss(rnd);
  for (let i = 0; i < (DRAWS / 2) * 6; i++) z[(DRAWS / 2) * 6 + i] = -z[i];
  return z;
})();

const share = (a: readonly number[], b: readonly number[]): number => {
  let d = 0;
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    d += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  return d / 2;
};

/**
 * Expected dE00 between the true colour of a mix predicted `v` and the true colour of the wall of R predicted
 * `wall`, `moved` the share of material in which the two differ. `truth` is `wallTruth(wall, sigma)`.
 */
function expectedError(
  v: RGB,
  moved: number,
  sigma: number,
  truth: readonly Lab[],
): number {
  const rho = Math.exp(-moved / ERROR_LENGTH);
  const own = Math.sqrt(1 - rho * rho);
  const w = floored(v);
  let sum = 0;
  const z = [0, 0, 0];
  for (let i = 0; i < DRAWS; i++) {
    for (let c = 0; c < 3; c++)
      z[c] = rho * draws[i * 6 + c] + own * draws[i * 6 + 3 + c];
    sum += deltaE00(linToLab(times(w, z, 0, sigma)), truth[i]);
  }
  return sum / DRAWS;
}

const wallTruth = (wall: RGB, sigma: number): Lab[] => {
  const v = floored(wall);
  return Array.from({ length: DRAWS }, (_, i) =>
    linToLab(times(v, draws, i * 6, sigma)),
  );
};

export interface SlopeChoice {
  /** index into the candidates, per band (design angle below 90) */
  pick: number[];
  /** expected error of each pick, and of R (candidate 0) at the same angle */
  error: number[];
  errorR: number[];
}

/**
 * The mixes of the bands below the wall. `candidates[0]` is R, which also closes the sequence at 90 degrees, and
 * `candidates[flat]` is the flat band's. `designs` are the design angles of the bands, `edges[k]` the angle between band k and the next one, the last one
 * the edge to the wall.
 */
export function chooseSlopeMixes(
  candidates: readonly SlopeCandidate[],
  wall: RGB,
  sigma: number,
  designs: readonly number[],
  edges: readonly number[],
  flat: number,
): SlopeChoice {
  const truth = wallTruth(wall, sigma);
  const r = candidates[0];
  const moved = candidates.map((c) => share(c.fractions, r.fractions));
  const errors = designs.map((angle) =>
    candidates.map((c, i) =>
      expectedError(c.at(angle), moved[i], sigma, truth),
    ),
  );
  interface Path {
    max: number;
    sum: number;
    path: number[];
  }
  let best: [number, Path][] = [[0, { max: 0, sum: 0, path: [0] }]];
  for (let k = designs.length - 1; k >= 0; k--) {
    const limit = Math.min(...errors[k]) + MC_TARGET_DE00;
    const lab = candidates.map((c) => linToLab(floored(c.at(edges[k]))));
    const next: [number, Path][] = [];
    for (let i = 0; i < candidates.length; i++) {
      if (k === 0 ? i !== flat : errors[k][i] > limit) continue;
      let at: Path | undefined;
      for (const [j, p] of best) {
        const step = deltaE00(lab[i], lab[j]);
        const max = Math.max(p.max, Math.round(step * 1000) / 1000);
        const sum = p.sum + step;
        if (!at || max < at.max || (max === at.max && sum < at.sum))
          at = { max, sum, path: [i, ...p.path] };
      }
      next.push([i, at!]);
    }
    best = next;
  }
  let top = best[0][1];
  for (const [, p] of best)
    if (p.max < top.max || (p.max === top.max && p.sum < top.sum)) top = p;
  const pick = top.path.slice(0, designs.length);
  return {
    pick,
    error: pick.map((i, k) => errors[k][i]),
    errorR: errors.map((e) => e[0]),
  };
}
