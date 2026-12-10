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
  /** Cost at the common seed and its Monte Carlo sd. */
  cost: number;
  costSd: number;
  converged?: boolean;
}

/** Cost at an interior point of the segment between two endpoints (common random numbers). */
export interface SegmentPoint {
  t: number;
  cost: number;
  costSd: number;
}

/**
 * Barrier (mode-connectivity) test of two endpoints: they lie in the same basin when the cost along the straight
 * segment between them never rises above the higher endpoint's cost by more than z sd of the cost difference
 * (sd of a point's cost and of the endpoint's, added in quadrature).
 */
export function barrierTest(
  a: Endpoint,
  b: Endpoint,
  seg: SegmentPoint[],
  z = 2,
) {
  const hi = a.cost >= b.cost ? a : b;
  let worst = -Infinity;
  let worstT = NaN;
  let ok = seg.length > 0;
  for (const p of seg) {
    const tol = z * Math.sqrt(p.costSd ** 2 + hi.costSd ** 2);
    const excess = p.cost - hi.cost - tol;
    if (excess > worst) {
      worst = excess;
      worstT = p.t;
    }
    if (excess > 0) ok = false;
  }
  return { connected: ok, worstExcess: worst, worstT };
}

/** Endpoints by increasing cost (ties by tag, so every job ranks alike). */
export const rankEndpoints = <T extends { tag: string; cost: number }>(
  eps: T[],
): T[] => [...eps].sort((a, b) => a.cost - b.cost || (a.tag < b.tag ? -1 : 1));

/**
 * The global optimum is the lowest converged endpoint. Endpoints are in the same basin when their costs agree within
 * zCost sd of the difference and the barrier test finds no barrier on the segment between them; basins are the
 * connected components of that relation. The optimum is confirmed when its basin holds at least `need` independent
 * starts. `segments[i + ':' + j]` holds the interior points of the segment between endpoints i and j (indices in
 * `eps`, i < j); a pair without points is not connected.
 */
export function confirmOptimum(
  eps: Endpoint[],
  segments: Record<string, SegmentPoint[]>,
  opts: { zCost?: number; z?: number; need?: number } = {},
) {
  const { zCost = 2, z = 2, need = 2 } = opts;
  const n = eps.length;
  const ok = eps.map((e) => e.converged !== false);
  const parent = eps.map((_, i) => i);
  const find = (i: number): number =>
    parent[i] === i ? i : (parent[i] = find(parent[i]));
  const pairs: {
    a: string;
    b: string;
    costDiff: number;
    costTol: number;
    connected: boolean;
    worstExcess: number;
    worstT: number;
  }[] = [];
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      if (!ok[i] || !ok[j]) continue;
      const diff = Math.abs(eps[i].cost - eps[j].cost);
      const tol = zCost * Math.sqrt(eps[i].costSd ** 2 + eps[j].costSd ** 2);
      const seg = segments[`${i}:${j}`] ?? [];
      const bt = barrierTest(eps[i], eps[j], seg, z);
      const same = diff <= tol && bt.connected;
      pairs.push({
        a: eps[i].tag,
        b: eps[j].tag,
        costDiff: diff,
        costTol: tol,
        connected: same,
        worstExcess: bt.worstExcess,
        worstT: bt.worstT,
      });
      if (same) parent[find(i)] = find(j);
    }
  const cand = eps.map((e, i) => ({ e, i })).filter((x) => ok[x.i]);
  const best = rankEndpoints(
    cand.map((x) => ({ ...x, tag: x.e.tag, cost: x.e.cost })),
  )[0];
  const confirmedBy = cand
    .filter((x) => find(x.i) === find(best.i))
    .map((x) => x.e.tag);
  return {
    best: best.e,
    pairs,
    confirmedBy,
    confirmed: confirmedBy.length >= need,
  };
}
