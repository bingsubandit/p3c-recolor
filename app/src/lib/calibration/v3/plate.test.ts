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
    expect(parts.length).toBe(118);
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
    expect(ext.length).toBe(118);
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

  it('writes mixed slots 6-18 with identical component and ratio strings', async () => {
    const { bytes } = await buildCalibrationPrintV3(plan);
    const zip = await JSZip.loadAsync(bytes);
    const ps = JSON.parse(
      await zip.file('Metadata/project_settings.config')!.async('string'),
    );
    expect(ref.mixed.length).toBe(13);
    for (const m of ref.mixed) {
      expect(ps.filament_is_mixed[m.slot - 1]).toBe('1');
      expect(ps.filament_mixed_components[m.slot - 1]).toBe(m.components);
      expect(ps.filament_mixed_sublayer_ratios[m.slot - 1]).toBe(m.ratios);
    }
    expect(ps.filament_colour.length).toBe(18);
  });

  it('writes the units in piece order with generator slots', () => {
    // geometry A': 16 recipes, 8 per piece: the references are the pins, so there are no bare W and K units
    expect(plan.units.length).toBe(16);
    expect(plan.units.map((u) => u.piece)).toEqual([
      ...Array(8).fill(0),
      ...Array(8).fill(1),
    ]);
    expect(plan.units[0].label).toBe('C');
    expect(plan.units[0].slot).toBe(1);
    expect(plan.units[1].label).toBe('C95K5');
    expect(plan.units[1].slot).toBe(6);
    expect(plan.units[15].slot).toBe(18);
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
      const out = check3mf(bytes);
      expect(out).toContain('object');
      // no piece is too long to photograph close up
      expect(out).not.toMatch(/WARNING/);
      const two = await buildCalibrationPrintV3(
        planCalibrationV3([1, 2, 3, 4, 5], { skin: 0.84, only: [2] }),
      );
      check3mf(two.bytes);
    },
  );
});

describe('plate v3: 3mf content', () => {
  it('per-part tower settings on exactly the 16 towers; shell-20 on the rest; project overrides', async () => {
    const { bytes } = await buildCalibrationPrintV3(planCalibrationV3());
    const zip = await JSZip.loadAsync(bytes);
    const ms = await zip
      .file('Metadata/model_settings.config')!
      .async('string');
    const partsXml = [...ms.matchAll(/<part id="\d+"[\s\S]*?<\/part>/g)].map(
      (m) => m[0],
    );
    expect(partsXml.length).toBe(118);
    const towers = partsXml.filter((x) =>
      x.includes('key="wall_loops" value="3"'),
    );
    expect(towers.length).toBe(16);
    for (const t of towers) {
      expect(t).toContain('key="name" value="U');
      expect(t).toContain('key="sparse_infill_density" value="0%"');
      expect(t).toContain('key="top_shell_layers" value="5"');
    }
    const solid = partsXml.filter((x) => !x.includes('wall_loops'));
    expect(solid.length).toBe(102);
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
    expect(ps.flush_into_infill).toBe('0');
    expect(ps.flush_into_objects).toBe('0');
    expect(ps.flush_into_support).toBe('0');
    expect(ms).toContain('key="sparse_infill_density" value="100%"');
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
    expect(plan.units.length).toBe(16);
    expect(plan.mixedCount).toBeLessThanOrEqual(24);
    expect(plan.wedge.length).toBe(6);
    expect(plan.wedge.some((w) => w.row === 1)).toBe(true);
    const narrow = planCalibrationV3([1, 2, 3, 4, 5, 6, 7], {
      roles: { dark: [4], white: 5 },
      bedX: 100,
    });
    // a narrow bed shortens the pieces: 5 units between 6 and 3 mm pins (80.7 mm) fit 92 mm, 6 (97.2 mm) do not
    expect(narrow.units.length).toBe(10);
    expect(
      narrow.pieces.filter((p) => p.kind === 'row').map((p) => p.units.length),
    ).toEqual([5, 5]);
  });

  it('a smaller table uses its own roles', () => {
    const t = JSON.parse(JSON.stringify(defaultTable)) as Table;
    setTable(t);
    try {
      expect(planCalibrationV3([1, 2, 3, 4, 5]).units.length).toBe(16);
    } finally {
      resetTable();
    }
  });

  it('only: [6] keeps only units containing slot 6 (the reference solos are the pins now)', () => {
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
    expect(skin.lo[1]).toBeCloseTo(14, 6);
    // the core starts behind the skin, over its whole width (no bare column)
    expect(core.lo[1]).toBeCloseTo(14.84, 6);
    expect(core.hi[0] - core.lo[0]).toBeCloseTo(5.25, 6);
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
    expect(md).toMatch(/No piece is longer than 130 mm/);
    expect(md).toMatch(/enable_mixed_color_sublayer/);
    expect(md).toMatch(/20 top and bottom shell layers/);
    expect(md).toMatch(/One front and one overhead photo per piece/);
    // white paper under the overhead photo too (docs/standing-rules.md, calibration photo protocol)
    expect(md).toMatch(
      /Lay each piece on white paper, with some paper visible around it/,
    );
  });
});

describe('plate v3: separate pieces', () => {
  const plan = planCalibrationV3();
  it('has two row pieces and the wedge strip, each at most 130 mm and apart', async () => {
    const { parts } = await buildCalibrationPrintV3(plan);
    expect(plan.pieces.map((p) => [p.id, p.kind, p.units.length])).toEqual([
      ['A', 'row', 8],
      ['B', 'row', 8],
      ['C', 'wedge', 0],
    ]);
    const o = plan.geometry.origin;
    for (const p of plan.pieces) {
      expect(p.base.x1 - p.base.x0).toBeLessThanOrEqual(130);
      expect(p.base.y1 - p.base.y0).toBeLessThanOrEqual(130);
    }
    // every part lies inside its piece's base footprint (plus the strip), and the pieces do not overlap
    const box = (p: (typeof plan.pieces)[number]) => ({
      x0: p.base.x0 + o.x,
      x1: p.base.x1 + o.x,
      y0: p.base.y0 + o.y,
      y1: p.base.y1 + o.y,
    });
    const bs = plan.pieces.map(box);
    for (let i = 0; i < bs.length; i++)
      for (let j = i + 1; j < bs.length; j++)
        expect(
          bs[i].x0 < bs[j].x1 &&
            bs[j].x0 < bs[i].x1 &&
            bs[i].y0 < bs[j].y1 &&
            bs[j].y0 < bs[i].y1,
        ).toBe(false);
    for (const part of parts) {
      const { lo, hi } = partBounds(part);
      const inside = bs.some(
        (b) =>
          lo[0] >= b.x0 - 1e-6 &&
          hi[0] <= b.x1 + 1e-6 &&
          lo[1] >= b.y0 - 1e-6 &&
          hi[1] <= b.y1 + 1e-6,
      );
      expect(inside, part.name).toBe(true);
    }
  });

  it('has no bare W or K unit (the pins are the references) and keeps the other 16 recipes in order', () => {
    for (const p of plan.pieces.filter((q) => q.kind === 'row')) {
      expect(p.units.length).toBe(8);
      for (const i of p.units) {
        const r = plan.units[i].recipe;
        expect(
          r.slots.length === 1 && [plan.refW, plan.refK].includes(r.slots[0]),
        ).toBe(false);
      }
    }
    const labels = plan.units.map((u) => u.label);
    // geometry A': design f (C80K20 replaced by Y30W70) without M95K5 and Y95K5
    expect(labels).toEqual([
      'C',
      'C95K5',
      'M',
      'M80K20',
      'Y',
      'Y80K20',
      'K10W90',
      'K40W60',
      'C40K10W50',
      'M40Y10W50',
      'C25Y25W50',
      'Y30W70',
      'M5W95',
      'C25M25Y50',
      'C20M60Y20',
      'C25M75',
    ]);
    expect(new Set(labels).size).toBe(16);
  });

  it('has 6 mm white and 3 mm black pins and each piece is at most 130 mm', () => {
    expect(plan.geometry.pinwW).toBe(6);
    expect(plan.geometry.pinwK).toBe(3);
    for (const p of plan.pieces.filter((q) => q.kind === 'row')) {
      expect(p.pinCount).toBe(9);
      // 8 units, 5 white and 4 black pins, 2 x 0.6 mm margin
      expect(p.base.x1 - p.base.x0).toBeCloseTo(
        8 * 10.5 + 5 * 6 + 4 * 3 + 1.2,
        6,
      );
      expect(p.base.x1 - p.base.x0).toBeCloseTo(127.2, 6);
    }
  });

  it('alternates black and white pins, flush with the unit fronts, with the unit profile', async () => {
    const { parts } = await buildCalibrationPrintV3(plan);
    const pins = parts.filter((p) => p.name.startsWith('Pin A'));
    expect(pins.map((p) => p.name.slice(-1))).toEqual(
      Array.from({ length: 9 }, (_, j) => (j % 2 === 0 ? 'W' : 'K')),
    );
    const u = plan.units[0];
    const oy = plan.geometry.origin.y;
    for (const p of pins) {
      const { lo, hi } = partBounds(p);
      expect(lo[1]).toBeCloseTo(u.y0 + oy, 6);
      expect(hi[1]).toBeCloseTo(u.y0 + oy + plan.geometry.ud, 6);
      expect(lo[2]).toBe(plan.geometry.zK0);
      expect(hi[2]).toBe(plan.geometry.zTop);
      expect(hi[0] - lo[0]).toBeCloseTo(
        p.name.endsWith('W') ? plan.geometry.pinwW : plan.geometry.pinwK,
        6,
      );
    }
  });

  it('puts the K half of every unit next to the black pin', async () => {
    const { parts } = await buildCalibrationPrintV3(plan);
    const unit = plan.units[0]; // left pin 0 (W), right pin 1 (K): the K half is on the right
    const kcore = partBounds(parts.find((p) => p.name === 'U01 C K core')!);
    expect(kcore.lo[0]).toBeCloseTo(
      unit.x0 + plan.geometry.origin.x + plan.geometry.uw / 2,
      6,
    );
    const unit2 = plan.units[1]; // left pin 1 (K): K half on the left
    const k2 = partBounds(parts.find((p) => p.name === 'U02 C95K5 K core')!);
    expect(k2.lo[0]).toBeCloseTo(unit2.x0 + plan.geometry.origin.x, 6);
  });

  it('the pairs layout puts a K and a W pin in every gap', () => {
    // a 3 mm K and a 6 mm W pin per gap (9 mm): 8 units would be 156 mm, so the planner fits 6 units per piece
    const pairs = planCalibrationV3(undefined, { pinLayout: 'pairs' });
    expect(pairs.pieces[0].units.length).toBe(6);
    expect(pairs.pieces[0].pinCount).toBe(14);
    expect(pairs.geometry.pitch).toBeCloseTo(10.5 + 9, 9);
    const rowL = 6 * pairs.geometry.pitch + 9;
    expect(rowL).toBeCloseTo(126, 6);
    expect(
      pairs.pieces[0].base.x1 - pairs.pieces[0].base.x0,
    ).toBeLessThanOrEqual(130);
  });
});
