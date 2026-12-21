// Stage 3C job 1, the pre-print cancel check (design `project/research/s3c-transparency-design-2026-12-17.md`, section 5,
// stop rule "Cancel if, with the owner's real inputs, all hypotheses coincide within the MDE for every coupon"). Pure
// arithmetic on predictions already computed by `sims/s3c_hypotheses.sim.ts`; it holds no colour value in its output, only
// differences (dE00 of the reflected colour, T of the backlit part).
//
// Hypotheses: the four cells of the 2 x 2 (prereg draft section 1): B0, BF, A0, AF (init A or B, each without and with the
// refracting surface at the index n). Nuisances that only Job 1 measures are the index n (F cells) and the diffuser
// reflectance r_d (backlit T): the rule is evaluated at every point of their grids, so a verdict that holds at all points
// does not depend on them.
//
// For one coupon and one nuisance point nu, the divergence of an observable is the largest pairwise difference over the
// four cells. A coupon SEPARATES at nu when any observable's divergence exceeds that observable's MDE. The job is cancelled
// when no coupon separates. Over the grid of nu: `unconditional` is true when a coupon separates at EVERY nu (so the
// verdict "do not cancel" needs neither n nor r_d); otherwise the verdict is conditional on the nu where nothing
// separates, which are listed. The threshold at which each observable kind would cancel is, at the least favourable nu
// for separation, the largest divergence over coupons: the job would cancel at nu only when that kind's MDE is at least
// that value (and the other kind's too).
import { deltaE00, type Lab } from '../color';

export type CellId = 'B0' | 'BF' | 'A0' | 'AF';
export const CELLS: CellId[] = ['B0', 'BF', 'A0', 'AF'];
export const CELL_PAIRS: [CellId, CellId][] = CELLS.flatMap((a, i) =>
  CELLS.slice(i + 1).map((b) => [a, b] as [CellId, CellId]),
);

/** Design prior MDE (design section 5): T about 0.025 (sigma_T 0.01); reflected dE00 2.5 to 7.5 (sigma 1 to 3). */
export const PRIOR_MDE = { T: 0.025, dE: { low: 2.5, high: 7.5 } } as const;
/** MDE = z(0.95) + z(0.80) times sqrt(sigma_rep^2 + sigma_pred^2) (S9 factor, project/decisions.md). */
export const MDE_FACTOR = 2.486;
export const mde = (sigmaRep: number, sigmaPred = 0): number =>
  MDE_FACTOR * Math.hypot(sigmaRep, sigmaPred);

/** Cell values of one observation at one nuisance point: Lab of the reflected colour, or luminance T of the backlit part. */
export type CellValues =
  | { kind: 'reflected'; bg: string; lab: Record<CellId, Lab> }
  | { kind: 'backlit'; T: Record<CellId, number> };

/** One observation reduced to differences only (no colour value survives): the six pairwise divergences, dE00 or |dT|. */
export interface Obs {
  kind: 'reflected' | 'backlit';
  bg?: string;
  /** in the order of CELL_PAIRS */
  pairs: number[];
}

export function reduce(v: CellValues): Obs {
  const pairs = CELL_PAIRS.map(([a, b]) =>
    v.kind === 'reflected'
      ? deltaE00(v.lab[a], v.lab[b])
      : Math.abs(v.T[a] - v.T[b]),
  );
  return v.kind === 'reflected'
    ? { kind: 'reflected', bg: v.bg, pairs }
    : { kind: 'backlit', pairs };
}

export interface NuisancePoint {
  /** index of the F cells; the non-F cells ignore it */
  n: number;
  /** diffuser reflectance of the backlit observation (a reflected observation does not depend on it) */
  rd: number;
}

export interface CouponAtNu {
  /** e.g. 'clear PETG 4 mm' */
  coupon: string;
  nu: NuisancePoint;
  obs: Obs[];
}

/** Largest pairwise divergence of one observation: dE00 for reflected, absolute T difference for backlit. */
export const divergence = (o: Obs): number => Math.max(0, ...o.pairs);

export interface Mdes {
  T: number;
  dE: number;
}

export interface NuVerdict {
  nu: NuisancePoint;
  /** largest divergence over the coupons, per observable kind */
  maxT: number;
  maxDE: number;
  separatingCoupons: string[];
}

export interface CancelVerdict {
  mde: Mdes;
  perNu: NuVerdict[];
  /** a coupon separates at every nu: "do not cancel" holds whatever n and r_d turn out to be */
  unconditional: boolean;
  cancel: boolean;
  /** nu at which no coupon separates (empty when unconditional) */
  nonSeparating: NuisancePoint[];
  /**
   * The MDEs at which the job would cancel at the least favourable nu for separation: the smallest, over nu, of the largest
   * divergence over coupons, per kind. The job cancels at a nu only if BOTH the T MDE and the dE MDE reach these.
   */
  cancelThreshold: { T: number; dE: number };
}

export function cancelCheck(rows: CouponAtNu[], m: Mdes): CancelVerdict {
  if (rows.length === 0) throw new Error('cancelCheck: no rows');
  const key = (nu: NuisancePoint) => `${nu.n}|${nu.rd}`;
  const groups = new Map<string, { nu: NuisancePoint; rows: CouponAtNu[] }>();
  for (const r of rows) {
    const g = groups.get(key(r.nu)) ?? { nu: r.nu, rows: [] };
    g.rows.push(r);
    groups.set(key(r.nu), g);
  }
  const perNu: NuVerdict[] = [...groups.values()].map(({ nu, rows: rs }) => {
    let maxT = 0,
      maxDE = 0;
    const sep = new Set<string>();
    for (const r of rs)
      for (const o of r.obs) {
        const d = divergence(o);
        if (o.kind === 'backlit') {
          maxT = Math.max(maxT, d);
          if (d > m.T) sep.add(r.coupon);
        } else {
          maxDE = Math.max(maxDE, d);
          if (d > m.dE) sep.add(r.coupon);
        }
      }
    return { nu, maxT, maxDE, separatingCoupons: [...sep].sort() };
  });
  const nonSeparating = perNu
    .filter((v) => v.separatingCoupons.length === 0)
    .map((v) => v.nu);
  // the least favourable nu for separation, per kind; kinds absent at a nu (reflected has no r_d) are skipped per kind
  const minOf = (f: (v: NuVerdict) => number) =>
    Math.min(...perNu.map(f));
  return {
    mde: m,
    perNu,
    unconditional: nonSeparating.length === 0,
    cancel: nonSeparating.length === perNu.length,
    nonSeparating,
    cancelThreshold: { T: minOf((v) => v.maxT), dE: minOf((v) => v.maxDE) },
  };
}
