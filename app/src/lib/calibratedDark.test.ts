import { beforeAll, describe, expect, it, vi } from 'vitest';
import { installMemStorage } from '../../tests/helpers/memStorage';
import { darkHex, seeThroughRows, subscribeDark } from './calibratedDark';
import { hash53 } from './calibration/card';
import * as Cal from './calibration/store';
import { CHECKER_DARK_R } from './checker';
import { BUILTIN_SET, type FilamentSet } from './filaments';
import { bakeRecipes } from './lightmodel/bakeCore';
import { toDisplayHex } from './optimizer';
import * as Sets from './sets';

installMemStorage();

const [C, M, , , W] = BUILTIN_SET.filaments;
/** slot 1 tinted, slot 2 clear, slot 3 opaque */
const SET: FilamentSet = {
  id: 'see',
  name: 'see',
  filaments: [
    { ...C, td: 6, transparency: { kind: 'tinted' as const } },
    { ...M, td: 100, transparency: { kind: 'clear' as const } },
    W,
  ].map((f, i) => ({ ...f, slot: i + 1 })),
};
const solo = (slot: number) => ({ slots: [slot], ratios: [1] });

/** the derived colour, once it has arrived */
async function derived(recipe: { slots: number[]; ratios: number[] }) {
  if (!darkHex(recipe))
    await new Promise<void>((done) => {
      const off = subscribeDark(() => {
        off();
        done();
      });
    });
  return darkHex(recipe);
}

describe('over-dark colour of a calibrated table', () => {
  let saved = '';
  beforeAll(async () => {
    await Sets.saveSet(SET);
    // a calibrated table as the calibration dialog saved it: no `dark` column
    const table = Cal.currentTable();
    await Cal.applyCalibration({
      model: Sets.composeModel(Sets.activeSet()),
      table: {
        ...table,
        recipes: table.recipes.map(({ dark: _dark, ...r }) => r),
      },
      meta: { fittedAt: '2026-12-01T00:00:00.000Z' },
    });
    saved = (await Cal.storedText())!;
  });

  it('is derived for clear and tinted, not for opaque, and is the baked value', async () => {
    const stored = await Cal.loadStored();
    expect(stored!.table.recipes.some((r) => r.dark)).toBe(false);
    await Cal.applyCalibration(stored!, false);
    const before = hash53(JSON.stringify(Cal.currentTable()));
    expect(darkHex(solo(3))).toBeUndefined();
    const mix = { slots: [1, 3], ratios: [0.5, 0.5] };
    for (const r of [solo(1), solo(2), mix]) {
      const comps = r.slots.map((s) => s - 1);
      const [baked] = bakeRecipes(
        stored!.model,
        [{ comps, ratios: r.ratios }],
        {
          photons: 100,
          angles: [90],
          engine90: {},
          seeThrough: { comps: [0, 1], darkR: CHECKER_DARK_R },
        },
      );
      expect(await derived(r)).toBe(toDisplayHex(baked.dark as [0, 0, 0]));
    }
    // nothing was written: not the table in memory, not the saved record
    expect(hash53(JSON.stringify(Cal.currentTable()))).toBe(before);
    expect(await Cal.storedText()).toBe(saved);
  });

  it('gives the print summary a checker for the see-through filaments only', async () => {
    await derived(solo(1));
    await derived(solo(2));
    const rows = [1, 2, 3].map((head) => ({
      head,
      name: `f${head}`,
      hex: '#123456',
      grams: 1,
      share: 1 / 3,
    }));
    const out = seeThroughRows(rows, SET.filaments);
    expect(out.map((r) => !!r.dark)).toEqual([true, true, false]);
    expect(out[2]).toBe(rows[2]);
  });

  it('asks for no work twice', () => {
    const spy = vi.spyOn(globalThis, 'setTimeout');
    darkHex(solo(1));
    darkHex(solo(1));
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
