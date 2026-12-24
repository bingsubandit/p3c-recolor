/**
 * The vitest timeout of a synchronous fit test, in ms: the slowest run measured (seconds, on the dev box or a CI
 * runner) times `RUNNER_SPREAD`. The tests cannot be interrupted, so a timeout only reports a test far outside
 * what was measured; timing is never a pass/fail assertion (docs/testing.md).
 */

/** A shared runner can be this much slower than the dev box (docs/testing.md). */
export const RUNNER_SPREAD = 2;

export const fitTimeoutMs = (slowestMeasuredS: number): number =>
  Math.ceil(slowestMeasuredS * RUNNER_SPREAD * 1000);
