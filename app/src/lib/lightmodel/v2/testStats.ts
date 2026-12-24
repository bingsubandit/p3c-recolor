// Test-only helpers: Monte Carlo agreement with a Bonferroni z (no fixed tolerances). Not imported by the app.

/** Standard normal CDF (Abramowitz and Stegun 26.2.17 through the complementary error function, error < 1e-7). */
export function normCdf(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989422804014327 * Math.exp((-x * x) / 2);
  const p =
    d *
    t *
    (0.31938153 +
      t *
        (-0.356563782 +
          t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - p : p;
}

/** Quantile of the standard normal (bisection on `normCdf`). */
export function normQuantile(p: number): number {
  let lo = -10;
  let hi = 10;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (normCdf(mid) < p) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Two-sided z for a family of `m` comparisons at the family error rate `alpha` (Bonferroni). */
export function bonferroniZ(m: number, alpha = 0.05): number {
  return normQuantile(1 - alpha / (2 * m));
}

/**
 * A family of comparisons that shares one error budget: `agree` records each comparison and fails it when
 * |a - b| > z sqrt(va + vb) + slack, where z is the Bonferroni z of the declared family size and `slack` is a
 * deterministic error (the adding-doubling discretisation) that the caller estimates from its own convergence.
 */
export class Family {
  readonly z: number;
  readonly size: number;
  count = 0;
  constructor(size: number) {
    this.size = size;
    this.z = bonferroniZ(size);
  }
  /** |a - b| in units of the combined Monte Carlo sd, minus the slack (<= z passes). */
  agree(
    label: string,
    a: number,
    va: number,
    b: number,
    vb = 0,
    slack = 0,
  ): { ok: boolean; msg: string } {
    this.count++;
    const sd = Math.sqrt(va + vb);
    const zz = (Math.abs(a - b) - slack) / (sd > 0 ? sd : 1e-300);
    const ok = Math.abs(a - b) <= this.z * sd + slack;
    return {
      ok,
      msg: `${label}: ${a} vs ${b}, |d|=${Math.abs(a - b)}, sd=${sd}, z=${zz.toFixed(2)} (limit ${this.z.toFixed(2)})`,
    };
  }
}
