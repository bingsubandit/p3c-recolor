import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DOT_KINDS,
  colourWord,
  devSteps,
  stepsMatch,
} from '../../src/lib/devSteps';
import { devPlate, SCHEMATICS, type DevManifest } from '../../src/lib/devTasks';
import { drawSolids } from '../../src/lib/devScene';

const here = dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(
  readFileSync(
    join(here, '..', '..', '..', 'data', 'dev-marking', 'tasks.json'),
    'utf8',
  ),
) as DevManifest;
// the tops task has its own example (devTops.test.ts), a synthetic render, not the solids of the other plates
const tasks = manifest.tasks.filter((t) => !t.staged && t.plate !== 'TOPS');

describe('dev step examples: one single source of truth with the scorer', () => {
  it.each(tasks.map((t) => [t.id, t] as const))('%s', (_id, t) => {
    const plate = devPlate(t);
    const slot = plate.slots.find((s) => s.key === t.slot)!;
    const worlds = [...(plate.targets(slot) ?? []), ...plate.checks(slot)];
    const ex = devSteps(
      t.plate as Exclude<typeof t.plate, 'TOPS'>,
      plate,
      slot,
      SCHEMATICS[t.schematic].orient,
    );
    expect(ex, 'the task has an example').not.toBeNull();
    // the steps ARE the corners of the scorer's list, in its order
    expect(stepsMatch(ex!, worlds)).toBe(true);
    expect(ex!.nFit).toBe(plate.targets(slot)?.length);
    for (const [i, s] of ex!.steps.entries()) {
      // each point is a real corner of the part it says it is on
      const part = ex!.solids.find((x) => x.id === s.part);
      expect(part, `step ${i + 1}: part ${s.part}`).toBeTruthy();
      expect(
        part!.verts.some((v) =>
          v.every((c, k) => Math.abs(c - s.world[k]) < 1e-6),
        ),
        `step ${i + 1} (${s.text}) is a corner of ${s.part}`,
      ).toBe(true);
      // a base-plate dot is on a base solid, a unit dot on a unit, a pin dot on a pin (or a reference block)
      const kind = part!.kind;
      if (s.kind === 'base') expect(['base', 'strip']).toContain(kind);
      if (s.kind === 'pin') expect(kind).toBe('pin');
      if (s.kind === 'unit') expect(kind).toBe('unit');
      if (s.kind === 'ridge') expect(['pin', 'unit']).toContain(kind);
      // plain words: the part first, no internal names, no bare "corner 3"
      expect(s.text).toMatch(/^[A-Z]/);
      expect(s.text.slice(0, 70)).toMatch(
        /base|pin|unit|tile|strip|block|cube|column/i,
      );
      expect(s.text).not.toMatch(/z\s*=|F_LABELS|\bcorner \d|\bstep \d|\bz\b/i);
    }
    expect(Object.keys(DOT_KINDS)).toEqual(
      expect.arrayContaining([...new Set(ex!.steps.map((s) => s.kind))]),
    );
  });

  it('the part names say which one: pins and units are counted from the left and named by colour', () => {
    const t = tasks.find((x) => x.slot === 'B_T')!;
    const plate = devPlate(t);
    const slot = plate.slots.find((s) => s.key === t.slot)!;
    const ex = devSteps('A', plate, slot, 'x-up')!;
    expect(ex.steps[2].text).toMatch(/^White pin 1 of 9, at the left end/);
    expect(ex.steps[4].text).toMatch(/^White pin 7 of 9/);
    const f = tasks.find((x) => x.slot === 'A_F')!;
    const pf = devPlate(f);
    const exf = devSteps(
      'A',
      pf,
      pf.slots.find((s) => s.key === 'A_F')!,
      'normal',
    )!;
    expect(exf.steps[0].text).toMatch(
      /^First coloured unit from the left \(cyan\)/,
    );
    expect(exf.steps[4].text).toMatch(/ridge/);
  });

  it('the drawing projects the corner of a part where the part is drawn (all dots inside the bounds)', () => {
    const t = tasks.find((x) => x.slot === 'A_F')!;
    const plate = devPlate(t);
    const slot = plate.slots.find((s) => s.key === t.slot)!;
    const ex = devSteps('A', plate, slot, 'normal')!;
    const dr = drawSolids(ex.solids, ex.view, 320);
    for (const s of ex.steps) {
      const p = dr.project(s.world);
      expect(p.x).toBeGreaterThanOrEqual(dr.bounds.x0 - 1e-6);
      expect(p.x).toBeLessThanOrEqual(dr.bounds.x1 + 1e-6);
      expect(p.y).toBeGreaterThanOrEqual(dr.bounds.y0 - 1e-6);
      expect(p.y).toBeLessThanOrEqual(dr.bounds.y1 + 1e-6);
    }
    // seen from the front, the ridge of a unit is higher on the screen than the foot of the same unit
    const foot = dr.project(ex.steps[0].world),
      ridge = dr.project(ex.steps[4].world);
    expect(ridge.y).toBeLessThan(foot.y);
    // and the right-hand units are drawn to the right of the left-hand ones
    expect(dr.project(ex.steps[2].world).x).toBeGreaterThan(foot.x);
  });

  it('colour words', () => {
    expect(colourWord('#808080')).toBe('gray');
    expect(colourWord('#1ba5dd')).toBe('cyan');
    expect(colourWord('#f1f1ec')).toBe('white');
  });
});
