import { describe, expect, it } from 'vitest';
import type { Lab } from '../color';
import {
  axisInterval,
  buildHull,
  hpminde,
  inHull,
  neutralJumpBound,
} from './diagnostics';

// bicone about the neutral axis: black and white vertices on the axis, a ring of chroma 40 at L = 50
const ring = (c: number): Lab[] =>
  Array.from({ length: 12 }, (_, i) => [
    50,
    c * Math.cos((i * Math.PI) / 6),
    c * Math.sin((i * Math.PI) / 6),
  ]);
const bicone: Lab[] = [[0, 0, 0], [100, 0, 0], ...ring(40)];

describe('hull diagnostics', () => {
  const h = buildHull(bicone);
  it('inside and outside points', () => {
    expect(inHull(h, [50, 0, 0])).toBe(true);
    expect(inHull(h, [50, 30, 0])).toBe(true);
    expect(inHull(h, [50, 60, 0])).toBe(false);
    expect(inHull(h, [101, 0, 0])).toBe(false);
  });
  it('axis interval is the black to white segment', () => {
    const [lo, hi] = axisInterval(h);
    expect(lo).toBeCloseTo(0, 6);
    expect(hi).toBeCloseTo(100, 6);
  });
  it('HPMINDE keeps in-hull targets and projects an outside target in its hue plane', () => {
    expect(hpminde(h, [50, 10, 0], 0)).toEqual([50, 10, 0]);
    const p = hpminde(h, [50, 60, 0], 0);
    expect(p[0]).toBeCloseTo(50, 1);
    expect(p[1]).toBeCloseTo(40, 1);
    expect(Math.abs(p[2])).toBeLessThan(1e-9);
  });
  it('neutral jump is 0 when the axis ends at hull vertices', () => {
    expect(neutralJumpBound(h, { lStep: 10, hStep: 30 }).bound).toBeLessThan(
      1e-2,
    );
  });
  it('neutral jump is positive when the white point is off the axis', () => {
    const off = buildHull([[0, 0, 0], [100, 4, 0], ...ring(40)]);
    expect(
      neutralJumpBound(off, { lStep: 10, hStep: 30 }).bound,
    ).toBeGreaterThan(0.5);
  });
});
