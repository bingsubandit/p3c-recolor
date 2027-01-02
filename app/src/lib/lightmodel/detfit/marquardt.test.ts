// The search on small piecewise smooth residuals with known minima.
import { describe, expect, it } from 'vitest';
import { marquardt, type Linearised } from './marquardt';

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
