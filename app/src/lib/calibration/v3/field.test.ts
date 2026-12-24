import { describe, expect, it } from 'vitest';
import {
  chooseField,
  fitOrder,
  refSigma,
  shapeAt,
  type FieldObs,
} from './field';

/** Windows of n pins on a log-quadratic field with two groups (T photo): pinTop (0) and pinRoofT (1). */
function obsT(
  n: number,
  a: number,
  b: number,
  noise = 0,
  bad?: { pin: number; dy: number },
): FieldObs[] {
  const out: FieldObs[] = [];
  for (let k = 0; k < n; k++) {
    const u = n === 1 ? 0 : -1 + (2 * k) / (n - 1);
    for (const g of [0, 1])
      out.push({
        y:
          Math.log(g ? 0.2 : 0.3) +
          a * u +
          b * u * u +
          noise * Math.sin(7 * k + 3 * g) +
          (bad && bad.pin === k ? bad.dy : 0),
        u,
        z: 0,
        group: g,
        pin: k,
        wall: false,
      });
  }
  return out;
}

describe('field fit', () => {
  it('recovers a log-quadratic field and the group scales exactly without noise', () => {
    const f = fitOrder(obsT(6, 0.2, -0.15), 'quad', 2)!;
    expect(f.shape[0]).toBeCloseTo(0.2, 6);
    expect(f.shape[1]).toBeCloseTo(-0.15, 6);
    expect(Math.exp(f.scale[0])).toBeCloseTo(0.3, 6);
    expect(Math.exp(f.scale[1])).toBeCloseTo(0.2, 6);
    expect(shapeAt(f, 0.5, 0, false)).toBeCloseTo(0.2 * 0.5 - 0.15 * 0.25, 6);
  });

  it('Huber weights keep one glared pin from moving the field', () => {
    const f = fitOrder(obsT(7, 0.1, 0, 0.002, { pin: 3, dy: 0.2 }), 'lin', 2)!;
    expect(f.shape[0]).toBeCloseTo(0.1, 1);
    const w = f.weights;
    expect(Math.min(...w)).toBeLessThan(0.3);
  });

  it('picks the order by leave-one-pin-out: quadratic for a bent field, lower for a straight one', () => {
    const bent = chooseField(obsT(7, 0.1, 0.25, 0.001), 'T', 2)!;
    expect(bent.fit.order).toBe('quad');
    const straight = chooseField(obsT(7, 0.2, 0, 0.001), 'T', 2)!;
    expect(['const', 'lin']).toContain(straight.fit.order);
    expect(straight.loo).toBeLessThan(0.01);
  });

  it('with only 3 white pins uses a linear field and a sigma of at least 2%', () => {
    const c = chooseField(obsT(3, 0.1, 0), 'T', 2)!;
    expect(c.fit.order).toBe('lin');
    expect(c.loo).toBeGreaterThanOrEqual(0.02);
  });

  it('the reference sigma is a leverage share of the LOO error', () => {
    expect(refSigma(0.02, 4, 5)).toBeLessThan(0.02);
    expect(refSigma(0.02, 4, 5)).toBeGreaterThan(0.004);
  });

  it('the F field has a z term on walls only and a separate roof scale', () => {
    const obs: FieldObs[] = [];
    for (let k = 0; k < 6; k++) {
      const u = -1 + (2 * k) / 5;
      for (const [g, z, wall] of [
        [0, 3, true],
        [0, 7, true],
        [1, 11, false],
      ] as const)
        obs.push({
          y: Math.log(g ? 0.15 : 0.3) + 0.1 * u + (wall ? 0.02 * z : 0),
          u,
          z,
          group: g,
          pin: k,
          wall,
        });
    }
    const f = fitOrder(obs, 'linZ', 2)!;
    expect(f.shape[1]).toBeCloseTo(0.02, 6);
    expect(Math.exp(f.scale[1])).toBeCloseTo(0.15, 6);
  });
});
