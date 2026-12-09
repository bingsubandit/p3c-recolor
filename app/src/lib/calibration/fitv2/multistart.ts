// Multi-start global search around the fixed LM (amendment of 2026-12-09b of the print V post-V1 fit): pure helpers.
// Latin hypercube starts over the parameter bounds (McKay, Beckman and Conover 1979), ranking of the endpoints and the
// confirmation of the global optimum. No model, no kernel.
import { unconstrained, type Layout, type ParamDef } from './params';

/** mulberry32: a small seeded generator on [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Latin hypercube of n points in [0,1)^dim: every coordinate has exactly one point in each of the n equal strata. */
export function latinHypercube(
  n: number,
  dim: number,
  rand: () => number,
): number[][] {
  const pts: number[][] = Array.from({ length: n }, () => new Array(dim));
  for (let d = 0; d < dim; d++) {
    const perm = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [perm[i], perm[j]] = [perm[j], perm[i]];
    }
    for (let i = 0; i < n; i++) pts[i][d] = (perm[i] + rand()) / n;
  }
  return pts;
}

/** Sampling box of one model parameter: in its natural or its unconstrained coordinate. */
export interface BoxDim {
  index: number;
  key: string;
  space: 'unc' | 'nat';
  lo: number;
  hi: number;
}

/**
 * The parameter bounds the starts are drawn from. A parameter with registered hard bounds is drawn over them
 * (deposit, rLoop, rLayer: the box of the general terms; ri: its natural range), intersected with the registered
 * prior's mean +- 2 sd where the prior is informative (mut and alb on the unconstrained scale, ri on the natural one).
 * Nuisance terms (gain, offset, sheen, paper) are not drawn: they start at the prior centre.
 */
export function startBox(layout: Layout): BoxDim[] {
  const out: BoxDim[] = [];
  layout.defs.forEach((d: ParamDef, index) => {
    if (d.kind === 'mut' || d.kind === 'alb') {
      const lo = Math.max(d.prior.mean - 2 * d.prior.sd, d.ulo),
        hi = Math.min(d.prior.mean + 2 * d.prior.sd, d.uhi);
      out.push({ index, key: d.key, space: 'unc', lo, hi });
    } else if (d.kind === 'ri') {
      const lo = Math.max(d.prior.mean - 2 * d.prior.sd, d.lo),
        hi = Math.min(d.prior.mean + 2 * d.prior.sd, d.hi);
      out.push({ index, key: d.key, space: 'nat', lo, hi });
    } else if (d.kind === 'general')
      out.push({ index, key: d.key, space: 'nat', lo: d.ulo, hi: d.uhi });
  });
  return out;
}

/**
 * n start vectors (unconstrained, like startVector) with the model parameters drawn by Latin hypercube over `startBox`
 * and every other component at `x0`. The seed fixes the design, so every job of a matrix regenerates the same points.
 */
export function lhsStarts(
  layout: Layout,
  x0: Float64Array,
  n: number,
  seed: number,
): Float64Array[] {
  const box = startBox(layout);
  const pts = latinHypercube(n, box.length, mulberry32(seed));
  return pts.map((p) => {
    const x = Float64Array.from(x0);
    box.forEach((b, k) => {
      const v = b.lo + p[k] * (b.hi - b.lo);
      x[b.index] =
        b.space === 'unc' ? v : unconstrained(layout.defs[b.index], v);
    });
    return x;
  });
}

export interface Endpoint {
  tag: string;
  cost: number;
  costSd: number;
  /** Natural value and posterior sd by parameter key. */
  params: Record<string, number>;
  sd: Record<string, number>;
}

/** Endpoints by increasing cost (ties by tag, so every job ranks alike). */
export const rankEndpoints = <T extends { tag: string; cost: number }>(
  eps: T[],
): T[] => [...eps].sort((a, b) => a.cost - b.cost || (a.tag < b.tag ? -1 : 1));

/**
 * The global optimum is the lowest endpoint; it is confirmed when at least `need` independent starts (itself
 * included) reach it: cost within zCost Monte Carlo sd of its cost (the sd of the difference) and every parameter
 * within zPar of its sd (the larger posterior sd of the pair) of its value.
 */
export function confirmOptimum(
  eps: Endpoint[],
  opts: { zCost?: number; zPar?: number; need?: number } = {},
) {
  const { zCost = 2, zPar = 1, need = 2 } = opts;
  const best = rankEndpoints(eps)[0];
  const detail = eps.map((e) => {
    const dc = e.cost - best.cost;
    const tol = zCost * Math.sqrt(e.costSd ** 2 + best.costSd ** 2);
    let worst = 0;
    let worstKey = '';
    for (const k of Object.keys(best.params)) {
      const sd = Math.max(e.sd[k] ?? 0, best.sd[k] ?? 0);
      const z = Math.abs((e.params[k] ?? NaN) - best.params[k]) / sd;
      if (!(z <= worst)) {
        worst = z;
        worstKey = k;
      }
    }
    return {
      tag: e.tag,
      costDiff: dc,
      costTol: tol,
      worstZ: worst,
      worstKey,
      reaches: dc <= tol && worst <= zPar,
    };
  });
  const confirmedBy = detail.filter((d) => d.reaches).map((d) => d.tag);
  return {
    best,
    detail,
    confirmedBy,
    confirmed: confirmedBy.length >= need,
  };
}
