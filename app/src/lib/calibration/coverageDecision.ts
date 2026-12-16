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
// Action (v2, review of Dec 16): the squared-error Bayes action. The fit is chosen iff its expected squared error is
// below the estimate's, E[V_t] < sigma_p^2. V_t is estimated through D_t = ln(V_t / sigma_p^2); with B independent
// batches the jackknife gives a bias-corrected D_J = B D - (B - 1) mean_b D_(b) (Quenouille 1949) and its sd s (Tukey
// 1958), and the mean of the log-normal V = sigma_p^2 exp(D) is exp(D_J + s^2 / 2) sigma_p^2: fit iff
// g_t := D_J + s^2 / 2 < 0. No threshold and no constant of its own; a pre-test (fit only when D is decisively below 0)
// is inadmissible next to this action under the same loss.
//
// Backward elimination (coverage criterion 4.4), on g: start with every candidate free, drop the parameter with the
// largest g > 0, recompute with it fixed, until every free parameter has g < 0. The free set is the action: a pair is
// fitted iff it is in it.
//
// The label. "borderline" is a label only, it changes no action: |g_t| < t s_t, or the Fieller set of the filament's own
// du is unbounded (its follow-up is then undetermined). t is derived (`bandT`): the smallest multiplier for which two
// independent runs on the same cells put one parameter on opposite sides of the band (one run "fit", the other "keep")
// with probability at most eps = 0.01 per decision (coverage criterion D-d). With z = (g_hat - g) / s Student with
// B - 1 degrees of freedom and the true distance d = g / s, a flip needs one run below -t s and the other above +t s,
//   P(flip) <= max_d 2 F(-t - d) F(-t + d),     F the Student cdf, d >= 0,
// the factor 2 for which run lies on which side. (The two-state bound 2 alpha does not apply: with three states two
// runs flip only by landing on opposite sides of the whole band.) The maximum is at d = 0, 2 alpha^2, so t solves
// 2 F(-t)^2 = eps. Not Bonferroni over decisions: eps is per decision. The shrinkage bias of du is not in the band: a
// bias shared by two runs cannot flip them, a known bias is corrected, not widened, and it is small. A borderline whose
// Monte Carlo alone leaves it undecided (|g| <= t s) asks for more photons (`growth`, cardCoverage.ts `refineCoverage`).
import { studentTail } from './guards';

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

/** Student cdf F(x) with `df` degrees of freedom. */
export function studentCdf(df: number, x: number): number {
  return x >= 0 ? 1 - studentTail(df, x) : studentTail(df, -x);
}

/**
 * Bound of the probability that two independent runs put a parameter on opposite sides of the band +-t s (one "fit",
 * one "keep"), at the true distance d (in units of s) from 0: 2 F(-t - d) F(-t + d), F the Student cdf with `df`
 * degrees of freedom. The maximum over d >= 0 is this function's value: a grid over d with a golden-section refinement.
 */
export function flipBound(t: number, df: number): number {
  const f = (d: number) => 2 * studentCdf(df, -t - d) * studentCdf(df, -t + d);
  let best = 0;
  let at = 0;
  for (let d = 0; d <= 40; d += 0.05) {
    const v = f(d);
    if (v > best) {
      best = v;
      at = d;
    }
  }
  let lo = Math.max(0, at - 0.05);
  let hi = at + 0.05;
  const phi = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < 60; i++) {
    const m1 = hi - phi * (hi - lo);
    const m2 = lo + phi * (hi - lo);
    if (f(m1) < f(m2)) lo = m1;
    else hi = m2;
  }
  return Math.max(best, f((lo + hi) / 2));
}

/**
 * The band's multiplier t: the smallest t with `flipBound(t, df) <= eps` (bisection; the bound falls with t). Per
 * decision (eps is the requirement per decision, D-d), not Bonferroni over decisions. With df = 7 and eps = 0.01,
 * t = 1.657. Without batches (df < 1) there is no Monte Carlo band: 0.
 */
export function bandT(df: number, eps = DECISION_EPS): number {
  if (df < 1) return 0;
  let lo = 0;
  let hi = 20;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (flipBound(mid, df) > eps) lo = mid;
    else hi = mid;
  }
  return hi;
}

/** The jackknife bias-corrected statistic B D - (B - 1) mean_b D_(b) (Quenouille 1949); D itself without batches. */
export function jackknifeBiasCorrected(
  D: number,
  loo: readonly number[],
): number {
  const B = loo.length;
  if (B < 2 || loo.some((v) => !Number.isFinite(v))) return D;
  return B * D - (B - 1) * (loo.reduce((s, v) => s + v, 0) / B);
}

/** The label of a parameter: its action ('fit' or 'keep') or 'borderline' (the label changes no action). */
export type Decision = 'fit' | 'keep' | 'borderline';
export type Action = 'fit' | 'keep';

export interface DecisionInput {
  blocks: Blocks;
  /** blocks of the B leave-one-batch-out replicates (empty without batch data) */
  replicates: Blocks[];
  cand: readonly boolean[];
  sp2: readonly number[];
  /** per parameter: the Fieller set of its own du is bounded (default true) */
  bounded?: readonly boolean[];
  eps?: number;
}

export interface ParamDecision {
  /** the label: 'fit' or 'keep' (the action) when decisive, 'borderline' when |g| < t s or du is unbounded */
  decision: Decision;
  /** the action: the pair is fitted iff 'fit' (Bayes action g < 0, at the elimination's free set) */
  action: Action;
  /** candidate (has an accepted pure observation) */
  candidate: boolean;
  /** D = ln(V / sigma_p^2) of the full rows at the final free set */
  D: number;
  /** jackknife bias-corrected D_J */
  Dj: number;
  /** g = D_J + s^2 / 2, the log of E[V] / sigma_p^2: the action is fit iff g < 0 */
  g: number;
  /** the predicted variance E[V] = sigma_p^2 exp(g) */
  V: number;
  /** jackknife sd s of D */
  sMc: number;
  /** the sd of the label's band: s, Infinity for an unbounded du (the band is t band) */
  band: number;
  /** the Monte Carlo alone leaves it undecided: more photons can decide it */
  growth: boolean;
}

/** Per candidate: g = D_J + s^2 / 2 at the free set (D_J = D without batches), with D and s. */
function actionStats(
  inp: DecisionInput,
  free: readonly boolean[],
): { D: number[]; Dj: number[]; s: number[]; g: number[] } {
  const { blocks, cand, sp2 } = inp;
  const D = logRatios(blocks, free, cand, sp2);
  const reps = inp.replicates.map((b) => logRatios(b, free, cand, sp2));
  const Dj = D.map((d, p) =>
    cand[p]
      ? jackknifeBiasCorrected(
          d,
          reps.map((r) => r[p]),
        )
      : NaN,
  );
  const s = D.map((_, p) => (cand[p] ? jackknifeSd(reps.map((r) => r[p])) : 0));
  const g = Dj.map((d, p) => d + (s[p] * s[p]) / 2);
  return { D, Dj, s, g };
}

/**
 * The decision per parameter: backward elimination on g (the Bayes action), then the labels. A free parameter in the
 * final set is fitted, whatever its label.
 */
export function decideParams(inp: DecisionInput): ParamDecision[] {
  const { cand, sp2 } = inp;
  const dim = cand.length;
  const B = inp.replicates.length;
  const t = bandT(B - 1, inp.eps);
  const bounded = inp.bounded ?? new Array<boolean>(dim).fill(true);
  const free = cand.slice();
  let st = actionStats(inp, free);
  for (let guard = 0; guard <= dim; guard++) {
    let worst = -1;
    for (let p = 0; p < dim; p++)
      if (free[p] && st.g[p] > 0 && (worst < 0 || st.g[p] > st.g[worst]))
        worst = p;
    if (worst < 0) break;
    free[worst] = false;
    st = actionStats(inp, free);
  }
  return Array.from({ length: dim }, (_, p): ParamDecision => {
    if (!cand[p])
      return {
        decision: 'keep',
        action: 'keep',
        candidate: false,
        D: NaN,
        Dj: NaN,
        g: NaN,
        V: NaN,
        sMc: 0,
        band: 0,
        growth: false,
      };
    const action: Action = free[p] ? 'fit' : 'keep';
    const band = bounded[p] ? st.s[p] : Infinity;
    const undecided = !bounded[p] || Math.abs(st.g[p]) < t * band;
    return {
      decision: undecided ? 'borderline' : action,
      action,
      candidate: true,
      D: st.D[p],
      Dj: st.Dj[p],
      g: st.g[p],
      V: sp2[p] * Math.exp(st.g[p]),
      sMc: st.s[p],
      band,
      growth: Math.abs(st.g[p]) <= t * st.s[p] && t * st.s[p] > 0,
    };
  });
}
