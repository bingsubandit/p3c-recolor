// Which recipes a re-bake can still change the choice among (Dec 21, MC noise on the calibrated route).
//
// The optimizer picks the recipe of lowest cost on the table's 90-degree column, and that column carries Monte Carlo
// noise: the pick among near-equal entries is a winner's curse (the entry whose noise happened to point toward the
// target wins). The cure is to re-bake, at a finer target, every entry that the noise leaves in contention, then to
// choose again.
//
// "In contention" is the standard multiple-comparison question of selecting the best (a subset selection, Gupta 1965):
// for each entry j against the best entry b, test H0 "j is no worse than b" against H1 "j is worse", one-sided. The
// cost difference has the variance of the two entries' Monte Carlo errors, sd_j^2 + sd_b^2 (independent bakes;
// the cost is a 1-Lipschitz function of the entry's Lab shift, so this is an upper bound on the sd of the difference of
// costs). Holm's step-down procedure controls the family-wise error of the K - 1 tests at ALPHA: sorted by z, the most
// distant entries are rejected first, at ALPHA/(K-1), ALPHA/(K-2) and so on, until one is not rejected; that entry and
// all nearer ones are kept (with the best). The z of the cut is therefore a Bonferroni z over the entries that remain
// in contention, not over the whole table.

/** One-sided family-wise error rate: the usual 5 % significance level of a comparison. */
export const NEAR_ALPHA = 0.05;

/** Upper tail P(Z > z) of the standard normal (Abramowitz and Stegun 26.2.17, error < 1e-7). */
export function normalTail(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const p =
    d *
    t *
    (0.31938153 +
      t *
        (-0.356563782 +
          t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? p : 1 - p;
}

export interface Ranked {
  key: string;
  cost: number;
}

/**
 * The keys of the best entry (`ranked[0]`, ranked by cost ascending) and of every entry that the Holm step-down cannot
 * call worse than it, given each entry's Monte Carlo sd in cost units (dE00). `sdOf` is the sd the bake reports, or
 * the sd it was planned to.
 */
export function inContention(
  ranked: readonly Ranked[],
  sdOf: (key: string) => number,
  alpha: number = NEAR_ALPHA,
): string[] {
  if (!ranked.length) return [];
  const best = ranked[0];
  const sb = sdOf(best.key);
  const rest = ranked.slice(1).map((r) => ({
    key: r.key,
    // one-sided p of "no worse than the best"
    p: normalTail(
      (r.cost - best.cost) / Math.max(Math.hypot(sdOf(r.key), sb), 1e-12),
    ),
  }));
  // most distant (smallest p) first; ties keep the ranking order
  const order = rest
    .map((x, i) => ({ ...x, i }))
    .sort((a, b) => a.p - b.p || b.i - a.i);
  const m = order.length;
  let k = 0;
  while (k < m && order[k].p <= alpha / (m - k)) k++;
  const rejected = new Set(order.slice(0, k).map((x) => x.key));
  return [
    best.key,
    ...rest.filter((x) => !rejected.has(x.key)).map((x) => x.key),
  ];
}
