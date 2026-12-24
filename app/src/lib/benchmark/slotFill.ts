// Optimizer-slot fill of the job-1 evaluation card (s9-amend-lmmap-arm-2026-12-17.md, section 5.2).
// Pure and label-invariant: the input is the optimizer's picks (recipe keys) per arm, target and successful
// calibration, plus recipe-key sets and a feasibility predicate. It accepts no prediction error and no measurement.

export type ExclusionReason =
  | 'already taken'
  | 'unseen or repeat recipe of the card'
  | 'not measured on job 1 (Dec 13 card or calibrated sample)'
  | 'not feasible';

export interface ArmPicks {
  /** the arm label; it carries no weight and no order */
  arm: string;
  /** picks[c][t]: recipe key picked for target t by the arm's c-th successful calibration, null if none */
  picks: (string | null)[][];
}

export interface SlotFillInput {
  nTargets: number;
  arms: readonly ArmPicks[];
  /** (b): the 24 unseen and 4 repeat recipes of recipes-v1.json (their error is read from the cell that holds them) */
  alreadyOnCard: ReadonlySet<string>;
  /** (c): the 16 Dec 13 card recipes and the 64 calibrated-sample recipes */
  notMeasured: ReadonlySet<string>;
  /** (d): `recipeFeasible` */
  feasible: (key: string) => boolean;
}

export interface SlotResult {
  target: number;
  /** the filled recipe key, or null: a blank in the base filament, not measured */
  key: string | null;
  /** its pooled score F(t, r) */
  score: number | null;
  skipped: { key: string; score: number; reason: ExclusionReason }[];
}

/** Pick counts of each recipe among an arm's picks for target t. */
function counts(a: ArmPicks, t: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of a.picks) {
    const k = p[t];
    if (k != null) out.set(k, (out.get(k) ?? 0) + 1);
  }
  return out;
}

/**
 * The pooled score F(t, r) = mean over the arms of f(t, a, r), f = count / the arm's successful calibrations; each arm
 * weighs 1 / (number of arms). The sum is exact (integers over the product of the arms' sizes), so ties are real ties
 * and the result does not depend on the order of the arms.
 */
export function pooledScores(
  arms: readonly ArmPicks[],
  t: number,
): Map<string, number> {
  const sizes = arms.map((a) => a.picks.length);
  const common = sizes.reduce((p, n) => p * Math.max(1, n), 1);
  const per = arms.map((a) => counts(a, t));
  const keys = new Set(per.flatMap((m) => [...m.keys()]));
  const out = new Map<string, number>();
  for (const k of keys) {
    let num = 0;
    per.forEach((m, i) => {
      if (sizes[i] > 0) num += (m.get(k) ?? 0) * (common / sizes[i]);
    });
    out.set(k, num / (common * arms.length));
  }
  return out;
}

/** The modal pick M(t, a) of one arm (ties: the smallest key), or null; reported per arm, descriptively. */
export function modalPick(a: ArmPicks, t: number): string | null {
  let best: string | null = null;
  let bv = -1;
  for (const [k, v] of counts(a, t))
    if (v > bv || (v === bv && best !== null && k < best)) {
      best = k;
      bv = v;
    }
  return best;
}

/** Walk each target (index order) by decreasing F, ties by the smallest key; take the first recipe not excluded. */
export function fillOptimizerSlots(input: SlotFillInput): SlotResult[] {
  const taken = new Set<string>();
  const out: SlotResult[] = [];
  for (let t = 0; t < input.nTargets; t++) {
    const F = pooledScores(input.arms, t);
    const order = [...F.entries()].sort(
      (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0),
    );
    const skipped: SlotResult['skipped'] = [];
    let key: string | null = null;
    let score: number | null = null;
    for (const [k, f] of order) {
      const reason: ExclusionReason | null = taken.has(k)
        ? 'already taken'
        : input.alreadyOnCard.has(k)
          ? 'unseen or repeat recipe of the card'
          : input.notMeasured.has(k)
            ? 'not measured on job 1 (Dec 13 card or calibrated sample)'
            : !input.feasible(k)
              ? 'not feasible'
              : null;
      if (reason) {
        skipped.push({ key: k, score: f, reason });
        continue;
      }
      key = k;
      score = f;
      taken.add(k);
      break;
    }
    out.push({ target: t, key, score, skipped });
  }
  return out;
}
