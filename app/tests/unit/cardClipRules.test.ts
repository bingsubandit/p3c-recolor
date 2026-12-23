// The decision rules of the second clipped-solid test on made-up runs, each on both sides of its limit
// (project/research/card-clip-second-test-2026-12.md).
import { describe, expect, it } from 'vitest';
import {
  analyse,
  collect,
  tq,
  type Arm,
  type Run,
} from '../../sims/lib/cardClipRules';

const colours = [['a'], ['b'], ['c'], ['d'], ['e']];
const arm = (rms: number): Arm => ({
  rms,
  withReleased: rms,
  withoutReleased: rms,
  solid: [rms],
  solidClipped: [rms],
  seconds: 1,
});
const N = 200;
/** run i: a current error spread over 4 to 8, the released one `change(i)` away; the last 5 are unaffected */
const made = (change: (i: number) => number, identical = true): Run[] =>
  Array.from({ length: N + 5 }, (_, i) => {
    const e = 4 + (4 * ((i * 37) % N)) / N;
    const affected = i < N;
    const r = affected ? e + change(i) : e;
    return {
      run: i,
      cls: i % 5,
      affected,
      released: affected ? [[2, 2]] : [],
      current: arm(e),
      releasedArm: arm(r),
      identical: affected ? false : identical,
      ...(affected
        ? {
            lmCurrent: arm(e),
            lmReleased: arm(r),
            floor002: arm(e),
            readingClipped: [1],
          }
        : {}),
    };
  });
/** noise of zero mean in every class */
const wobble = (i: number) => (Math.floor(i / 5) % 2 ? 0.05 : -0.05);
const rules = (runs: Run[]) => analyse(runs, colours).rules;

describe('card clip rules', () => {
  it('uses one-sided Student t quantiles', () => {
    expect(tq(0.975, 1e6)).toBeCloseTo(1.96, 2);
    expect(tq(0.95, 19)).toBeCloseTo(1.729, 2);
  });
  it('passes all four on a clear improvement', () => {
    const r = analyse(
      made((i) => -0.3 + wobble(i)),
      colours,
    );
    expect(r.pass).toBe(true);
    expect(r.reported.affected).toBe(N);
    expect(r.reported.worse).toBe(0);
  });
  it('rule 1: fails when the mean does not fall below 0', () => {
    expect(rules(made(wobble)).primary.pass).toBe(false);
    expect(rules(made((i) => -0.05 + wobble(i))).primary.pass).toBe(true);
  });
  it('rule 2: fails when the 90th percentile rises by more than the margin', () => {
    expect(rules(made(() => 0.1)).tail.pass).toBe(true);
    expect(rules(made(() => 0.2)).tail.pass).toBe(false);
  });
  it('rule 3: fails when one class is proven worse, not on noise', () => {
    const one =
      (by: number) =>
      (i: number) =>
        (i % 5 === 2 ? by : -0.3) + wobble(i);
    expect(rules(made(one(0))).classes.pass).toBe(true);
    expect(rules(made(one(0.2))).classes.pass).toBe(false);
  });
  it('rule 4: fails on one unaffected run with different optics', () => {
    expect(rules(made(() => -0.3, true)).unaffected.pass).toBe(true);
    expect(rules(made(() => -0.3, false)).unaffected.pass).toBe(false);
  });
  it('fails on a failed run', () => {
    const runs = made((i) => -0.3 + wobble(i));
    runs[0] = { run: 0, cls: 0, affected: false, failed: 'x' };
    expect(analyse(runs, colours).pass).toBe(false);
  });
  it('collects up to the n-th affected run and asks for no run beyond', () => {
    const asked: number[] = [];
    const runs = made(() => 0);
    const c = collect((i) => {
      asked.push(i);
      return runs[i];
    }, 10);
    expect(c.runs.length).toBe(10);
    expect(Math.max(...asked)).toBe(9);
    expect(collect((i) => (i === 3 ? undefined : runs[i]), 10).missing).toBe(3);
  });
});
