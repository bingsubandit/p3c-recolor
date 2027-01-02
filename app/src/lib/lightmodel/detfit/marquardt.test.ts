// The search on small piecewise smooth residuals with known minima.
import { describe, expect, it } from 'vitest';
import { marquardt, remainingDecrease, type Linearised } from './marquardt';

const TOLERANCE = 1e-8;

/** slope of a residual term in t = x[a] - crease[a], on the side `above` */
type Term = {
  a: number;
  value: (t: number) => number;
  slope: (t: number, above: boolean) => number;
};

/**
 * Residuals: one term of each kinked parameter, then the smooth rows. At a crease J holds the side above and `below`
 * the other one.
 */
function problem(
  crease: number[],
  terms: Term[],
  smooth: {
    value: (x: number[]) => number;
    row: (x: number[]) => number[];
  }[] = [],
) {
  return async (x: number[]): Promise<Linearised> => {
    const columns = (above: boolean) => [
      ...terms.map((term) =>
        x.map((_, a) =>
          a === term.a ? term.slope(x[a] - crease[a], above) : 0,
        ),
      ),
      ...smooth.map((s) => s.row(x)),
    ];
    const J = columns(true);
    const other = columns(false);
    const below = new Map(
      x.flatMap((v, a) =>
        v === crease[a] ? [[a, other.map((row) => row[a])] as const] : [],
      ),
    );
    // away from a crease the side is the one x is on
    x.forEach((v, a) => {
      if (v < crease[a]) J.forEach((row, i) => (row[a] = other[i][a]));
    });
    return {
      r: [
        ...terms.map((term) => term.value(x[term.a] - crease[term.a])),
        ...smooth.map((s) => s.value(x)),
      ],
      J,
      below,
    };
  };
}

const search = (
  x0: number[],
  evaluate: (x: number[]) => Promise<Linearised>,
  crease?: number[],
) =>
  marquardt(x0, {
    lo: x0.map(() => -10),
    hi: x0.map(() => 10),
    crease,
    evaluate,
    tolerance: TOLERANCE,
    minSteps: 0,
    maxSteps: 40,
  });

/** r = 1 + |x0 - 0.5|, and x1 - x0: least at x = (0.5, 0.5), on the crease of x0 */
const onCrease = () =>
  problem(
    [0.5],
    [
      {
        a: 0,
        value: (t) => 1 + Math.abs(t),
        slope: (_, above) => (above ? 1 : -1),
      },
    ],
    [{ value: (x) => x[1] - x[0], row: () => [-1, 1] }],
  );

describe('search over a residual with creases', () => {
  it('ends by its tolerance on a minimum that lies on a crease', async () => {
    const crease = [0.5, -Infinity];
    for (const x0 of [
      [-2, 1],
      [3, -1],
    ]) {
      const found = await search(x0, onCrease(), crease);
      expect(found.stop).toBe('tolerance');
      expect(found.x[0]).toBe(0.5);
      expect(found.x[1]).toBeCloseTo(0.5, 6);
      expect(found.held).toEqual([0]);
    }
  });

  it('does not end there when it is not told where the crease is', async () => {
    const found = await search([-2, 1], onCrease());
    expect(found.stop).not.toBe('tolerance');
  });

  // slope 1 below the crease, 3 above
  const bent = (target: number) =>
    problem(
      [0],
      [
        {
          a: 0,
          value: (t) => (t < 0 ? t : 3 * t) - target,
          slope: (_, above) => (above ? 3 : 1),
        },
      ],
    );

  it('crosses a crease to a minimum past it', async () => {
    const up = await search([-1], bent(2), [0]);
    expect(up.stop).toBe('tolerance');
    expect(up.x[0]).toBeCloseTo(2 / 3, 6);
    expect(up.held).toEqual([]);
    const down = await search([1], bent(-2), [0]);
    expect(down.stop).toBe('tolerance');
    expect(down.x[0]).toBeCloseTo(-2, 6);
    expect(down.held).toEqual([]);
  });

  it('leaves a crease on the side that gains more when the cost falls on both', async () => {
    // r = 1 - 2 |t| on the left, 1 - |t| on the right: zero at -0.5 and at 1
    const ridge = problem(
      [0],
      [
        {
          a: 0,
          value: (t) => (t < 0 ? 1 + 2 * t : 1 - t / 4),
          slope: (_, above) => (above ? -0.25 : 2),
        },
      ],
      // keeps both one-sided gains apart: the prior-like row falls to the left
      [{ value: (x) => 0.1 * (x[0] + 1), row: () => [0.1] }],
    );
    const found = await search([0], ridge, [0]);
    expect(found.stop).toBe('tolerance');
    expect(found.x[0]).toBeLessThan(0);
    expect(found.x[0]).toBeCloseTo(-(2 + 0.01) / (4 + 0.01), 6);
  });

  it('still reports a stall when the slopes are wrong', async () => {
    const wrong = async (x: number[]): Promise<Linearised> => ({
      r: [x[0] - 1],
      J: [[-1]],
    });
    for (const crease of [undefined, [5], [-5]]) {
      const found = await search([0], wrong, crease);
      expect(found.stop).toBe('stall');
    }
  });
});

/** residuals r0 + J x */
const linear =
  (r0: number[], J: number[][]) =>
  async (x: number[]) => ({
    r: r0.map((v, i) => v + J[i].reduce((s, a, k) => s + a * x[k], 0)),
    J,
  });

const costOf = (r: number[]) => 0.5 * r.reduce((s, v) => s + v * v, 0);

/** The least cost of a linear problem in a box by coordinate descent, run until it stands still. */
function leastInBox(
  r0: number[],
  J: number[][],
  lo: number[],
  hi: number[],
  start: number[],
): number {
  const x = start.slice();
  const r = r0.map((v, i) => v + J[i].reduce((s, a, k) => s + a * x[k], 0));
  for (let sweep = 0; sweep < 100_000; sweep++) {
    let moved = 0;
    x.forEach((v, k) => {
      let g = 0;
      let h = 0;
      J.forEach((row, i) => {
        g += row[k] * r[i];
        h += row[k] * row[k];
      });
      const next = Math.min(hi[k], Math.max(lo[k], v - g / h));
      J.forEach((row, i) => (r[i] += row[k] * (next - v)));
      x[k] = next;
      moved = Math.max(moved, Math.abs(next - v));
    });
    if (moved < 1e-12) break;
  }
  return costOf(r);
}

/** seeded uniform numbers in [-1, 1] (mulberry32) */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

describe('stop rule of the search', () => {
  // A = [[1, -0.85], [-0.85, 1]], gradient (0.01, -0.4) at 0: the first parameter is held by its gradient there, and
  // the second alone expects 0.08; once it has moved the first wants to follow, 0.276 together
  const root = Math.sqrt(1 - 0.85 ** 2);
  const r0 = [0.01, (-0.4 + 0.85 * 0.01) / root];
  const J = [
    [1, -0.85],
    [0, root],
  ];
  const limit = 0.0939;

  it('counts what a held parameter gains once the others have moved', async () => {
    const box = { lo: [0, -10], hi: [10, 10] };
    const at = await linear(r0, J)([0, 0]);
    const expected = costOf(r0) - leastInBox(r0, J, box.lo, box.hi, [0, 0]);
    expect(expected).toBeGreaterThan(0.27);
    expect(
      remainingDecrease([0, 0], at, box, [-Infinity, -Infinity]),
    ).toBeCloseTo(expected, 9);
    const found = await marquardt([0, 0], {
      ...box,
      evaluate: linear(r0, J),
      tolerance: limit,
      minSteps: 0,
      maxSteps: 40,
    });
    expect(found.stop).toBe('tolerance');
    expect(
      costOf(found.at.r) - leastInBox(r0, J, box.lo, box.hi, [0, 0]),
    ).toBeLessThan(limit);
  });

  // the same, the first parameter held on a crease instead of a bound: the row holds |x0|, and a weak row leans to
  // one side, too weakly to move it at the start
  for (const side of [1, -1])
    it(`releases a parameter held on a crease, to the side ${side}`, async () => {
      const evaluate = async (x: number[]): Promise<Linearised> => {
        const rows = (sign: number) => [
          [sign, J[0][1]],
          [0, J[1][1]],
          [0.1, 0],
        ];
        return {
          r: [
            r0[0] + Math.abs(x[0]) + J[0][1] * x[1],
            r0[1] + J[1][1] * x[1],
            0.1 * x[0] - side * 0.05,
          ],
          J: rows(x[0] < 0 ? -1 : 1),
          below: x[0] === 0 ? new Map([[0, [-1, 0, 0.1]]]) : new Map(),
        };
      };
      const box = { lo: [-10, -10], hi: [10, 10] };
      expect(
        remainingDecrease([0, 0], await evaluate([0, 0]), box, [0, -Infinity]),
      ).toBeGreaterThan(0.27);
      const found = await marquardt([0, 0], {
        ...box,
        crease: [0, -Infinity],
        evaluate,
        tolerance: limit,
        minSteps: 0,
        maxSteps: 40,
      });
      expect(found.stop).toBe('tolerance');
      expect(side * found.x[0]).toBeGreaterThan(0);
      expect(found.held).toEqual([]);
    });

  it('never ends by tolerance with more than it left, on coupled problems of 9 parameters', async () => {
    const n = 9;
    let held = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const u = seeded(seed);
      const shared = Array.from({ length: n + 4 }, u);
      // a shared column couples every pair of parameters
      const J = shared.map((s) => {
        const weight = 2;
        return Array.from({ length: n }, () => u() + weight * s);
      });
      const r0 = shared.map(() => 3 * u());
      const lo = Array.from({ length: n }, () => -Math.abs(u()));
      const hi = Array.from({ length: n }, () => Math.abs(u()));
      const x0 = lo.map((v, k) => {
        const where = u();
        return where < -0.3 ? v : where > 0.3 ? hi[k] : 0;
      });
      // at the start, where many parameters sit on a bound, the estimate is the exact least of the problem
      const at = await linear(r0, J)(x0);
      expect(
        remainingDecrease(
          x0,
          at,
          { lo, hi },
          x0.map(() => -Infinity),
        ),
        `seed ${seed} at the start`,
      ).toBeCloseTo(costOf(at.r) - leastInBox(r0, J, lo, hi, x0), 6);
      const found = await marquardt(x0, {
        lo,
        hi,
        evaluate: linear(r0, J),
        tolerance: limit,
        minSteps: 0,
        maxSteps: 40,
      });
      if (found.stop !== 'tolerance') continue;
      if (found.x.some((v, k) => v === lo[k] || v === hi[k])) held++;
      expect(
        costOf(found.at.r) - leastInBox(r0, J, lo, hi, found.x),
        `seed ${seed}`,
      ).toBeLessThan(limit);
    }
    // the problems do end on bounds
    expect(held).toBeGreaterThan(100);
  });
});

describe('creases and bounds', () => {
  it('holds several parameters on their creases at once', async () => {
    const kink = (a: number) => ({
      a,
      value: (t: number) => 1 + Math.abs(t),
      slope: (_: number, above: boolean) => (above ? 1 : -1),
    });
    const crease = [0.5, -1, 2, -Infinity];
    const found = await search(
      [-2, 3, -4, 5],
      problem(
        crease,
        [kink(0), kink(1), kink(2)],
        [
          {
            value: (x) => x[3] - x[0] - x[1] - x[2],
            row: () => [-1, -1, -1, 1],
          },
        ],
      ),
      crease,
    );
    expect(found.stop).toBe('tolerance');
    expect(found.x.slice(0, 3)).toEqual([0.5, -1, 2]);
    expect(found.x[3]).toBeCloseTo(1.5, 6);
    expect(found.held).toEqual([0, 1, 2]);
  });

  // on a bound that is a crease, with an equal gain on both sides: only the side in the box counts
  for (const sign of [1, -1])
    it(`ignores the side of a crease that leaves the box, at the ${sign > 0 ? 'upper' : 'lower'} bound`, async () => {
      const term = {
        a: 0,
        // 0 at -sign, reached only from inside
        value: (t: number) => (sign * t < 0 ? sign * t + 1 : 1 - 3 * sign * t),
        slope: (_: number, above: boolean) =>
          above === sign > 0 ? -3 * sign : sign,
      };
      const found = await marquardt([0], {
        lo: [sign > 0 ? -10 : 0],
        hi: [sign > 0 ? 0 : 10],
        crease: [0],
        evaluate: problem([0], [term]),
        tolerance: TOLERANCE,
        minSteps: 0,
        maxSteps: 40,
      });
      expect(found.stop).toBe('tolerance');
      expect(found.x[0]).toBeCloseTo(-sign, 6);
      expect(found.held).toEqual([]);
    });
});

describe('stop rule before a crease', () => {
  const n = 9;

  /** coupled residuals r0 + J x + K max(0, x - crease): every parameter has a crease where its slopes jump */
  function kinked(seed: number) {
    const u = seeded(seed);
    const shared = Array.from({ length: n + 4 }, u);
    const J = shared.map((s) => Array.from({ length: n }, () => u() + 1.5 * s));
    const K = J.map((row) => row.map(() => 0.5 * u()));
    const r0 = shared.map(() => 10 * u());
    const crease = Array.from({ length: n }, u);
    const lo = crease.map(() => -3);
    const hi = crease.map(() => 3);
    const slope = (i: number, a: number, above: boolean) =>
      J[i][a] + (above ? K[i][a] : 0);
    const residuals = (x: number[]) =>
      r0.map((v, i) =>
        x.reduce(
          (s, w, a) => s + J[i][a] * w + K[i][a] * Math.max(0, w - crease[a]),
          v,
        ),
      );
    const evaluate = async (x: number[]): Promise<Linearised> => ({
      r: residuals(x),
      J: J.map((row, i) => row.map((_, a) => slope(i, a, x[a] >= crease[a]))),
      below: new Map(
        x.flatMap((v, a) =>
          v === crease[a] ? [[a, J.map((row) => row[a])] as const] : [],
        ),
      ),
    });
    /** the cost coordinate descent reaches from `start` going only downhill, never over a rise */
    const downhill = (start: number[]) => {
      const x = start.slice();
      for (let sweep = 0; sweep < 20_000; sweep++) {
        let moved = 0;
        for (let a = 0; a < n; a++) {
          const from = x[a];
          const r = residuals(x);
          const along = (above: boolean) => {
            let g = 0;
            let h = 0;
            r.forEach((v, i) => {
              const j = slope(i, a, above);
              g += j * v;
              h += j * j;
            });
            return { g, h };
          };
          const up = along(from >= crease[a]);
          const down = along(from > crease[a]);
          if (up.g < 0 && from < hi[a])
            x[a] = Math.min(
              from < crease[a] ? crease[a] : hi[a],
              from - up.g / up.h,
            );
          else if (down.g > 0 && from > lo[a])
            x[a] = Math.max(
              from > crease[a] ? crease[a] : lo[a],
              from - down.g / down.h,
            );
          moved = Math.max(moved, Math.abs(x[a] - from));
        }
        if (moved < 1e-9) break;
      }
      return costOf(residuals(x));
    };
    return { lo, hi, crease, evaluate, downhill };
  }

  // not a proof for every residual: see the limit named in marquardt.ts
  it('ends by tolerance with no more than it left, on 500 seeded problems', async () => {
    const limit = 0.0939;
    for (let seed = 1; seed <= 500; seed++) {
      const p = kinked(seed);
      const found = await marquardt(
        p.lo.map(() => 0),
        { ...p, tolerance: limit, minSteps: 0, maxSteps: 40 },
      );
      expect(found.stop, `seed ${seed}`).toBe('tolerance');
      expect(
        costOf(found.at.r) - p.downhill(found.x),
        `seed ${seed}`,
      ).toBeLessThan(limit);
    }
  });
});
