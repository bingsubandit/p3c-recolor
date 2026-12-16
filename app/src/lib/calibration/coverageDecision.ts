// The decision of the card coverage (coverage criterion step 6, stage 2 plan S5): which (filament, channel) parameters
// of ln mu_t the fit frees. Derivation and pre-declared band: project/research/s5-band-prereg-2026-12-16.md,
// project/research/coverage-criterion-2026-12-15.md section 4.4 and 4.5.
//
// Setting. The information matrix A, the albedo coupling B and the pure readings' covariance S are assembled by
// `coverageOf` (cardCoverage.ts) over all 3 n parameters theta_p = ln mu_t of (channel, filament). A parameter that is
// freed is estimated from the cells; a parameter that is not stays at the estimate, whose error has the prior variance
// sigma_p^2. For a free set F the variance of the fit's estimate of theta_t (t in F) is
//   V_t(F) = [Q + Q A_FX diag(sigma_p^2) A_XF Q + T S T']_tt,   Q = A_FF^-1,  T = Q B_F,
// X the complement of F: the first term is the estimate's own noise with the other free parameters unknown (the
// Schur complement, so collinear parameters are charged for each other), the second the error of the parameters that
// are kept at the estimate, carried into the free ones (omitted-variable bias treated as variance, Lehmann and Casella
// 1998 ch. 4/5; Seber and Wild 1989), the third the pure readings' error through the albedo (delta method).
// Fit t iff the fit's variance is below the estimate's: V_t(F) < sigma_p^2, i.e. D_t = ln(V_t / sigma_p^2) < 0 (the
// squared-error comparison of two estimators; no constant of its own).
//
// Backward elimination (coverage criterion 4.4): start with every candidate free, drop the parameter with the largest
// D > 0, recompute with it fixed, until every free parameter has D < 0. The decisions are then made decisive or
// "borderline" by a band (below). (The free set is not closed under the band by default: see `DecisionInput.closure`.)
//
// The band (coverage criterion 4.5, simplest form of Gandy 2009 with a jackknife over the B independent batches of the
// rows instead of a resampling distribution): D_p carries a Monte Carlo sd s_p (delete-one jackknife over batches,
// Tukey 1958 / Quenouille 1949: s^2 = (B - 1)/B sum_b (D_(b) - mean D)^2) and a systematic part: the shrinkage bias of
// the albedo's follow-up du/dtheta (the rows use the Wiener shrunk, hence biased, estimate), whose effect on D_p is
// Delta_p = D_p(du de-biased) - D_p, so the root mean square error of D_p is sqrt(s_p^2 + Delta_p^2). A parameter is
//   fit         if D_p < -t sqrt(s_p^2 + Delta_p^2) and it is in the free set,
//   keep        if D_p > +t sqrt(s_p^2 + Delta_p^2),
//   borderline  otherwise (also when the Fieller set of its own du is unbounded: the albedo's follow-up is then not
//               determined and neither is the information),
// t the Student quantile with B - 1 degrees of freedom at one-sided level alpha = eps / (2 m): eps the allowed
// probability that a fresh Monte Carlo redraw on the same cells changes any decision (a product requirement, D-d of
// the coverage criterion), m the number of decisions, the factor 2 for the two runs, Bonferroni over the m decisions.
// A borderline parameter keeps the estimate; a borderline whose band is wide because of the Monte Carlo (|D| <= t s)
// asks for more photons (`growth`, cardCoverage.ts `refineCoverage`).
import { studentUpper } from './guards';

export type Mat = number[][];
export const zeros = (n: number, m = n): Mat =>
  Array.from({ length: n }, () => new Array<number>(m).fill(0));

/** Inverse of a small symmetric positive definite matrix (Gauss-Jordan with partial pivoting). */
export function inverse(a: Mat): Mat {
  const n = a.length;
  const m = a.map((r, i) => [
    ...r,
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  ]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++)
      if (Math.abs(m[r][i]) > Math.abs(m[p][i])) p = r;
    [m[i], m[p]] = [m[p], m[i]];
    const d = m[i][i];
    for (let c = i; c < 2 * n; c++) m[i][c] /= d;
    for (let r = 0; r < n; r++)
      if (r !== i) {
        const f = m[r][i];
        if (f !== 0) for (let c = i; c < 2 * n; c++) m[r][c] -= f * m[i][c];
      }
  }
  return m.map((r) => r.slice(n));
}

/**
 * Allowed probability that a recompute with fresh Monte Carlo seeds on the same cells changes a decision. A product
 * requirement (coverage criterion D-d, lead Dec 15), not derived.
 */
export const DECISION_EPS = 0.01;
/**
 * Doublings of the photons of the rows of an undecided filament before the decision is left borderline (the cap of the
 * sequential growth). ASSUMPTION from the cost: measured on the 4-core box, cap 2 took the CMYKW coverage from 18 s to
 * 224 s (12 times: every recipe carries black or white) and the EIGHT one from 16 s to 176 s, cap 1 is at most
 * 1 + 2 = 3 times the rows' cost, the limit of one doubling (the sd of D falls by sqrt 2). Nothing is derived about the
 * value of 1; a larger cap decides more parameters at the price of time.
 */
export const MAX_GROWTH = 1;
/**
 * Numerical ridge, in units of the prior information 1 / sigma_p^2, added to the diagonal of the information of a
 * candidate set before inversion. ASSUMPTION (numerical): a direction with less than one millionth of the prior's own
 * information is unidentified, its variance saturates at 1e6 sigma_p^2 (D about 13.8), far from every band, and the
 * Gauss-Jordan inverse of a collinear set keeps a condition number of about 1e10 instead of 1e16. A legitimate
 * parameter (information of the order of the prior's) is changed by about 1e-6 relative.
 */
export const RIDGE = 1e-6;

/** The assembled information of a card (`coverageOf`): all matrices are 3 n x 3 n over (channel, filament). */
export interface Blocks {
  /** information of the data about ln mu_t (positive semidefinite) */
  A: Mat;
  /** coupling of the pure readings' noise to the score: row (parameter), column (channel, filament of the reading) */
  B: Mat;
  /** covariance of the pure readings in reflectance (block per filament) */
  S: Mat;
}

/**
 * D_p = ln(V_p / sigma_p^2) for every candidate parameter: for p in the free set `free` its variance with that set
 * free; for a parameter outside it, its variance if it joined the set (`free` plus p), the others unchanged. Entries
 * of non-candidates are NaN. `sp2` is the prior variance per parameter.
 */
export function logRatios(
  blocks: Blocks,
  free: readonly boolean[],
  cand: readonly boolean[],
  sp2: readonly number[],
): number[] {
  const { A, B, S } = blocks;
  const dim = A.length;
  const out = new Array<number>(dim).fill(NaN);
  const varianceIn = (set: boolean[], targets: number[]): number[] => {
    const F = set.flatMap((s, i) => (s ? [i] : []));
    const X = set.flatMap((s, i) => (s ? [] : [i]));
    const Q = inverse(
      F.map((i) => F.map((j) => A[i][j] + (i === j ? RIDGE / sp2[i] : 0))),
    );
    return targets.map((t) => {
      const k = F.indexOf(t);
      const q = Q[k];
      // omitted variable: the error of every parameter kept at the estimate, carried by the free ones
      let omitted = 0;
      for (const x of X) {
        let u = 0;
        for (let a = 0; a < F.length; a++) u += q[a] * A[F[a]][x];
        omitted += u * u * sp2[x];
      }
      // albedo: the pure readings' error through B
      const w = new Array<number>(dim).fill(0);
      for (let a = 0; a < F.length; a++)
        for (let j = 0; j < dim; j++) w[j] += q[a] * B[F[a]][j];
      let alb = 0;
      for (let j = 0; j < dim; j++)
        for (let l = 0; l < dim; l++)
          if (S[j][l] !== 0) alb += w[j] * S[j][l] * w[l];
      return q[k] + omitted + alb;
    });
  };
  const inSet = free.map((f, i) => f && cand[i]);
  const members = inSet.flatMap((s, i) => (s ? [i] : []));
  if (members.length)
    varianceIn(inSet, members).forEach((v, a) => {
      out[members[a]] = Math.log(Math.max(v, 1e-300) / sp2[members[a]]);
    });
  for (let p = 0; p < dim; p++) {
    if (!cand[p] || inSet[p]) continue;
    const set = inSet.slice();
    set[p] = true;
    out[p] = Math.log(Math.max(varianceIn(set, [p])[0], 1e-300) / sp2[p]);
  }
  return out;
}

/**
 * Backward elimination: every candidate free, then repeatedly drop the parameter with the largest D > 0 (ties: the
 * lowest index) and recompute with it fixed at the estimate, until every free parameter has D < 0.
 */
export function eliminate(
  blocks: Blocks,
  cand: readonly boolean[],
  sp2: readonly number[],
): boolean[] {
  const free = cand.slice();
  for (let guard = 0; guard <= cand.length; guard++) {
    const D = logRatios(blocks, free, cand, sp2);
    let worst = -1;
    for (let p = 0; p < D.length; p++)
      if (free[p] && D[p] > 0 && (worst < 0 || D[p] > D[worst])) worst = p;
    if (worst < 0) break;
    free[worst] = false;
  }
  return free;
}

/** Delete-one jackknife sd of a statistic from its B leave-one-out values (Quenouille 1949, Tukey 1958). */
export function jackknifeSd(values: readonly number[]): number {
  const B = values.length;
  if (B < 2 || values.some((v) => !Number.isFinite(v))) return 0;
  const mean = values.reduce((s, v) => s + v, 0) / B;
  return Math.sqrt(
    ((B - 1) / B) * values.reduce((s, v) => s + (v - mean) ** 2, 0),
  );
}

/**
 * The band's multiplier t: the one-sided Student quantile at alpha = eps / (2 m) with `df` = B - 1 degrees of freedom
 * (Bonferroni over m decisions, two runs). Without batches (df < 1) there is no Monte Carlo band: 0.
 */
export function bandT(m: number, df: number, eps = DECISION_EPS): number {
  if (df < 1 || m < 1) return 0;
  return studentUpper(df, eps / (2 * m));
}

export type Decision = 'fit' | 'keep' | 'borderline';

export interface DecisionInput {
  blocks: Blocks;
  /** blocks of the B leave-one-batch-out replicates (empty without batch data) */
  replicates: Blocks[];
  /** blocks with the albedo follow-up de-biased (absent: no bias term) */
  debiased?: Blocks;
  cand: readonly boolean[];
  sp2: readonly number[];
  /** per parameter: the Fieller set of its own du is bounded (default true) */
  bounded?: readonly boolean[];
  eps?: number;
  /**
   * Close the free set under the band: a free parameter that is not decisively 'fit' is fixed and the others are
   * recomputed, until stable. Default false (plan 4.4/4.5 literally: the elimination's set, undecided ones are kept at
   * the estimate and labelled). With it, CMYKW collapses at a band of about 0.3 (the 13 free parameters sit within
   * 0.25 to 0.6 of D = 0 and fall together): reported as an open design question, not adopted.
   */
  closure?: boolean;
}

export interface ParamDecision {
  decision: Decision;
  /** candidate (has an accepted pure observation) */
  candidate: boolean;
  /** D = ln(V / sigma_p^2) at the final free set and the sd of the Variance V (sqrt V) */
  D: number;
  V: number;
  /** jackknife sd of D */
  sMc: number;
  /** effect of the shrinkage bias of du on D (absolute) */
  bias: number;
  /** root mean square error of D: sqrt(sMc^2 + bias^2), Infinity for an unbounded du */
  band: number;
  /** the Monte Carlo alone leaves it undecided: more photons can decide it */
  growth: boolean;
}

/**
 * The decision per parameter: elimination, then the band, then the closure of the free set under the band (a free
 * parameter that is not decisively "fit" is removed and the rest recomputed, until stable; the set only shrinks).
 */
export function decideParams(inp: DecisionInput): ParamDecision[] {
  const { blocks, cand, sp2 } = inp;
  const dim = cand.length;
  const m = cand.filter(Boolean).length;
  const B = inp.replicates.length;
  const t = bandT(m, B - 1, inp.eps);
  const bounded = inp.bounded ?? new Array<boolean>(dim).fill(true);
  let free = eliminate(blocks, cand, sp2);
  let result: ParamDecision[] = [];
  for (let guard = 0; guard <= dim + 1; guard++) {
    const D = logRatios(blocks, free, cand, sp2);
    const reps = inp.replicates.map((b) => logRatios(b, free, cand, sp2));
    const deb = inp.debiased
      ? logRatios(inp.debiased, free, cand, sp2)
      : undefined;
    result = [];
    const demote: number[] = [];
    for (let p = 0; p < dim; p++) {
      if (!cand[p]) {
        result.push({
          decision: 'keep',
          candidate: false,
          D: NaN,
          V: NaN,
          sMc: 0,
          bias: 0,
          band: 0,
          growth: false,
        });
        continue;
      }
      const sMc = jackknifeSd(reps.map((r) => r[p]));
      const bias = deb && Number.isFinite(deb[p]) ? Math.abs(deb[p] - D[p]) : 0;
      const band = bounded[p] ? Math.hypot(sMc, bias) : Infinity;
      let decision: Decision = 'borderline';
      if (free[p] && D[p] < -t * band) decision = 'fit';
      else if (D[p] > t * band) decision = 'keep';
      if (free[p] && decision !== 'fit') demote.push(p);
      result.push({
        decision,
        candidate: true,
        D: D[p],
        V: sp2[p] * Math.exp(D[p]),
        sMc,
        bias,
        band,
        growth: Math.abs(D[p]) <= t * sMc && t * sMc > 0,
      });
    }
    if (!demote.length || !inp.closure) break;
    free = free.map((f, p) => f && !demote.includes(p));
  }
  return result;
}
