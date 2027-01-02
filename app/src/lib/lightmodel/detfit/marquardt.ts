// Gauss-Newton with Marquardt's scaling of the damping by diag(J'J) for a residual that is solved without noise
// (Marquardt 1963, SIAM J. Appl. Math. 11(2); Nielsen 1999, "Damping parameter in Marquardt's method",
// IMM-REP-1999-05, for the gain ratio update; bounds by projection with the active set held).
//
// The damping lambda multiplies diag(J'J), so it has no unit and starts at a small number as it is
// (leastSquares.ts multiplies its start by max diag(J'J), the rule for damping with the identity).
//
// Stop: the decrease of the cost that the linear model still expects within the bounds, the minimum of its quadratic
// over the box (a primal active set method for box constrained convex quadratics, Nocedal, Wright, Numerical
// Optimization, 2nd ed., algorithm 16.3). With residuals in units of the noise, a remaining decrease D means a
// remaining step of sqrt(2 D) standard errors. The box is the search box, and the side of its crease for a parameter
// that lies on it. A minimum that lies beyond a crease not yet reached bounds nothing: the slopes behind it are not
// known there and the cost can fall faster than the piece says, so no estimate is given and the search goes on, to end
// on that crease or to find the minimum on this side of it. Cutting the box there instead would call a fit just beside
// a crease converged. A limit remains: a piece whose minimum lies just before a crease says nothing of a steeper slope
// behind it, and can still end a fit with more than the tolerance left.
//
// Creases: where a residual is continuous but its slope jumps at a known value of one parameter, that value is treated
// as a temporary bound (the active set for piecewise differentiable functions: Bartels, Conn, Sinclair 1978, SIAM J.
// Numer. Anal. 15(2); Womersley, Fletcher 1986, J. Optim. Theory Appl. 48). A step ends on a crease it would cross;
// from there the search takes a side on which the cost falls, and holds the parameter when it falls on neither. Testing
// one parameter at a time is enough only when each crease belongs to a term of its parameter alone (the directional
// derivative is then a sum over the parameters, each with its left or right slope), as here: the tied albedo of a
// filament channel depends on that channel's mu_t only.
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
  /** for each parameter exactly on its crease: its column of J for a move below it (J holds the one above) */
  below?: Map<number, number[]>;
}

export type StopReason = 'tolerance' | 'stall' | 'cap' | 'deadline';

export interface MarquardtOptions<L extends Linearised> {
  lo: number[];
  hi: number[];
  /** per parameter the value where the slope of the residual jumps (infinite: nowhere). Default: nowhere. */
  crease?: number[];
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
  /** the parameters held on their crease at the end: the cost falls on neither side */
  held: number[];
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

/**
 * The smooth piece a step from x may use: J of that piece and the box cut at the creases. On a crease it is the side
 * where the cost falls (on both: where one parameter alone is expected to gain more). When it falls on neither, the
 * piece above is taken, whose gradient points at the crease, so the active set holds the parameter there.
 */
function pieceAt(
  x: number[],
  at: Linearised,
  box: { lo: number[]; hi: number[] },
  crease: number[],
) {
  const J = at.J.map((row) => row.slice());
  const lo = box.lo.slice();
  const hi = box.hi.slice();
  /** expected decrease (twice) of moving parameter a alone towards `sign`, 0 when the cost does not fall */
  const gain = (column: number[], sign: number) => {
    const slope = sign * dot(column, at.r);
    return slope < 0 ? slope ** 2 / dot(column, column) : 0;
  };
  x.forEach((v, a) => {
    const below = at.below?.get(a);
    const above = at.J.map((row) => row[a]);
    // a crease on a search bound has one side only
    const down =
      v < crease[a] ||
      (below !== undefined &&
        v > box.lo[a] &&
        (v >= box.hi[a] || gain(below, -1) > gain(above, 1)));
    if (down) hi[a] = Math.min(hi[a], crease[a]);
    else lo[a] = Math.max(lo[a], crease[a]);
    if (down && below) J.forEach((row, i) => (row[a] = below[i]));
  });
  return { r: at.r, J, lo, hi };
}

type Piece = ReturnType<typeof pieceAt>;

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

/**
 * The decrease of the cost that the linear model still expects: the minimum over the box of the quadratic of the
 * current piece. A parameter that starts on its crease may take either side, its column of J being free to change
 * while it has not moved. Infinity when that minimum lies beyond a crease not yet reached, or when a subproblem cannot
 * be solved.
 */
export function remainingDecrease(
  x: number[],
  at: Linearised,
  box: { lo: number[]; hi: number[] },
  crease: number[],
): number {
  const piece = pieceAt(x, at, box, crease);
  const J = piece.J;
  const onCrease = x.map((v, a) => v === crease[a]);
  // the step s from x and its bounds
  const s = x.map(() => 0);
  const lower = x.map((v, a) => (onCrease[a] ? piece.lo[a] : box.lo[a]) - v);
  const upper = x.map((v, a) => (onCrease[a] ? piece.hi[a] : box.hi[a]) - v);
  const model = () => at.r.map((r, i) => r + dot(J[i], s));
  const slopeOf = (column: number[], res: number[]) => dot(column, res);
  const held = new Set<number>();
  {
    const res = model();
    x.forEach((_, a) => {
      const g = slopeOf(
        J.map((row) => row[a]),
        res,
      );
      if ((lower[a] >= 0 && g > 0) || (upper[a] <= 0 && g < 0)) held.add(a);
    });
  }
  /** whether the step s goes past the crease of a parameter that is not on it */
  const passesCrease = () =>
    x.some(
      (v, a) => !onCrease[a] && (v - crease[a]) * (v + s[a] - crease[a]) < 0,
    );
  let previous = Infinity;
  for (;;) {
    const free = x.map((_, a) => a).filter((a) => !held.has(a));
    const { g, A } = normalEquations({ r: model(), J }, x.length);
    const d = dampedStep(A, g, free, 0);
    if (!d) return Infinity;
    // go as far towards the minimum of the free parameters as the box allows
    let share = 1;
    let blocking = -1;
    free.forEach((a, i) => {
      const room = d[i] > 0 ? upper[a] - s[a] : lower[a] - s[a];
      if (d[i] !== 0 && room / d[i] < share) {
        share = room / d[i];
        blocking = i;
      }
    });
    free.forEach((a, i) => (s[a] += share * d[i]));
    if (blocking >= 0) {
      const a = free[blocking];
      s[a] = d[blocking] > 0 ? upper[a] : lower[a];
      held.add(a);
      continue;
    }
    // release the held parameter that gains most by leaving; none, or no progress since the last one: done
    const res = model();
    const value = halfSquare(res);
    let best: { a: number; gain: number; column?: number[] } | undefined;
    for (const a of held) {
      const now = J.map((row) => row[a]);
      const offer = (column: number[], sign: number, other?: number[]) => {
        const slope = sign * slopeOf(column, res);
        const gain = slope < 0 ? slope ** 2 / dot(column, column) : 0;
        if (gain > (best?.gain ?? 0)) best = { a, gain, column: other };
      };
      if (s[a] < upper[a]) offer(now, 1);
      if (s[a] > lower[a]) offer(now, -1);
      const below = at.below?.get(a);
      // still on its crease, with the other side inside the search box
      if (below === undefined || s[a] !== 0) continue;
      const wasDown = lower[a] < 0;
      if (wasDown && box.hi[a] > x[a]) {
        const above = at.J.map((row) => row[a]);
        offer(above, 1, above);
      }
      if (!wasDown && box.lo[a] < x[a]) offer(below, -1, below);
    }
    if (!best || !(value < previous))
      return passesCrease() ? Infinity : halfSquare(at.r) - value;
    previous = value;
    const { a, column } = best;
    if (column) {
      const down = lower[a] >= 0;
      J.forEach((row, i) => (row[a] = column[i]));
      lower[a] = down ? box.lo[a] - x[a] : 0;
      upper[a] = down ? 0 : box.hi[a] - x[a];
    }
    held.delete(a);
  }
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

  const crease = o.crease ?? x0.map(() => -Infinity);

  /** One accepted step: false when no trial lowered the cost. */
  const step = async (
    piece: Piece,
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
          xn[a] = Math.min(piece.hi[a], Math.max(piece.lo[a], x[a] + d[i]));
        });
        const expected = linearDecrease(
          piece,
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
    const piece = pieceAt(x, at, o, crease);
    const { g, A } = normalEquations(piece, x.length);
    const free = freeSet(x, g, piece.lo, piece.hi);
    const converged = remainingDecrease(x, at, o, crease) < o.tolerance;
    // on a crease inside the search box, and not free to leave it
    const held = x.flatMap((v, a) =>
      v === crease[a] && v > o.lo[a] && v < o.hi[a] && !free.includes(a)
        ? [a]
        : [],
    );
    const end = (stop: StopReason) => ({ x, at, steps, stop, held });
    if (free.length === 0) return end('tolerance');
    if (converged && steps >= o.minSteps) return end('tolerance');
    if (steps === o.maxSteps) return end('cap');
    if (o.expired?.()) return end('deadline');
    // inside the tolerance one trial is enough: no damping can be expected to find more
    const accepted = await step(
      piece,
      A,
      g,
      free,
      converged ? 1 : MAX_REJECTED,
    );
    o.onStep?.(steps + 1, at);
    if (accepted) continue;
    if (converged) return end('tolerance');
    return end(o.expired?.() ? 'deadline' : 'stall');
  }
}
