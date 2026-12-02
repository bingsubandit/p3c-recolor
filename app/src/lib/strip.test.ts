import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { assignmentFor } from './optimizer';
import {
  STRIP,
  buildStrip,
  buildStripMesh,
  planStrip,
  stripLegendMarkdown,
} from './strip';
import { load } from './threemf/load';
import { planSlots } from './threemf/export';
import type { ColorAssignment, Recipe } from './types';

const rec = (slots: number[], ratios: number[]): Recipe => ({ slots, ratios });
const asg = (list: Recipe[]): ColorAssignment[] =>
  list.map((r, i) => assignmentFor(i + 1, r));
const MIXES = [
  rec([1, 3], [0.5, 0.5]),
  rec([2], [1]),
  rec([1, 2, 3], [0.4, 0.3, 0.3]),
  rec([1, 3], [0.5, 0.5]),
  rec([3, 5], [0.7, 0.3]),
];

function volume(m: { positions: Float32Array }): number {
  let v = 0;
  const p = m.positions;
  for (let i = 0; i < p.length; i += 9) {
    v +=
      (p[i] * (p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7]) -
        p[i + 1] * (p[i + 3] * p[i + 8] - p[i + 5] * p[i + 6]) +
        p[i + 2] * (p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6])) /
      6;
  }
  return v;
}

describe('strip', () => {
  it('has one nub per distinct recipe plus white and black references', () => {
    const plan = planStrip(asg(MIXES));
    expect(plan.nubs).toHaveLength(4 + 2);
    expect(plan.nubs.at(-2)!.recipe.slots).toEqual([5]);
    expect(plan.nubs.at(-1)!.recipe.slots).toEqual([4]);
    expect(plan.nubs[0].usedBy).toEqual([1, 4]);
    expect(plan.nubs.map((n) => n.slot)).toEqual([6, 2, 7, 8, 5, 4]);
  });
  it('wraps after 13 nubs and fits the base around them', () => {
    const many = Array.from({ length: 16 }, (_, i) =>
      rec([1, 3], [(i + 1) / 20, 1 - (i + 1) / 20]),
    );
    const plan = planStrip(asg(many));
    expect(plan.nubs).toHaveLength(18);
    expect(plan.cols).toBe(13);
    expect(plan.rows).toBe(2);
    expect(plan.nubs[13].row).toBe(1);
    expect(plan.nubs[13].col).toBe(0);
    expect(plan.width).toBe(12 * STRIP.pitch + 8 + 6);
    expect(plan.nubs[0].x).toBeCloseTo(-6 * 11);
    expect(plan.nubs[0].y).toBeGreaterThan(plan.nubs[13].y);
  });
  it('mesh is a closed, outward-oriented, bed-centered solid', () => {
    const plan = planStrip(asg(MIXES));
    const m = buildStripMesh(plan, [100, 50]);
    expect(volume(m)).toBeGreaterThan(0);
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    for (let i = 0; i < m.positions.length; i += 3) {
      minX = Math.min(minX, m.positions[i]);
      maxX = Math.max(maxX, m.positions[i]);
      minZ = Math.min(minZ, m.positions[i + 2]);
      maxZ = Math.max(maxZ, m.positions[i + 2]);
    }
    expect((minX + maxX) / 2).toBeCloseTo(100, 3);
    expect(maxX - minX).toBeCloseTo(plan.width, 3);
    expect(minZ).toBe(0);
    expect(maxZ).toBe(7);
  });
  it('exports a 3mf whose painted states are the slots, per nub', async () => {
    const list = asg(MIXES);
    const { bytes, plan, model } = await buildStrip(list);
    const re = await load(bytes);
    expect(re.states.length).toBe(model.states.length);
    const nubStates = new Map<number, Set<number>>();
    // nub k owns the triangles with model state k+1
    model.states.forEach((s, i) => {
      if (!nubStates.has(s)) nubStates.set(s, new Set());
      nubStates.get(s)!.add(re.states[i]);
    });
    plan.nubs.forEach((n) =>
      expect([...nubStates.get(n.index + 1)!]).toEqual([n.slot]),
    );
    expect([...nubStates.get(plan.nubs.length + 1)!]).toEqual([5]); // white base
    // same slot layout the model export would use
    expect(planSlots(list).map.get(1)).toBe(plan.nubs[0].slot);
    expect(planSlots(list).map.get(3)).toBe(plan.nubs[2].slot);
    const zip = await JSZip.loadAsync(bytes);
    const s = JSON.parse(
      await zip.file('Metadata/project_settings.config')!.async('string'),
    );
    expect(s.filament_colour).toHaveLength(5 + 3);
    expect(s.filament_mixed_components[5]).toBe('1,3');
  });
  it('legend lists nubs in order with recipe, hex and Lab', () => {
    const md = stripLegendMarkdown(planStrip(asg(MIXES)), 'x');
    expect(md).toContain('White reference');
    expect(md.split('\n').filter((l) => /^\| \d+ \|/.test(l))).toHaveLength(6);
    expect(md).toMatch(/#[0-9A-F]{6}/);
  });
});
