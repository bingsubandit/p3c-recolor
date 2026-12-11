import { describe, expect, it } from 'vitest';
import { orientLens, unwarpPoint, warpPoint, type LensWarp } from './lens';

const lens: LensWarp = {
  kind: 'rectilinear',
  planes: [{ kr: [1.01, -0.08, 0.02, 0], kt: [0.003, -0.002] }],
  cx: 310,
  cy: 190,
  m: 400,
};

describe('lens warp', () => {
  it('is the identity for kr0 = 1 and no other terms', () => {
    const id: LensWarp = {
      ...lens,
      planes: [{ kr: [1, 0, 0, 0], kt: [0, 0] }],
    };
    expect(warpPoint(id, 12.5, 99)).toEqual({ x: 12.5, y: 99 });
  });

  it('unwarp inverts warp', () => {
    for (const [x, y] of [
      [10, 10],
      [300, 200],
      [600, 370],
    ]) {
      const w = warpPoint(lens, x, y);
      const u = unwarpPoint(lens, w.x, w.y);
      expect(u.x).toBeCloseTo(x, 6);
      expect(u.y).toBeCloseTo(y, 6);
    }
  });

  it('an oriented lens equals the sensor-frame warp seen through the rotation', () => {
    // 6: the upright image is the decode turned clockwise; (x, y) -> (h - y, x) with h = 380
    const o = orientLens(lens, 6, 620, 380);
    const w = warpPoint(lens, 100, 50);
    const a = warpPoint(o, 380 - 50, 100);
    expect(a.x).toBeCloseTo(380 - w.y, 9);
    expect(a.y).toBeCloseTo(w.x, 9);
  });
});
