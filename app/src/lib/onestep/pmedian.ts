// p-median solver of the one-step palette (project/research/onestep-palette-2026-12.md, "Formulation").
//
// Clients i (weights w_i) and facilities j; d[j * n + i] is the distance of client i to facility j
// (facility-major, so a facility's column is contiguous). Choose at most p free facilities, in addition to the
// `open` ones (pins, pure filaments: always open, never removed, not counted in p), to minimise
//
//   cost(S) = sum_i w_i min_{j in open + S} d_ij + sum_{j in S} c_j.
//
// With the baseline D0_i (the nearest open facility, or the farthest facility when none is open),
// F(S) = sum_i w_i (D0_i - min_j d_ij) is monotone submodular, so
//   - lazy greedy (Minoux 1978, "Accelerated greedy algorithms for maximizing submodular set functions")
//     has the (1 - 1/e) guarantee on F (Nemhauser, Wolsey and Fisher 1978, Math. Programming 14, 265) and its
//     solutions are nested in p;
//   - with opening costs c_j = lambda * components, g - c is maximised by distorted greedy (Harshaw, Feldman,
//     Ward and Karbasi 2019, "Submodular maximization beyond non-negativity: guarantees, fast algorithms and
//     applications", ICML), which guarantees g(S) - c(S) >= (1 - 1/e) g(OPT) - c(OPT);
//   - swaps follow FasterPAM (Schubert and Rousseeuw 2021, "Fast and eager k-medoids clustering: O(k) runtime
//     improvement of the PAM, CLARA and CLARANS algorithms", Information Systems 101): for each non-member
//     the best member to remove is found in one pass over the clients with nearest and second-nearest
//     distances, and an improving swap is applied at once (eager).
// The online bound of the greedy set (Leskovec et al. 2007, CELF) gives a lower bound on the optimum.

export type Dist = Float32Array | Float64Array;

export interface PMedianInput {
  n: number;
  m: number;
  /** facility-major distances, d[j * n + i] */
  d: Dist;
  w: ArrayLike<number>;
  /** facilities that are always open (pins, pure filaments): never removed, not counted in p */
  open?: readonly number[];
  /** opening cost of each facility (default 0); only the free facilities pay it */
  cost?: ArrayLike<number>;
}

/** Relative tolerance of an improving swap: the average distance must fall by more than this (float noise). */
const SWAP_TOL = 1e-6;

const totalWeight = (inp: PMedianInput): number => {
  let t = 0;
  for (let i = 0; i < inp.n; i++) t += inp.w[i];
  return t;
};

/** Per-client current best distance of the open facilities, or the baseline (farthest facility) when none. */
function baseline(inp: PMedianInput): Float64Array {
  const { n, m, d } = inp;
  const cur = new Float64Array(n);
  const open = inp.open ?? [];
  if (open.length) {
    cur.fill(Infinity);
    for (const j of open)
      for (let i = 0; i < n; i++) cur[i] = Math.min(cur[i], d[j * n + i]);
  } else {
    cur.fill(-Infinity);
    for (let j = 0; j < m; j++)
      for (let i = 0; i < n; i++) cur[i] = Math.max(cur[i], d[j * n + i]);
  }
  return cur;
}

/** Weighted gain of adding facility j to a state with per-client best distances cur. */
function gainOf(inp: PMedianInput, j: number, cur: Float64Array): number {
  const { n, d, w } = inp;
  let g = 0;
  const o = j * n;
  for (let i = 0; i < n; i++) {
    const x = cur[i] - d[o + i];
    if (x > 0) g += w[i] * x;
  }
  return g;
}

function addTo(inp: PMedianInput, j: number, cur: Float64Array): void {
  const { n, d } = inp;
  const o = j * n;
  for (let i = 0; i < n; i++) if (d[o + i] < cur[i]) cur[i] = d[o + i];
}

/** Total cost sum_i w_i min_j d_ij (+ opening costs of the free facilities) of an open set. */
export function objective(inp: PMedianInput, free: readonly number[]): number {
  const { n, d, w } = inp;
  const all = [...(inp.open ?? []), ...free];
  let s = 0;
  for (let i = 0; i < n; i++) {
    let b = Infinity;
    for (const j of all) b = Math.min(b, d[j * n + i]);
    s += w[i] * b;
  }
  if (inp.cost) for (const j of free) s += inp.cost[j];
  return s;
}

/** Nearest open facility of every client. */
export function assign(inp: PMedianInput, free: readonly number[]): Int32Array {
  const { n, d } = inp;
  const all = [...(inp.open ?? []), ...free];
  const a = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    let b = Infinity;
    for (const j of all)
      if (d[j * n + i] < b) {
        b = d[j * n + i];
        a[i] = j;
      }
  }
  return a;
}

// ---- lazy greedy -----------------------------------------------------------------------------------------

class MaxHeap {
  private a: { j: number; g: number }[] = [];
  get size(): number {
    return this.a.length;
  }
  topGain(): number {
    return this.a[0].g;
  }
  push(x: { j: number; g: number }): void {
    const a = this.a;
    a.push(x);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.less(a[p], a[i])) {
        [a[p], a[i]] = [a[i], a[p]];
        i = p;
      } else break;
    }
  }
  pop(): { j: number; g: number } {
    const a = this.a;
    const top = a[0],
      last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1,
          r = l + 1;
        let b = i;
        if (l < a.length && this.less(a[b], a[l])) b = l;
        if (r < a.length && this.less(a[b], a[r])) b = r;
        if (b === i) break;
        [a[b], a[i]] = [a[i], a[b]];
        i = b;
      }
    }
    return top;
  }
  /** larger gain first; the lower index wins a tie */
  private less(x: { j: number; g: number }, y: { j: number; g: number }) {
    return x.g < y.g || (x.g === y.g && x.j > y.j);
  }
}

export interface GreedyResult {
  /** chosen free facilities in pick order (nested: the first k are the greedy solution for p = k) */
  order: number[];
  /** gain of each pick */
  gains: number[];
  /** total cost after k picks, k = 1..order.length (index k - 1) */
  costs: number[];
}

/** Lazy greedy (Minoux) for up to p picks; ignores opening costs (use distortedGreedy for those). */
export function lazyGreedy(inp: PMedianInput, p: number): GreedyResult {
  const openSet = new Set(inp.open ?? []);
  const cur = baseline(inp);
  const heap = new MaxHeap();
  for (let j = 0; j < inp.m; j++)
    if (!openSet.has(j)) heap.push({ j, g: gainOf(inp, j, cur) });
  const order: number[] = [],
    gains: number[] = [],
    costs: number[] = [];
  const W = totalWeight(inp);
  let cost = 0;
  for (let i = 0; i < inp.n; i++) cost += inp.w[i] * cur[i];
  while (order.length < p && heap.size) {
    const top = heap.pop();
    const g = gainOf(inp, top.j, cur);
    // still the best after re-evaluation? (stale bounds only overestimate: submodularity)
    if (!heap.size || g >= heap.topGain()) {
      if (g <= 1e-12 * W) break;
      order.push(top.j);
      gains.push(g);
      addTo(inp, top.j, cur);
      cost -= g;
      costs.push(cost);
    } else heap.push({ j: top.j, g });
  }
  return { order, gains, costs };
}

/** Distorted greedy (Harshaw et al. 2019, gamma = 1) maximising g(S) - c(S) with at most p picks. */
export function distortedGreedy(inp: PMedianInput, p: number): number[] {
  const openSet = new Set(inp.open ?? []);
  const cur = baseline(inp);
  const chosen: number[] = [];
  const taken = new Set<number>();
  for (let i = 0; i < p; i++) {
    const f = Math.pow(1 - 1 / p, p - (i + 1));
    let bj = -1,
      bs = 0;
    for (let j = 0; j < inp.m; j++) {
      if (openSet.has(j) || taken.has(j)) continue;
      const s = f * gainOf(inp, j, cur) - (inp.cost ? inp.cost[j] : 0);
      if (s > bs) {
        bs = s;
        bj = j;
      }
    }
    if (bj < 0) continue;
    chosen.push(bj);
    taken.add(bj);
    addTo(inp, bj, cur);
  }
  return chosen;
}

// ---- FasterPAM swaps ---------------------------------------------------------------------------------------

export interface SwapResult {
  free: number[];
  cost: number;
  swaps: number;
  passes: number;
}

/** Eager FasterPAM swaps from a starting set of free facilities; never worse than the start. */
export function fasterPamSwaps(
  inp: PMedianInput,
  start: readonly number[],
): SwapResult {
  const { n, m, d, w } = inp;
  const fixed = inp.open ?? [];
  const members: number[] = [...fixed, ...start];
  const nFixed = fixed.length;
  const inSet = new Uint8Array(m);
  for (const j of members) inSet[j] = 1;
  const near = new Int32Array(n),
    dn = new Float64Array(n),
    ds = new Float64Array(n);
  const cost = inp.cost;
  const W = totalWeight(inp);
  const recompute = (): void => {
    for (let i = 0; i < n; i++) {
      let b = Infinity,
        s = Infinity,
        bi = 0;
      for (let k = 0; k < members.length; k++) {
        const x = d[members[k] * n + i];
        if (x < b) {
          s = b;
          b = x;
          bi = k;
        } else if (x < s) s = x;
      }
      near[i] = bi;
      dn[i] = b;
      ds[i] = s;
    }
  };
  recompute();
  let swaps = 0,
    passes = 0;
  const extra = new Float64Array(members.length);
  for (let improved = true; improved && start.length > 0;) {
    improved = false;
    passes++;
    for (let j = 0; j < m; j++) {
      if (inSet[j]) continue;
      const o = j * n;
      let shared = 0;
      extra.fill(0);
      for (let i = 0; i < n; i++) {
        const x = d[o + i];
        const mn = x < dn[i] ? x : dn[i];
        shared += w[i] * (mn - dn[i]);
        extra[near[i]] += w[i] * ((x < ds[i] ? x : ds[i]) - mn);
      }
      let bk = -1,
        bd = -SWAP_TOL * W;
      for (let k = nFixed; k < members.length; k++) {
        const delta =
          shared + extra[k] + (cost ? cost[j] - cost[members[k]] : 0);
        if (delta < bd) {
          bd = delta;
          bk = k;
        }
      }
      if (bk >= 0) {
        inSet[members[bk]] = 0;
        members[bk] = j;
        inSet[j] = 1;
        recompute();
        swaps++;
        improved = true;
      }
    }
  }
  const free = members.slice(nFixed);
  return { free, cost: objective(inp, free), swaps, passes };
}

// ---- bounds and the full solve -----------------------------------------------------------------------------

/**
 * Lower bounds on the optimal cost with p free facilities (opening costs ignored), given any free set S
 * (Leskovec et al. 2007): the online bound cost(S) - (sum of the p largest marginal gains at S), at least the
 * floor sum_i w_i min_j d_ij over all facilities (no limit on p).
 */
export function lowerBounds(
  inp: PMedianInput,
  free: readonly number[],
  p: number,
): { online: number; floor: number } {
  const { n, m, d, w } = inp;
  const cur = new Float64Array(n).fill(Infinity);
  for (const j of [...(inp.open ?? []), ...free]) addTo(inp, j, cur);
  const open = new Set([...(inp.open ?? []), ...free]);
  const gains: number[] = [];
  for (let j = 0; j < m; j++) if (!open.has(j)) gains.push(gainOf(inp, j, cur));
  gains.sort((a, b) => b - a);
  const top = gains.slice(0, p).reduce((s, x) => s + x, 0);
  let floor = 0;
  for (let i = 0; i < n; i++) {
    let b = Infinity;
    for (let j = 0; j < m; j++) b = Math.min(b, d[j * n + i]);
    floor += w[i] * b;
  }
  let own = 0;
  for (let i = 0; i < n; i++) own += w[i] * cur[i];
  const online = Math.max(floor, own - top);
  return { online, floor };
}

export interface Solution {
  /** free facilities chosen (greedy then swaps) */
  free: number[];
  cost: number;
  greedyCost: number;
  greedyFree: number[];
  swaps: number;
}

/**
 * Solve for p free facilities: lazy greedy (distorted greedy when the opening costs are not all zero), then
 * FasterPAM swaps when `swap` is set.
 */
export function solvePMedian(
  inp: PMedianInput,
  p: number,
  opts: { swap?: boolean } = {},
): Solution {
  const hasCost = !!inp.cost && Array.from(inp.cost).some((c) => c > 0);
  const greedyFree = hasCost
    ? distortedGreedy(inp, p)
    : lazyGreedy(inp, p).order;
  const greedyCost = objective(inp, greedyFree);
  if (opts.swap === false)
    return {
      free: greedyFree,
      cost: greedyCost,
      greedyCost,
      greedyFree,
      swaps: 0,
    };
  const r = fasterPamSwaps(inp, greedyFree);
  return {
    free: r.free,
    cost: r.cost,
    greedyCost,
    greedyFree,
    swaps: r.swaps,
  };
}

/** Exhaustive optimum for small instances: the best free set of exactly min(p, free candidates) facilities. */
export function bruteForce(
  inp: PMedianInput,
  p: number,
): { free: number[]; cost: number } {
  const openSet = new Set(inp.open ?? []);
  const cand = Array.from({ length: inp.m }, (_, j) => j).filter(
    (j) => !openSet.has(j),
  );
  const k = Math.min(p, cand.length);
  let best = { free: [] as number[], cost: Infinity };
  const rec = (start: number, chosen: number[]): void => {
    if (chosen.length === k) {
      const c = objective(inp, chosen);
      if (c < best.cost) best = { free: [...chosen], cost: c };
      return;
    }
    for (let x = start; x < cand.length; x++) {
      chosen.push(cand[x]);
      rec(x + 1, chosen);
      chosen.pop();
    }
  };
  rec(0, []);
  return best;
}
