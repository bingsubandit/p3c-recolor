import { describe, expect, it } from 'vitest';
import { BASE_CELLS, clickTargets, layoutBoxes } from './layout';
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
    expect(Math.min(...ys)).toBeCloseTo(64 + 8 + 1.7);
    expect(Math.max(...ys)).toBeCloseTo(64 + 8 + 4);
    const xs = b.corners3d.map((c) => c[0]);
    expect(Math.min(...xs)).toBeCloseTo(98 + 3 * 6 + 6 / 3);
    expect(Math.max(...xs)).toBeCloseTo(98 + 3 * 6 + 12 / 3);
    expect(b.corners3d[0][2]).toBeCloseTo(1.2 + 0.8);
    const k = boxes.find(
      (q) => q.feature === 'wedgeK' && q.group === 1 && q.tile === 3,
    )!;
    expect(Math.max(...k.corners3d.map((c) => c[1]))).toBeCloseTo(64 + 8 - 1.7);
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
    ).toBeGreaterThan(84);
  });
});

describe('layout', () => {
  it('has 4 F boxes per unit and 3 per pin, and the T boxes (2 per unit, 2 per pin, the wedge)', () => {
    expect(layoutBoxes(plan, 'F')).toHaveLength(16 * 4 + 18 * 3);
    // plus BASE_CELLS black-base windows on each row piece
    expect(layoutBoxes(plan, 'T')).toHaveLength(
      16 * 2 + 18 * 2 + 40 + 2 * BASE_CELLS,
    );
  });
  it('splits the boxes by piece: the wedge boxes only on the strip piece', () => {
    expect(layoutBoxes(plan, 'F', undefined, 0)).toHaveLength(8 * 4 + 9 * 3);
    expect(layoutBoxes(plan, 'F', undefined, 2)).toHaveLength(0);
    expect(layoutBoxes(plan, 'T', undefined, 1)).toHaveLength(
      8 * 2 + 9 * 2 + BASE_CELLS,
    );
    expect(layoutBoxes(plan, 'T', undefined, 2)).toHaveLength(40);
    for (const b of layoutBoxes(plan, 'F', undefined, 1))
      expect(b.piece).toBe(1);
  });
  it('gives unique ids', () => {
    for (const p of ['F', 'T'] as const) {
      const ids = layoutBoxes(plan, p).map((b) => b.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
  it('asks for 6 clicks per photo of a piece', () => {
    for (const piece of [0, 1]) {
      expect(clickTargets(plan, 'F', piece)).toHaveLength(6);
      expect(clickTargets(plan, 'T', piece)).toHaveLength(6);
    }
    expect(clickTargets(plan, 'T', 2)).toHaveLength(6);
    // piece B stands behind piece A
    expect(clickTargets(plan, 'F', 1)[0][1]).toBeGreaterThan(
      clickTargets(plan, 'F', 0)[0][1],
    );
  });
});
