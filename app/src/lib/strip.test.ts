import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { assignmentFor } from './optimizer';
import {
  STRIP,
  TIER_STEP,
  buildStripFromPlan,
  buildStripMesh,
  planStrip,
  stripBoxes,
} from './strip';
import { load } from './threemf/load';
import { planSlots } from './threemf/export';
import { buildCalibrationPrint, planCalibration } from './calibration/print';
import { bedCenter } from './textured';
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
    expect(plan.rowLens).toEqual([13, 5]);
    expect(plan.width).toBe(
      12 * STRIP.pitch +
        STRIP.nubDiameter +
        STRIP.postWidth +
        STRIP.postGap +
        8,
    );
    expect(plan.nubs[1].x - plan.nubs[0].x).toBe(STRIP.pitch);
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
    expect(maxZ).toBeCloseTo(
      STRIP.baseThickness + STRIP.wallHeight + STRIP.coneHeight,
      5,
    ); // single row: no plinth
  });
  it('strip prints are solid and never flush purge into infill', async () => {
    for (const plan of [planStrip(asg(MIXES)), planCalibration()]) {
      const { bytes } = await buildStripFromPlan(plan);
      const zip = await JSZip.loadAsync(bytes);
      const ps = JSON.parse(
        await zip.file('Metadata/project_settings.config')!.async('string'),
      );
      expect(ps.flush_into_infill).toBe('0');
      expect(ps.flush_into_objects).toBe('0');
      expect(ps.flush_into_support).toBe('0');
      const ms = await zip
        .file('Metadata/model_settings.config')!
        .async('string');
      expect(ms).toContain('key="sparse_infill_density" value="100%"');
    }
  });
  it('exports a 3mf whose painted states are the slots, per nub', async () => {
    const list = asg(MIXES);
    const { bytes, plan, model } = await buildStripFromPlan(planStrip(list));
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
    expect([...nubStates.get(plan.nubs.length + 1)!]).toEqual([4]); // black base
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
  describe('geometry', () => {
    const many = Array.from({ length: 16 }, (_, i) =>
      rec([1, 3], [(i + 1) / 20, 1 - (i + 1) / 20]),
    );
    const plans = [planStrip(asg(MIXES)), planStrip(asg(many))];
    const overlap = (
      a: ReturnType<typeof stripBoxes>[number],
      b: ReturnType<typeof stripBoxes>[number],
    ) =>
      Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1e-6 &&
      Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 1e-6 &&
      Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 1e-6;

    it('nubs are round, at least 12 mm across with at least a 10 mm wall', () => {
      expect(STRIP.nubDiameter).toBeGreaterThanOrEqual(12);
      expect(STRIP.wallHeight).toBeGreaterThanOrEqual(10);
      expect(STRIP.segments).toBeGreaterThanOrEqual(64);
      expect(STRIP.coneHeight).toBe(STRIP.nubDiameter / 2); // 45 degree cone
    });
    it('no solids overlap and every nub is clear of its neighbours', () => {
      for (const p of plans) {
        const b = stripBoxes(p);
        for (let i = 0; i < b.length; i++)
          for (let j = i + 1; j < b.length; j++)
            expect(overlap(b[i], b[j])).toBe(false);
      }
    });
    it('back-row walls are entirely above the front-row tops, also seen from 10 degrees up', () => {
      const p = plans[1];
      const tan = Math.tan((10 * Math.PI) / 180);
      expect(p.rows).toBe(2);
      const front = p.nubs.filter((n) => n.row === 1);
      const back = p.nubs.filter((n) => n.row === 0);
      const frontTip = front[0].z0 + STRIP.wallHeight + STRIP.coneHeight;
      for (const b of back) {
        expect(b.z0 - front[0].z0).toBeCloseTo(TIER_STEP, 9);
        expect(b.z0).toBeGreaterThan(frontTip); // straight on: a gap
        // sight line from the lowest, nearest wall point to a camera 10 degrees up, over the front tip
        const r = STRIP.nubDiameter / 2;
        const rayZ = b.z0 + tan * (b.y - r - front[0].y);
        expect(rayZ).toBeGreaterThan(frontTip + 1);
      }
    });
    it('black base, plinth, backdrop and posts; fits the bed and the build height', () => {
      for (const p of plans) {
        const [cx, cy] = bedCenter();
        const m = buildStripMesh(p);
        const lo = [Infinity, Infinity, Infinity],
          hi = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < m.positions.length; i += 3)
          for (let k = 0; k < 3; k++) {
            lo[k] = Math.min(lo[k], m.positions[i + k]);
            hi[k] = Math.max(hi[k], m.positions[i + k]);
          }
        expect(lo[0]).toBeGreaterThan(0);
        expect(hi[0]).toBeLessThan(256);
        expect(lo[1]).toBeGreaterThan(0);
        expect(hi[1]).toBeLessThan(256);
        expect(hi[2]).toBeLessThan(260);
        expect((lo[0] + hi[0]) / 2).toBeCloseTo(cx, 3);
        expect((lo[1] + hi[1]) / 2).toBeCloseTo(cy, 3);
        expect(p.baseSlot).toBe(4);
        const boxes = stripBoxes(p);
        expect(boxes.filter((b) => b.kind === 'post')).toHaveLength(
          p.endMarkers === false ? 0 : p.rows,
        );
        // one black backdrop behind the back row, at least as tall as its cone tips
        const bd = boxes.filter((b) => b.kind === 'backdrop');
        expect(bd).toHaveLength(1);
        const back = p.nubs.filter((n) => n.row === 0);
        expect(bd[0].z1).toBeGreaterThanOrEqual(
          back[0].z0 + STRIP.wallHeight + STRIP.coneHeight,
        );
        expect(bd[0].y0).toBeGreaterThan(back[0].y + STRIP.nubDiameter / 2);
      }
    });
  });
});

describe('banded calibration plate export', () => {
  it('writes one object of parts with the right filament and shell settings on object and parts', async () => {
    const plan = planCalibration();
    const { bytes } = await buildCalibrationPrint(plan);
    const zip = await JSZip.loadAsync(bytes);
    const ms = await zip
      .file('Metadata/model_settings.config')!
      .async('string');
    const obj = /<object id="(\d+)">([\s\S]*?)<\/object>/.exec(ms)!;
    const head = obj[2].slice(0, obj[2].indexOf('<part '));
    expect(head).toContain('<metadata key="top_shell_layers" value="20"/>');
    expect(head).toContain('<metadata key="bottom_shell_layers" value="20"/>');
    const parts = [
      ...obj[2].matchAll(/<part id="(\d+)"[^>]*>([\s\S]*?)<\/part>/g),
    ].map((m) => ({
      name: /key="name" value="([^"]*)"/.exec(m[2])![1],
      ext: Number(/key="extruder" value="(\d+)"/.exec(m[2])![1]),
      top: /key="top_shell_layers" value="20"/.test(m[2]),
      bottom: /key="bottom_shell_layers" value="20"/.test(m[2]),
    }));
    // base plate, one plinth, backdrop, then K/W/colour parts (K nub: 1, W nub: 2, 22 interior: 3 each, x2 rows)
    expect(parts).toHaveLength(3 + 2 * (1 + 2 + 11 * 3));
    expect(parts.every((p) => p.top && p.bottom)).toBe(true);
    const by = (n: string) => parts.find((p) => p.name === n)!;
    expect(by('base plate').ext).toBe(4);
    expect(by('backdrop').ext).toBe(4);
    expect(by('nub 1').ext).toBe(4); // the K nub is all K
    expect(by('nub 13 K band').ext).toBe(4);
    expect(by('nub 13').ext).toBe(5); // white wall + cone over its K band
    const inner = plan.nubs[1];
    expect(by('nub 2 K band').ext).toBe(4);
    expect(by('nub 2 W band').ext).toBe(5);
    expect(by('nub 2 colour').ext).toBe(inner.slot);
    const mixed = plan.nubs.find((n) => n.slot > 5)!;
    expect(by(`nub ${mixed.index + 1} colour`).ext).toBe(mixed.slot);
    // components reference one mesh object per part
    const root = await zip.file('3D/3dmodel.model')!.async('string');
    expect((root.match(/<component /g) ?? []).length).toBe(parts.length);
    expect(root).not.toContain('paint_color');
    // object height: back row z0 26.5 + 18 wall + 6 cone
    const mesh = await zip.file('3D/Objects/object_1.model')!.async('string');
    const zs = [...mesh.matchAll(/ z="([^"]*)"/g)].map((m) => Number(m[1]));
    expect(Math.max(...zs)).toBeCloseTo(50.5, 3);
    expect(Math.min(...zs)).toBeCloseTo(0, 3);
  });
  it('the old plate design still exports one painted mesh', async () => {
    const { bytes } = await buildCalibrationPrint(
      planCalibration(undefined, { bands: false }),
    );
    const zip = await JSZip.loadAsync(bytes);
    const ms = await zip
      .file('Metadata/model_settings.config')!
      .async('string');
    expect(ms).not.toContain('top_shell_layers');
    expect((ms.match(/<part /g) ?? []).length).toBe(1);
    expect(
      await zip.file('3D/Objects/object_1.model')!.async('string'),
    ).toContain('paint_color');
  });
});

describe('piece layout', () => {
  it('legacy layout (no pieces) keeps one base: 13 nubs per row are 193 mm wide', () => {
    const plan = planCalibration();
    expect(plan.pieces).toBeUndefined();
    expect(plan.rowLens).toEqual([13, 13]);
    expect(plan.width).toBe(12 * 14 + 12 + 5 + 8);
  });

  it('maxPieceWidth 130 gives 8 nubs per row, 2 rows per piece, a piece at most 123 mm wide', () => {
    const interior = Array.from({ length: 19 }, (_, i) =>
      rec([1, 5], [(i + 1) / 20, 1 - (i + 1) / 20]),
    );
    const plan = planCalibration(undefined, { interior, maxPieceWidth: 130 });
    expect(plan.rowLens.every((n) => n <= 8)).toBe(true);
    expect(plan.pieces).toHaveLength(Math.ceil(plan.rows / 2));
    for (const pc of plan.pieces!) {
      const longest = Math.max(
        ...plan.rowLens.slice(pc.firstRow, pc.firstRow + pc.rows),
      );
      expect(pc.width).toBe((longest - 1) * 14 + 12 + 5 + 8);
      expect(pc.width).toBeLessThanOrEqual(7 * 14 + 12 + 5 + 8);
    }
    // every nub sits inside its piece
    for (const n of plan.nubs) {
      const pc = plan.pieces!.find(
        (p) => n.row >= p.firstRow && n.row < p.firstRow + p.rows,
      )!;
      expect(Math.abs(n.x - pc.cx)).toBeLessThan(pc.width / 2);
      expect(Math.abs(n.y - pc.cy)).toBeLessThan(pc.depth / 2);
    }
  });
});
