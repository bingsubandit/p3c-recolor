import { describe, expect, it } from 'vitest';
import {
  FIT,
  estimatePrint,
  layerCount,
  layerSlots,
  lineSpacing,
  processOf,
  sliceGeometry,
  switchesOf,
  type LayerFilaments,
} from './printEstimate';
import { PAINT_SLICES, paintCode, sliceOfNormal } from './topFaceRule';
import type { Recipe } from './types';

/** Closed box w x d x h with outward triangles; `colour(face)` gives the extruder of each of the 6 faces. */
function box(
  w: number,
  d: number,
  h: number,
  colour: (face: number) => number,
) {
  const v = [
    [0, 0, 0],
    [w, 0, 0],
    [w, d, 0],
    [0, d, 0],
    [0, 0, h],
    [w, 0, h],
    [w, d, h],
    [0, d, h],
  ];
  // faces: bottom, top, front (y=0), right (x=w), back (y=d), left (x=0)
  const faces = [
    [
      [0, 2, 1],
      [0, 3, 2],
    ],
    [
      [4, 5, 6],
      [4, 6, 7],
    ],
    [
      [0, 1, 5],
      [0, 5, 4],
    ],
    [
      [1, 2, 6],
      [1, 6, 5],
    ],
    [
      [2, 3, 7],
      [2, 7, 6],
    ],
    [
      [3, 0, 4],
      [3, 4, 7],
    ],
  ];
  const pos: number[] = [];
  const states: number[] = [];
  faces.forEach((f, i) =>
    f.forEach((t) => {
      t.forEach((k) => pos.push(...v[k]));
      states.push(colour(i));
    }),
  );
  return { positions: new Float32Array(pos), states };
}

const P = processOf({});
const solid = (s: number): Recipe => ({ slots: [s], ratios: [1] });

describe('processOf', () => {
  it('reads the template settings and object overrides', () => {
    const p = processOf(
      { layer_height: '0.16', wall_loops: '4', sparse_infill_density: '15%' },
      { sparse_infill_density: '100%', top_shell_layers: '20' },
    );
    expect(p.layerHeight).toBe(0.16);
    expect(p.wallLoops).toBe(4);
    expect(p.infillDensity).toBe(1);
    expect(p.topLayers).toBe(20);
  });
  it('falls back to the 0.20mm CMYK defaults', () => {
    expect(P).toMatchObject({
      layerHeight: 0.2,
      wallLoops: 3,
      infillDensity: 0.05,
      topLayers: 5,
      bottomLayers: 3,
    });
  });
});

describe('geometry', () => {
  it('a line of width w at height h has spacing w - h (1 - pi/4)', () => {
    expect(lineSpacing(0.42, 0.2)).toBeCloseTo(
      0.42 - 0.2 * (1 - Math.PI / 4),
      10,
    );
  });
  it('counts layers from the height', () => {
    expect(layerCount(0, 10, P)).toBe(50);
    expect(layerCount(0, 0.1, P)).toBe(1);
    expect(layerCount(0, 0, P)).toBe(0);
  });
  it('slices a box: area, outline per colour, colour changes on the outline', () => {
    const m = box(20, 20, 10, (f) => (f === 5 ? 1 : 2));
    const g = sliceGeometry(m.positions, m.states, 1, P);
    expect(g.layers).toBe(50);
    expect(g.area[10]).toBeCloseTo(400, 6);
    expect(g.perimeter.get(1)![10]).toBeCloseTo(20, 6);
    expect(g.perimeter.get(2)![10]).toBeCloseTo(60, 6);
    // the left face meets the front and the back face: two colour changes
    expect(g.junctions.get(1 * 65536 + 2)![10]).toBe(2);
    // the top face (colour 2) colours the layers under it
    expect(g.present.get(2)![49]).toBe(1);
    expect(g.present.get(1)![49]).toBe(1);
  });
  it('a single colour has no colour changes', () => {
    const m = box(10, 10, 4, () => 1);
    expect(sliceGeometry(m.positions, m.states, 1, P).junctions.size).toBe(0);
  });
});

const lf = (slots: number[], first = slots, last = slots): LayerFilaments => ({
  slots,
  first,
  last,
});

describe('painted tops', () => {
  it('counts a roof the export paints, over all the layers it spans', () => {
    // a 60 degree slope, 10 mm high: steeper than 30 degrees, still below the wall band
    const y = 10 / Math.tan(Math.PI / 3);
    const positions = new Float32Array([0, 0, 0, 10, 0, 0, 10, y, 10]);
    const slice = sliceOfNormal(0.5, 1);
    expect(slice).toBeLessThan(PAINT_SLICES);
    const g = sliceGeometry(positions, [1], 1, P, [paintCode(slice)]);
    const [top] = [...g.tops.values()];
    expect(top.layers.every((v) => v === 1)).toBe(true);
  });
});

describe('switchesOf', () => {
  it('one filament: no change at all', () => {
    expect(switchesOf([lf([2]), lf([2]), lf([2])]).total).toBe(0);
  });
  it('free order: a layer starts with the filament the last one ended with', () => {
    const r = switchesOf(Array.from({ length: 10 }, () => lf([1, 2, 3])));
    expect(r.total).toBe(20); // 2 changes in each layer, none between layers
    expect([...r.perLayer]).toEqual(Array(10).fill(2));
  });
  it('mixed components print bottom to top: every layer pays the change back to its first filament', () => {
    const l = lf([1, 2, 3, 4, 5], [1], [5]);
    const r = switchesOf(Array.from({ length: 10 }, () => l));
    expect(r.perLayer[0]).toBe(4);
    expect(r.perLayer[1]).toBe(5);
    expect(r.total).toBe(4 + 9 * 5);
  });
  it('picks the cheapest order over the layers (which filament ends a layer)', () => {
    // solid 1 is free, 2 and 3 are the components of one mix (2 then 3): ending in 1 lets the next layer start in 1
    const l = lf([1, 2, 3], [1, 2], [1, 3]);
    const r = switchesOf([l, l, l, l]);
    expect(r.total).toBeLessThan(4 * 3);
    expect(r.total).toBeGreaterThanOrEqual(4 * 2);
  });
  it('layers without filaments are skipped and counts per filament add up', () => {
    const r = switchesOf([lf([1, 2]), lf([]), lf([1, 2])]);
    expect(r.perLayer[1]).toBe(0);
    let into = 0;
    r.into.forEach((v) => (into += v));
    expect(into).toBe(r.total);
  });
});

describe('layerSlots', () => {
  it('lists the components of the mixes that show in each layer', () => {
    const m = box(10, 10, 2, (f) => (f === 3 ? 2 : 1));
    const g = sliceGeometry(m.positions, m.states, 1, P);
    const l = layerSlots(g, {
      1: solid(4),
      2: { slots: [1, 3], ratios: [0.5, 0.5] },
    });
    expect(l[0].slots).toEqual([1, 3, 4]);
    // 1 sits below 3 in the mix, so it cannot end a layer and 3 cannot start one
    expect(l[0].first).toEqual([1, 4]);
    expect(l[0].last).toEqual([3, 4]);
  });
});

describe('estimatePrint', () => {
  const m = box(20, 20, 20, () => 1);
  const run = (recipes: Record<number, Recipe>) =>
    estimatePrint({
      positions: m.positions,
      states: m.states,
      fallback: 1,
      recipes,
      process: P,
    });
  it('weights the grams per filament by the mix ratios and sums them', () => {
    const e = run({ 1: { slots: [1, 5], ratios: [0.25, 0.75] } });
    expect(e.layers).toBe(100);
    expect(e.filaments.map((f) => f.slot)).toEqual([1, 5]);
    expect(
      e.filaments[1].modelGrams / e.filaments[0].modelGrams,
    ).toBeGreaterThan(2.5);
    expect(e.grams).toBeCloseTo(
      e.filaments[0].grams + e.filaments[1].grams,
      10,
    );
  });
  it('a solid 20 mm cube: walls and shells match the hand calculation', () => {
    const e = run({ 1: solid(1) });
    // 100 layers: walls 80 mm of 1.19 mm, 5 top and 3 bottom solid layers of the 17.6 mm square inside, 5 % infill
    const wall =
      100 * 80 * (lineSpacing(0.42, 0.2) + 2 * lineSpacing(0.45, 0.2)) * 0.2;
    expect(e.volumes.wall).toBeCloseTo(wall, 0);
    const inner =
      20 * 20 - 80 * (lineSpacing(0.42, 0.2) + 2 * lineSpacing(0.45, 0.2));
    expect(e.volumes.solid).toBeCloseTo(8 * inner * 0.2, 0);
    expect(e.volumes.infill).toBeCloseTo(0.05 * 92 * inner * 0.2, 0);
    expect(e.switches.total).toBe(0);
    expect(e.wasteGrams).toBe(0);
  });
  it('a change costs time and filament; the first layer takes the start G-code time', () => {
    const one = run({ 1: solid(1) });
    const two = estimatePrint({
      positions: m.positions,
      states: m.states.map((_, i) => (i % 2 ? 2 : 1)),
      fallback: 1,
      recipes: { 1: solid(1), 2: solid(3) },
      process: P,
    });
    expect(two.switches.total).toBeGreaterThan(0);
    expect(two.seconds).toBeGreaterThan(one.seconds);
    expect(two.wasteGrams).toBeCloseTo(
      (two.switches.total * FIT.wasteMm3 * 1.24) / 1000,
      6,
    );
    expect(one.seconds).toBeGreaterThan(FIT.prepareSeconds);
  });
  it('an empty model has no layers', () => {
    const e = estimatePrint({
      positions: new Float32Array(0),
      states: [],
      fallback: 1,
      recipes: {},
      process: P,
    });
    expect(e.layers).toBe(0);
    expect(e.grams).toBe(0);
  });
});
