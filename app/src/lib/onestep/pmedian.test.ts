import { describe, expect, it } from 'vitest';
import {
  assign,
  bruteForce,
  distortedGreedy,
  fasterPamSwaps,
  lazyGreedy,
  lowerBounds,
  objective,
  solvePMedian,
  type PMedianInput,
} from './pmedian';

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random instance: clients and facilities as points in the plane, d = Euclidean distance. */
function instance(
  seed: number,
  n: number,
  m: number,
  extra: Partial<PMedianInput> = {},
): PMedianInput {
  const r = rng(seed);
  const cp = Array.from({ length: n }, () => [r() * 10, r() * 10]);
  const fp = Array.from({ length: m }, () => [r() * 10, r() * 10]);
  const d = new Float64Array(n * m);
  for (let j = 0; j < m; j++)
    for (let i = 0; i < n; i++)
      d[j * n + i] = Math.hypot(cp[i][0] - fp[j][0], cp[i][1] - fp[j][1]);
  const w = Array.from({ length: n }, () => 1 + Math.floor(r() * 9));
  return { n, m, d, w, ...extra };
}

/** F(S) = sum_i w_i (D0_i - min_j d_ij) with the farthest facility as baseline (no open facility). */
function F(inp: PMedianInput, free: number[]): number {
  let s = 0;
  for (let i = 0; i < inp.n; i++) {
    let far = -Infinity,
      b = Infinity;
    for (let j = 0; j < inp.m; j++) far = Math.max(far, inp.d[j * inp.n + i]);
    for (const j of free) b = Math.min(b, inp.d[j * inp.n + i]);
    s += inp.w[i] * (far - (free.length ? b : far));
  }
  return s;
}

describe('lazy greedy', () => {
  it('matches the plain greedy and is within the (1 - 1/e) bound of the brute-force optimum', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const inp = instance(seed, 14, 9);
      for (const p of [1, 2, 3, 4]) {
        const g = lazyGreedy(inp, p);
        // plain greedy
        const chosen: number[] = [];
        for (let k = 0; k < p; k++) {
          let bj = -1,
            bf = -Infinity;
          for (let j = 0; j < inp.m; j++) {
            if (chosen.includes(j)) continue;
            const f = F(inp, [...chosen, j]);
            if (f > bf + 1e-12) {
              bf = f;
              bj = j;
            }
          }
          chosen.push(bj);
        }
        expect(F(inp, g.order)).toBeCloseTo(F(inp, chosen), 9);
        const opt = bruteForce(inp, p);
        expect(F(inp, g.order)).toBeGreaterThanOrEqual(
          (1 - 1 / Math.E) * F(inp, opt.free) - 1e-9,
        );
        expect(objective(inp, g.order)).toBeGreaterThanOrEqual(opt.cost - 1e-9);
      }
    }
  });
  it('is nested in p and reports its costs', () => {
    const inp = instance(7, 60, 30);
    const big = lazyGreedy(inp, 10);
    for (const p of [2, 5]) {
      expect(lazyGreedy(inp, p).order).toEqual(big.order.slice(0, p));
    }
    big.costs.forEach((c, k) =>
      expect(c).toBeCloseTo(objective(inp, big.order.slice(0, k + 1)), 8),
    );
    for (let k = 1; k < big.costs.length; k++)
      expect(big.costs[k]).toBeLessThanOrEqual(big.costs[k - 1] + 1e-12);
  });
});

describe('swaps', () => {
  it('never worsen the start, end in a swap-local optimum, and never beat the optimum', () => {
    let reached = 0,
      total = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const inp = instance(seed, 16, 10);
      for (const p of [2, 3, 4]) {
        const g = lazyGreedy(inp, p).order;
        const s = fasterPamSwaps(inp, g);
        const opt = bruteForce(inp, p);
        expect(s.cost).toBeLessThanOrEqual(objective(inp, g) + 1e-9);
        expect(s.cost).toBeGreaterThanOrEqual(opt.cost - 1e-9);
        expect(s.cost).toBeCloseTo(objective(inp, s.free), 9);
        for (let k = 0; k < s.free.length; k++)
          for (let j = 0; j < inp.m; j++) {
            if (s.free.includes(j)) continue;
            const t = [...s.free];
            t[k] = j;
            expect(objective(inp, t)).toBeGreaterThanOrEqual(s.cost - 1e-5);
          }
        total++;
        if (s.cost <= opt.cost + 1e-9) reached++;
      }
    }
    // swaps find the optimum on most small instances
    expect(reached / total).toBeGreaterThan(0.7);
  });
  it('find the optimum of well separated clusters', () => {
    // 3 clusters; facility 3j is the cluster centre, the others lie at its edge
    const n = 30,
      m = 9;
    const d = new Float64Array(n * m);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < m; j++) {
        const same = Math.floor(i / 10) === Math.floor(j / 3);
        d[j * n + i] = same ? (j % 3 === 0 ? 1 : 3) : 20;
      }
    const inp: PMedianInput = { n, m, d, w: new Array(n).fill(1) };
    const s = solvePMedian(inp, 3);
    expect(s.cost).toBeCloseTo(30, 9);
    expect([...s.free].sort()).toEqual([0, 3, 6]);
  });
});

describe('pinned facilities', () => {
  it('stay open, are never chosen again, and lower the cost', () => {
    const inp = instance(11, 40, 20);
    const free = solvePMedian(inp, 3);
    const pins = [free.free[0], 7];
    const pinned: PMedianInput = { ...inp, open: pins };
    const s = solvePMedian(pinned, 3);
    for (const j of pins) expect(s.free).not.toContain(j);
    expect(new Set(s.free).size).toBe(s.free.length);
    expect(s.cost).toBeLessThanOrEqual(
      objective(inp, [...pins, ...s.free]) + 1e-9,
    );
    // a client may use a pin at no slot cost
    const a = assign(pinned, s.free);
    expect(Array.from(a).some((j) => pins.includes(j))).toBe(true);
    // pins can only help against the same budget without them
    expect(s.cost).toBeLessThanOrEqual(free.cost + 1e-9);
    // swaps start from a set that contains no pin and leave pins out
    const sw = fasterPamSwaps(
      pinned,
      [0, 1, 2].filter((j) => !pins.includes(j)),
    );
    for (const j of pins) expect(sw.free).not.toContain(j);
  });
});

describe('opening costs (distorted greedy)', () => {
  const g = (inp: PMedianInput, free: number[]) =>
    F(inp, free) - free.reduce((s, j) => s + (inp.cost ? inp.cost[j] : 0), 0);
  it('guarantee g(S) - c(S) >= (1 - 1/e) g(OPT) - c(OPT) against all subsets of size <= p', () => {
    for (let seed = 1; seed <= 25; seed++)
      for (const lam of [0.5, 5, 20]) {
        const base = instance(seed, 14, 8);
        const inp: PMedianInput = {
          ...base,
          cost: Array.from({ length: 8 }, (_, j) => lam * (1 + (j % 3))),
        };
        const p = 4;
        const S = distortedGreedy(inp, p);
        let best = -Infinity;
        for (let mask = 0; mask < 1 << 8; mask++) {
          const sub = [...Array(8).keys()].filter((j) => (mask >> j) & 1);
          if (sub.length > p) continue;
          best = Math.max(best, g(inp, sub));
        }
        const optG = (() => {
          let b = -Infinity,
            bs: number[] = [];
          for (let mask = 0; mask < 1 << 8; mask++) {
            const sub = [...Array(8).keys()].filter((j) => (mask >> j) & 1);
            if (sub.length > p) continue;
            if (g(inp, sub) > b) {
              b = g(inp, sub);
              bs = sub;
            }
          }
          return bs;
        })();
        const c = (x: number[]) => x.reduce((s, j) => s + inp.cost![j], 0);
        expect(g(inp, S)).toBeGreaterThanOrEqual(
          (1 - 1 / Math.E) * F(inp, optG) - c(optG) - 1e-9,
        );
        expect(best).toBeGreaterThanOrEqual(g(inp, S) - 1e-9);
      }
  });
  it('opens fewer facilities as the cost grows and none when it is prohibitive', () => {
    const base = instance(3, 50, 25);
    const count = (lam: number) =>
      solvePMedian({ ...base, cost: new Array(25).fill(lam) }, 10).free.length;
    expect(count(0)).toBe(10);
    expect(count(5)).toBeLessThanOrEqual(count(0));
    expect(count(50)).toBeLessThanOrEqual(count(5));
    expect(count(1e9)).toBe(0);
  });
  it('swaps keep the costs in the objective', () => {
    const base = instance(5, 40, 15);
    const inp: PMedianInput = {
      ...base,
      cost: Array.from({ length: 15 }, (_, j) => (j < 5 ? 0 : 30)),
    };
    const s = solvePMedian(inp, 4);
    expect(s.cost).toBeLessThanOrEqual(s.greedyCost + 1e-9);
    expect(s.cost).toBeCloseTo(objective(inp, s.free), 9);
  });
});

describe('bounds', () => {
  it('the online bound lies between the floor and the optimum', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const inp = instance(seed, 14, 9);
      const p = 3;
      const g = lazyGreedy(inp, p).order;
      const b = lowerBounds(inp, g, p);
      const opt = bruteForce(inp, p);
      expect(b.floor).toBeLessThanOrEqual(opt.cost + 1e-9);
      expect(b.online).toBeLessThanOrEqual(opt.cost + 1e-9);
      expect(b.online).toBeGreaterThanOrEqual(b.floor - 1e-9);
    }
  });
});
