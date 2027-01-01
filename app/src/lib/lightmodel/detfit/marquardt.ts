// Gauss-Newton with Marquardt's scaling of the damping by diag(J'J) for a residual that is solved without noise
// (Marquardt 1963, SIAM J. Appl. Math. 11(2); Nielsen 1999, "Damping parameter in Marquardt's method",
// IMM-REP-1999-05, for the gain ratio update; bounds by projection with the active set held).
//
// The damping lambda multiplies diag(J'J), so it has no unit and starts at a small number as it is
// (leastSquares.ts multiplies its start by max diag(J'J), the rule for damping with the identity).
//
// Stop: the Gauss-Newton decrement -g'd/2 is the decrease of the cost that the linear model still expects. With
// residuals in units of the noise, a remaining decrease D means a remaining step of sqrt(2 D) standard errors.
import { solveSpd } from '../leastSquares';

/** initial damping as a share of diag(J'J) */
const LAMBDA_START = 1e-3;
/** rejected trial steps, each raising the damping, before a step counts as stalled */
const MAX_REJECTED = 12;

export interface Linearised {
  /** residuals; the cost is half their squared norm */
  r: number[];
  /** rows = residuals, columns = parameters */
  J: number[][];
}

export type StopReason = 'tolerance' | 'stall' | 'cap' | 'deadline';

export interface MarquardtOptions<L extends Linearised> {
  lo: number[];
  hi: number[];
  evaluate: (x: number[]) => Promise<L>;
  /** stop when the expected remaining decrease of the cost is below this */
  tolerance: number;
  /** steps taken even when the tolerance is already met */
  minSteps: number;
  maxSteps: number;
  /** test runs only: true once the time is up; the search then ends at its best point, as at the cap */
  expired?: () => boolean;
  onStep?: (step: number, at: L) => void;
}

export interface MarquardtResult<L extends Linearised> {
  x: number[];
  at: L;
  steps: number;
  stop: StopReason;
}

const halfSquare = (r: number[]) => 0.5 * r.reduce((s, v) => s + v * v, 0);
const dot = (a: number[], b: number[]) =>
  a.reduce((s, v, i) => s + v * b[i], 0);

function normalEquations({ r, J }: Linearised, n: number) {
  const g = new Array<number>(n).fill(0);
  const A = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  J.forEach((row, i) => {
    for (let a = 0; a < n; a++) {
      g[a] += row[a] * r[i];
      for (let b = 0; b < n; b++) A[a][b] += row[a] * row[b];
    }
  });
  return { g, A };
}

/** Parameters that are not held on a bound by a gradient pointing out of the box. */
function freeSet(
  x: number[],
  g: number[],
  lo: number[],
  hi: number[],
): number[] {
  return x
    .map((_, a) => a)
    .filter(
      (a) => !(x[a] <= lo[a] && g[a] > 0) && !(x[a] >= hi[a] && g[a] < 0),
    );
}

/** Step of the free parameters from (A + lambda diag A) d = -g, or undefined when it cannot be solved. */
function dampedStep(
  A: number[][],
  g: number[],
  free: number[],
  lambda: number,
): number[] | undefined {
  return solveSpd(
    free.map((a) =>
      free.map((b) => (a === b ? A[a][b] * (1 + lambda) : A[a][b])),
    ),
    free.map((a) => -g[a]),
  );
}

/** Decrease of the cost that the linear model r + J s expects. */
function linearDecrease({ r, J }: Linearised, s: number[]): number {
  return -J.reduce((sum, row, i) => {
    const j = dot(row, s);
    return sum + r[i] * j + 0.5 * j * j;
  }, 0);
}

export async function marquardt<L extends Linearised>(
  x0: number[],
  o: MarquardtOptions<L>,
): Promise<MarquardtResult<L>> {
  let x = x0.slice();
  let at = await o.evaluate(x);
  let cost = halfSquare(at.r);
  let lambda = LAMBDA_START;
  let raise = 2;

  /** One accepted step: false when no trial lowered the cost. */
  const step = async (
    A: number[][],
    g: number[],
    free: number[],
    tries: number,
  ): Promise<boolean> => {
    for (let t = 0; t < tries; t++) {
      if (o.expired?.()) return false;
      const d = dampedStep(A, g, free, lambda);
      if (d) {
        const xn = x.slice();
        free.forEach((a, i) => {
          xn[a] = Math.min(o.hi[a], Math.max(o.lo[a], x[a] + d[i]));
        });
        const expected = linearDecrease(
          at,
          xn.map((v, a) => v - x[a]),
        );
        const next = await o.evaluate(xn);
        const nextCost = halfSquare(next.r);
        const gain = (cost - nextCost) / Math.max(expected, 1e-300);
        if (nextCost < cost && gain > 0) {
          x = xn;
          at = next;
          cost = nextCost;
          lambda *= Math.max(1 / 3, 1 - (2 * gain - 1) ** 3);
          raise = 2;
          return true;
        }
      }
      lambda *= raise;
      raise *= 2;
    }
    return false;
  };

  for (let steps = 0; ; steps++) {
    const { g, A } = normalEquations(at, x.length);
    const free = freeSet(x, g, o.lo, o.hi);
    const newton = dampedStep(A, g, free, 0);
    const remaining = newton
      ? -0.5 *
        dot(
          free.map((a) => g[a]),
          newton,
        )
      : Infinity;
    const converged = remaining < o.tolerance;
    const end = (stop: StopReason) => ({ x, at, steps, stop });
    if (free.length === 0) return end('tolerance');
    if (converged && steps >= o.minSteps) return end('tolerance');
    if (steps === o.maxSteps) return end('cap');
    if (o.expired?.()) return end('deadline');
    // inside the tolerance one trial is enough: no damping can be expected to find more
    const accepted = await step(A, g, free, converged ? 1 : MAX_REJECTED);
    o.onStep?.(steps + 1, at);
    if (accepted) continue;
    if (converged) return end('tolerance');
    return end(o.expired?.() ? 'deadline' : 'stall');
  }
}
