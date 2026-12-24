// Cross-validation by filament of ours_cal_v2, on pre-computed dE00 tables (fitting set only; see benchV2Lib.ts).
//
// Why tables: the optics of every filament come from published data (the v1 prior), so the prediction of a mix
// depends only on the two shared terms theta = (s, d), never on which other filaments are in the training fold. The
// dE00 of every mix at every grid point is computed once (sims/bench_v2_cv.sim.ts, one job per s), and a fold is then a
// selection over rows: fit theta on the training rows, read the test rows. Nothing else is fitted, so this is the
// exact leave-one-filament-out score, not an approximation.
//
// Procedure (registered: v2-takeover-registration.md, "the deposit is chosen inside that CV"):
//   variants   'd0'   theta = (s, 0): s fitted (grid), deposit frozen at 0
//              'dfit' theta = (s, d): both fitted (grid)
//   fit        theta = argmin of the mean dE00 over the training mixes (ties to the smaller s, then d)
//   outer      leave one filament out: test = mixes containing it, train = the others
//   selection  inside every outer fold: the same leave-one-filament-out over the training filaments, scored by the
//              median pooled inner dE00 of each variant; the lower median wins, a tie goes to 'd0'
//   scored     the outer test rows under the selected variant (nested, unbiased), and under each fixed variant
// A mix of two filaments is a test row once per held-out filament; all statistics pool those (row, filament) pairs.
import type { Mix } from './benchV2Lib.ts';

export type Variant = 'd0' | 'dfit';

export interface DeTable {
  /** extinction scale grid and deposit grid (mm per visit); d[0] must be 0 */
  s: number[];
  d: number[];
  /** de[si][di][mixIndex] = dE00 of the prediction against the measured Lab */
  de: number[][][];
}

export interface Pick {
  si: number;
  di: number;
}

const mean = (v: number[]): number => v.reduce((a, b) => a + b, 0) / v.length;
export function percentile(v: number[], p: number): number {
  const a = [...v].sort((x, y) => x - y);
  const k = (a.length - 1) * (p / 100);
  const lo = Math.floor(k);
  const hi = Math.ceil(k);
  return a[lo] + (a[hi] - a[lo]) * (k - lo);
}
export const median = (v: number[]): number => percentile(v, 50);
export const stats = (v: number[]) => ({
  n: v.length,
  median: median(v),
  p90: percentile(v, 90),
  mean: mean(v),
});

/** theta of a variant fitted on `rows` (mix indices): lowest mean dE00, ties to the smaller s then d. */
export function fitTheta(t: DeTable, rows: number[], v: Variant): Pick {
  let best: Pick = { si: 0, di: 0 };
  let bestV = Infinity;
  const nd = v === 'd0' ? 1 : t.d.length;
  for (let si = 0; si < t.s.length; si++)
    for (let di = 0; di < nd; di++) {
      const m = mean(rows.map((i) => t.de[si][di][i]));
      if (m < bestV - 1e-12) {
        bestV = m;
        best = { si, di };
      }
    }
  return best;
}

/** Distinct filaments (hex) appearing in the given mixes. */
export const filamentsOf = (mixes: Mix[], rows: number[]): string[] => [
  ...new Set(rows.flatMap((i) => mixes[i].hex)),
];

/** Leave-one-filament-out over `rows`: pooled held-out dE00 of a fitted variant (one value per (row, filament) pair). */
export function lofo(
  t: DeTable,
  mixes: Mix[],
  rows: number[],
  v: Variant,
): { dE: number[]; picks: Pick[] } {
  const dE: number[] = [];
  const picks: Pick[] = [];
  for (const f of filamentsOf(mixes, rows)) {
    const test = rows.filter((i) => mixes[i].hex.includes(f));
    const train = rows.filter((i) => !mixes[i].hex.includes(f));
    if (!train.length) continue;
    const p = fitTheta(t, train, v);
    picks.push(p);
    for (const i of test) dE.push(t.de[p.si][p.di][i]);
  }
  return { dE, picks };
}

/** The variant chosen on `rows` by inner leave-one-filament-out (lower pooled median; a tie goes to 'd0'). */
export function selectVariant(
  t: DeTable,
  mixes: Mix[],
  rows: number[],
): { variant: Variant; inner: Record<Variant, ReturnType<typeof stats>> } {
  const inner = {
    d0: stats(lofo(t, mixes, rows, 'd0').dE),
    dfit: stats(lofo(t, mixes, rows, 'dfit').dE),
  };
  return {
    variant: inner.dfit.median < inner.d0.median - 1e-9 ? 'dfit' : 'd0',
    inner,
  };
}

export interface CvResult {
  /** held-out dE00 per (row, filament) pair, by scoring rule */
  nested: number[];
  d0: number[];
  dfit: number[];
  /** variant chosen in each outer fold, and its filament */
  chosen: {
    filament: string;
    variant: Variant;
    innerD0: number;
    innerDfit: number;
  }[];
  /** theta of the selected variant in each outer fold (grid values) */
  folds: { filament: string; variant: Variant; s: number; d: number }[];
}

/** Nested leave-one-filament-out cross-validation over all mixes of the fitting set. */
export function crossValidate(t: DeTable, mixes: Mix[]): CvResult {
  const all = mixes.map((_, i) => i);
  const out: CvResult = { nested: [], d0: [], dfit: [], chosen: [], folds: [] };
  for (const f of filamentsOf(mixes, all)) {
    const test = all.filter((i) => mixes[i].hex.includes(f));
    const train = all.filter((i) => !mixes[i].hex.includes(f));
    if (!train.length) continue;
    const sel = selectVariant(t, mixes, train);
    const pick = {
      d0: fitTheta(t, train, 'd0'),
      dfit: fitTheta(t, train, 'dfit'),
    };
    for (const i of test) {
      out.d0.push(t.de[pick.d0.si][pick.d0.di][i]);
      out.dfit.push(t.de[pick.dfit.si][pick.dfit.di][i]);
      const p = pick[sel.variant];
      out.nested.push(t.de[p.si][p.di][i]);
    }
    out.chosen.push({
      filament: f,
      variant: sel.variant,
      innerD0: sel.inner.d0.median,
      innerDfit: sel.inner.dfit.median,
    });
    const p = pick[sel.variant];
    out.folds.push({
      filament: f,
      variant: sel.variant,
      s: t.s[p.si],
      d: t.d[p.di],
    });
  }
  return out;
}

export interface FinalFit {
  variant: Variant;
  s: number;
  d: number;
  /** inner leave-one-filament-out statistics of the two variants on the whole fitting set */
  inner: Record<Variant, ReturnType<typeof stats>>;
  /** in-sample dE00 of the final theta (not a score) */
  inSample: ReturnType<typeof stats>;
}

/** The final fit on the whole fitting set: variant by leave-one-filament-out, then theta on every row. */
export function finalFit(t: DeTable, mixes: Mix[]): FinalFit {
  const all = mixes.map((_, i) => i);
  const sel = selectVariant(t, mixes, all);
  const p = fitTheta(t, all, sel.variant);
  return {
    variant: sel.variant,
    s: t.s[p.si],
    d: t.d[p.di],
    inner: sel.inner,
    inSample: stats(all.map((i) => t.de[p.si][p.di][i])),
  };
}
