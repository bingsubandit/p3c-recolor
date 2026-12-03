import { describe, expect, it } from 'vitest';
import { clickTargets, layoutBoxes } from './layout';
import { cmykwPlan } from './synth';
import { wedgeBoxes, wedgeId } from './wedge';

const plan = cmykwPlan();

describe('wedge boxes', () => {
  const boxes = wedgeBoxes(plan);
  it('has a K and a W box for every group and tile', () => {
    expect(boxes).toHaveLength(4 * 5 * 2);
    expect(boxes.every((b) => b.stat === 'p30' && b.photo === 'T')).toBe(true);
  });
  it('sits 1.7-4.0 mm from the K|W edge, in the middle third of the tile, at the tile top', () => {
    const b = boxes.find(
      (q) => q.feature === 'wedgeW' && q.group === 1 && q.tile === 3,
    )!;
    const ys = b.corners3d.map((c) => c[1]);
    expect(Math.min(...ys)).toBeCloseTo(44 + 8 + 1.7);
    expect(Math.max(...ys)).toBeCloseTo(44 + 8 + 4);
    const xs = b.corners3d.map((c) => c[0]);
    expect(Math.min(...xs)).toBeCloseTo(88 + 3 * 8 + 8 / 3);
    expect(Math.max(...xs)).toBeCloseTo(88 + 3 * 8 + 16 / 3);
    expect(b.corners3d[0][2]).toBeCloseTo(1.2 + 0.8);
    const k = boxes.find(
      (q) => q.feature === 'wedgeK' && q.group === 1 && q.tile === 3,
    )!;
    expect(Math.max(...k.corners3d.map((c) => c[1]))).toBeCloseTo(44 + 8 - 1.7);
  });
  it("references are the bare tile's halves of the same group", () => {
    const b = boxes.find((q) => q.group === 2 && q.tile === 4)!;
    expect(b.refs).toEqual({ k: wedgeId('K', 2, 0), w: wedgeId('W', 2, 0) });
  });
  it('puts a second row in the reserved ladder area', () => {
    const p = {
      ...plan,
      wedge: [...plan.wedge, { slot: 6, x0: 48, row: 1, tiles: [0, 0.2] }],
    };
    const extra = wedgeBoxes(p).filter((b) => b.group === 4);
    expect(
      Math.min(...extra.flatMap((b) => b.corners3d.map((c) => c[1]))),
    ).toBeGreaterThan(64);
  });
});

describe('layout', () => {
  it('has 6 F boxes per unit plus 2 per pin, and the T boxes', () => {
    expect(layoutBoxes(plan, 'F')).toHaveLength(20 * 6 + 21 * 2);
    expect(layoutBoxes(plan, 'T')).toHaveLength(20 * 3 + 21 + 40);
  });
  it('gives unique ids', () => {
    for (const p of ['F', 'T'] as const) {
      const ids = layoutBoxes(plan, p).map((b) => b.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
  it('asks for 6 clicks in F and 10 in T, all in front of the camera scheme', () => {
    expect(clickTargets(plan, 'F')).toHaveLength(6);
    expect(clickTargets(plan, 'T')).toHaveLength(10);
  });
});
