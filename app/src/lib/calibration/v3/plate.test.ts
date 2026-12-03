import JSZip from 'jszip';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { check3mf, hasPython } from '../../../../tests/check3mf';
import {
  defaultTable,
  resetTable,
  setTable,
  type Table,
} from '../../optimizer';
import { calibrationLegendV3Markdown } from './legend';
import { partBounds } from './mesh';
import {
  GEOM,
  buildCalibrationPrintV3,
  checkTower,
  planCalibrationV3,
} from './plate';

interface RefPart {
  name: string;
  slot: number;
  kind: 'solid' | 'tower';
  min: number[];
  max: number[];
}
const ref = JSON.parse(
  readFileSync(
    new URL(
      '../../../../tests/fixtures/calplate_v3_parts.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as {
  towerXY: number[];
  parts: RefPart[];
  mixed: { slot: number; components: string; ratios: string }[];
};

const volume = (V: number[][], F: number[][]) => {
  let v = 0;
  for (const [a, b, c] of F) {
    const p = V[a],
      q = V[b],
      r = V[c];
    v +=
      p[0] * (q[1] * r[2] - q[2] * r[1]) -
      p[1] * (q[0] * r[2] - q[2] * r[0]) +
      p[2] * (q[0] * r[1] - q[1] * r[0]);
  }
  return v / 6;
};

describe('plate v3: CMYKW parity with calplate_v3_make.py', () => {
  const plan = planCalibrationV3();
  it('has the generator parts, in order, with matching extruder, kind and AABB', async () => {
    const { parts, model } = await buildCalibrationPrintV3(plan);
    expect(parts.length).toBe(140);
    expect(parts.length).toBe(ref.parts.length);
    // extruder after the slot map: read it back from the 3mf
    const zip = await JSZip.loadAsync(
      (await buildCalibrationPrintV3(plan)).bytes,
    );
    const ms = await zip
      .file('Metadata/model_settings.config')!
      .async('string');
    const ext = [
      ...ms.matchAll(
        /<part id="\d+"[\s\S]*?<metadata key="extruder" value="(\d+)"/g,
      ),
    ].map((m) => +m[1]);
    expect(ext.length).toBe(140);
    parts.forEach((p, i) => {
      const r = ref.parts[i];
      expect(p.name).toBe(r.name);
      expect(p.kind).toBe(r.kind);
      expect(ext[i], p.name).toBe(r.slot);
      const { lo, hi } = partBounds(p);
      for (let k = 0; k < 3; k++) {
        expect(lo[k], `${p.name} min ${k}`).toBeCloseTo(r.min[k], 3);
        expect(hi[k], `${p.name} max ${k}`).toBeCloseTo(r.max[k], 3);
      }
    });
    expect(model.usedExtruders.length).toBeGreaterThan(5);
  });

  it('writes mixed slots 6-20 with identical component and ratio strings', async () => {
    const { bytes } = await buildCalibrationPrintV3(plan);
    const zip = await JSZip.loadAsync(bytes);
    const ps = JSON.parse(
      await zip.file('Metadata/project_settings.config')!.async('string'),
    );
    expect(ref.mixed.length).toBe(15);
    for (const m of ref.mixed) {
      expect(ps.filament_is_mixed[m.slot - 1]).toBe('1');
      expect(ps.filament_mixed_components[m.slot - 1]).toBe(m.components);
      expect(ps.filament_mixed_sublayer_ratios[m.slot - 1]).toBe(m.ratios);
    }
    expect(ps.filament_colour.length).toBe(20);
  });

  it('writes the units in legend order with generator slots', () => {
    expect(plan.units.length).toBe(20);
    expect(plan.units[1].label).toBe('C95K5');
    expect(plan.units[1].slot).toBe(6);
    expect(plan.units[19].slot).toBe(20);
    expect(plan.units[9].slot).toBe(5);
    expect(plan.wedge.map((w) => w.slot)).toEqual([1, 2, 3, 5]);
    expect(plan.refTranslucent).toBe(false);
    expect([plan.wipeTower.x, plan.wipeTower.y]).toEqual(ref.towerXY);
  });
});

describe('plate v3: mesh validity', () => {
  it('every part is closed, outward and non-degenerate', async () => {
    const { parts } = await buildCalibrationPrintV3(planCalibrationV3());
    for (const p of parts) {
      expect(volume(p.V, p.F), p.name).toBeGreaterThan(0);
      const edges = new Map<string, number>();
      for (const [a, b, c] of p.F) {
        expect(new Set([a, b, c]).size, p.name).toBe(3);
        for (const [u, v] of [
          [a, b],
          [b, c],
          [c, a],
        ])
          edges.set(`${u},${v}`, (edges.get(`${u},${v}`) ?? 0) + 1);
      }
      for (const [e, n] of edges) {
        const [u, v] = e.split(',');
        expect(n, p.name).toBe(1);
        expect(edges.get(`${v},${u}`), p.name).toBe(1);
      }
    }
  });

  it.skipIf(!hasPython())(
    'tools/check_3mf.py passes on the export',
    async () => {
      const { bytes } = await buildCalibrationPrintV3(planCalibrationV3());
      expect(check3mf(bytes)).toContain('object');
      const two = await buildCalibrationPrintV3(
        planCalibrationV3([1, 2, 3, 4, 5], { skin: 0.84, only: [2] }),
      );
      check3mf(two.bytes);
    },
  );
});

describe('plate v3: 3mf content', () => {
  it('per-part tower settings on exactly the 20 towers; shell-20 on the rest; project overrides', async () => {
    const { bytes } = await buildCalibrationPrintV3(planCalibrationV3());
    const zip = await JSZip.loadAsync(bytes);
    const ms = await zip
      .file('Metadata/model_settings.config')!
      .async('string');
    const partsXml = [...ms.matchAll(/<part id="\d+"[\s\S]*?<\/part>/g)].map(
      (m) => m[0],
    );
    expect(partsXml.length).toBe(140);
    const towers = partsXml.filter((x) =>
      x.includes('key="wall_loops" value="3"'),
    );
    expect(towers.length).toBe(20);
    for (const t of towers) {
      expect(t).toContain('key="name" value="U');
      expect(t).toContain('key="sparse_infill_density" value="0%"');
      expect(t).toContain('key="top_shell_layers" value="5"');
    }
    const solid = partsXml.filter((x) => !x.includes('wall_loops'));
    expect(solid.length).toBe(120);
    for (const s of solid) {
      expect(s).toContain('key="top_shell_layers" value="20"');
      expect(s).toContain('key="bottom_shell_layers" value="20"');
    }
    const objectHead = ms.slice(ms.indexOf('<object'), ms.indexOf('<part '));
    expect(objectHead).toContain('key="layer_height" value="0.2"');
    expect(objectHead).toContain('key="sparse_infill_density" value="100%"');
    expect(objectHead).toContain('key="sparse_infill_pattern" value="zig-zag"');
    const ps = JSON.parse(
      await zip.file('Metadata/project_settings.config')!.async('string'),
    );
    expect(ps.enable_mixed_color_sublayer).toBe('1');
    expect(ps.enable_prime_tower).toBe('1');
    expect(ps.wipe_tower_x).toEqual(['98']);
    expect(ps.wipe_tower_y).toEqual(['120']);
    expect(zip.file('Metadata/slice_info.config')).not.toBeNull();
  });
});

describe('plate v3: generic sets', () => {
  it('CMY+W: no K mixes, K reference falls back to the darkest filament, translucent', () => {
    const plan = planCalibrationV3([1, 2, 3, 5]);
    expect(plan.refTranslucent).toBe(true);
    expect([1, 2, 3]).toContain(plan.refK);
    expect(plan.wedge.map((w) => w.slot)).not.toContain(plan.refK);
    for (const u of plan.units) expect(u.recipe.slots).not.toContain(4);
    expect(plan.units.length).toBeGreaterThan(5);
  });

  it('a 7-filament set truncates to the bed and the mixed-slot capacity', () => {
    const plan = planCalibrationV3([1, 2, 3, 4, 5, 6, 7], {
      roles: { dark: [4], white: 5 },
    });
    expect(plan.units.length).toBe(20);
    expect(plan.mixedCount).toBeLessThanOrEqual(24);
    expect(plan.wedge.length).toBe(6);
    expect(plan.wedge.some((w) => w.row === 1)).toBe(true);
    const narrow = planCalibrationV3([1, 2, 3, 4, 5, 6, 7], {
      roles: { dark: [4], white: 5 },
      bedX: 180,
    });
    expect(narrow.units.length).toBe(Math.floor((180 - 14.5) / 12));
  });

  it('a smaller table uses its own roles', () => {
    const t = JSON.parse(JSON.stringify(defaultTable)) as Table;
    setTable(t);
    try {
      expect(planCalibrationV3([1, 2, 3, 4, 5]).units.length).toBe(20);
    } finally {
      resetTable();
    }
  });

  it('only: [6] keeps only units containing slot 6 plus the reference solos', () => {
    const plan = planCalibrationV3([1, 2, 3, 4, 5, 6], {
      only: [6],
      roles: { dark: [4], white: 5 },
    });
    for (const u of plan.units) {
      const ok =
        u.recipe.slots.includes(6) ||
        (u.recipe.slots.length === 1 && [4, 5].includes(u.recipe.slots[0]));
      expect(ok, u.label).toBe(true);
    }
    expect(plan.units.some((u) => u.recipe.slots.includes(6))).toBe(true);
    expect(plan.only).toEqual([6]);
  });
});

describe('plate v3: skin fallback', () => {
  it('skin 0.84 steps the cores back by 0.84', async () => {
    const plan = planCalibrationV3(undefined, { skin: 0.84 });
    expect(plan.skin).toBe(0.84);
    const { parts } = await buildCalibrationPrintV3(plan);
    const core = partBounds(parts.find((p) => p.name === 'U01 C K core')!);
    const skin = partBounds(parts.find((p) => p.name === 'U01 C skin/K')!);
    expect(skin.hi[1] - skin.lo[1]).toBeCloseTo(0.84, 6);
    expect(core.lo[1]).toBeCloseTo(14, 6);
    // the right column of the core starts behind the skin: the stepped polygon has a vertex at y0 + 0.84
    const ys = parts
      .find((p) => p.name === 'U01 C K core')!
      .V.map((v) => +v[1].toFixed(3));
    expect(ys).toContain(14.84);
  });
});

describe('plate v3: prime tower check', () => {
  it('fails loudly on a collision', async () => {
    const plan = planCalibrationV3();
    const { parts } = await buildCalibrationPrintV3(plan);
    expect(() =>
      checkTower({ ...plan, wipeTower: { x: 50, y: 10 } }, parts),
    ).toThrow(/overlaps/);
    expect(() =>
      checkTower({ ...plan, wipeTower: { x: 220, y: 120 } }, parts),
    ).toThrow(/bed/);
    expect(GEOM.TOWER_SIZE).toBe(60);
  });
});

describe('plate v3: legend', () => {
  it('lists every unit with its x range and recipe, and the photo instructions', () => {
    const plan = planCalibrationV3();
    const md = calibrationLegendV3Markdown(plan);
    for (const u of plan.units) {
      expect(md).toContain(u.label);
      expect(md).toContain(
        `${u.x0.toFixed(1)} to ${(u.x0 + plan.geometry.uw).toFixed(1)}`,
      );
    }
    expect(md).toMatch(/RAW/);
    expect(md).toMatch(/white paper/);
    expect(md).toMatch(/Photo F/);
    expect(md).toMatch(/Photo T/);
    expect(md).toMatch(/enable_mixed_color_sublayer/);
    expect(md).toMatch(/20 top and bottom shell layers/);
  });
});
