// @vitest-environment jsdom
// U.23 step 2: a mix with a see-through filament is a hollow part, matched over white and drawn over a checker whose
// dark squares are the same part over the checker's dark tone. Every other mix is as before.
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { linToLab, type RGB } from '../../src/lib/color';
import { CHECKER_DARK_R } from '../../src/lib/checker';
import { bakeTable } from '../../src/lib/lightmodel/bake';
import { buildSetTable, type FilamentSet } from '../../src/lib/filaments';
import { refined90Table } from '../../src/lib/calibration/refine';
import { recipeKey, type Table } from '../../src/lib/optimizer';
import { Spool } from '../../src/ui/Spool';
import { SplitSwatch, Swatch } from '../../src/ui';

const set: FilamentSet = {
  id: 'mixed',
  name: 'mixed',
  filaments: [
    {
      slot: 1,
      name: 'Clear',
      hex: '#E4E7E5',
      transparency: { kind: 'clear' },
    },
    { slot: 2, name: 'Blue', hex: '#0066D9' },
  ],
};
const specs = [
  { comps: [0], ratios: [1] },
  { comps: [1], ratios: [1] },
  { comps: [0, 1], ratios: [0.5, 0.5] },
];
const lightness = (v: number[]) => linToLab(v as RGB)[0];

describe('see-through mixes in a baked table', () => {
  it('a clear recipe is over white and over dark, an opaque one in the same set is unchanged', async () => {
    const { table, model } = await buildSetTable(set, {
      photons: 1000,
      workers: 0,
      specs,
    });
    const plain = await bakeTable(model, {
      specs,
      photons: 1000,
      engine90: { photons: 1000 },
      seed: 7,
      workers: 0,
    });
    const [clear, blue, both] = table.recipes;
    expect(blue).toEqual(plain.recipes[1]);
    expect(blue.dark).toBeUndefined();
    expect(new Set(clear.lin.map(String)).size).toBe(1);
    const wall = table.angles_deg.indexOf(90);
    // over white a clear part lets the white through; the wall of an opaque-model part did not
    expect(lightness(clear.lin[wall])).toBeGreaterThan(85);
    expect(lightness(clear.lin[wall])).toBeGreaterThan(
      lightness(plain.recipes[0].lin[wall]) + 10,
    );
    expect(lightness(clear.dark!)).toBeLessThan(
      lightness(clear.lin[wall]) - 10,
    );
    // half opaque blue lets little through: the backing hardly shows
    expect(lightness(both.dark!)).toBeLessThan(lightness(both.lin[wall]) + 1);
    expect(CHECKER_DARK_R).toBeGreaterThan(0.1);
  });

  it('the calibration refinement leaves a see-through entry alone', () => {
    const entry = (c: number[], dark?: number[]) => ({
      c,
      r: [1],
      lin: [[0.5, 0.5, 0.5]],
      ...(dark ? { dark } : {}),
    });
    const t = {
      angles_deg: [90],
      recipes: [entry([1], [0.1, 0.1, 0.1]), entry([2])],
    } as unknown as Table;
    const values = new Map(
      t.recipes.map((r) => [
        recipeKey({ slots: r.c, ratios: r.r }),
        [0.2, 0.2, 0.2] as RGB,
      ]),
    );
    const out = refined90Table(t, values);
    expect(out.recipes[0]).toBe(t.recipes[0]);
    expect(out.recipes[1].lin[0]).toEqual([0.2, 0.2, 0.2]);
  });
});

describe('the see-through swatch', () => {
  it('says transparent, and only then', () => {
    render(
      <>
        <SplitSwatch model="#112233" print="#445566" printDark="#223344" />
        <Swatch color="#445566" dark="#223344" />
        <Spool hex="#445566" dark="#223344" ring="dashed" />
        <SplitSwatch model="#aaaaaa" print="#bbbbbb" />
      </>,
    );
    expect(
      screen.getByRole('img', {
        name: 'Will print #445566, transparent',
      }).className,
    ).toContain('ui-checker');
    expect(screen.getAllByRole('img', { name: 'transparent' })).toHaveLength(2);
    expect(
      screen.getByRole('img', { name: 'Will print #BBBBBB' }).className,
    ).not.toContain('ui-checker');
  });
});
