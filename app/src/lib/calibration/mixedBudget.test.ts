// The calibration plate stays within Bambu Studio's mixed-slot limit.
import { afterEach, describe, expect, it } from 'vitest';
import { PRESETS, type FilamentSet } from '../filaments';
import * as Sets from '../sets';
import { CALIBRATION_MAX_MIXED_SLOTS } from '../printers/slots';
import { planCalibration } from './print';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};
afterEach(async () => {
  await Sets.resetSetupForTests();
});

const preset = (id: string): FilamentSet =>
  JSON.parse(JSON.stringify(PRESETS.find((p) => p.id === id)!));
const distinctMixed = (p: ReturnType<typeof planCalibration>) =>
  new Set(p.nubs.filter((n) => n.recipe.slots.length > 1).map((n) => n.key));

describe('mixed slot budget of the calibration plan', () => {
  it('cmykw-extra: at most 24 distinct mixes, slots consistent, counts reported', async () => {
    await Sets.saveSet(preset('cmykw-extra'));
    for (const bands of [true, false]) {
      const p = planCalibration(undefined, { bands });
      expect(distinctMixed(p).size).toBeLessThanOrEqual(
        CALIBRATION_MAX_MIXED_SLOTS,
      );
      expect(p.mixedBudget).toEqual({
        wanted: 39,
        kept: CALIBRATION_MAX_MIXED_SLOTS,
        limit: CALIBRATION_MAX_MIXED_SLOTS,
      });
      const physical = 5;
      const mixedSlots = p.nubs
        .filter((n) => n.recipe.slots.length > 1)
        .map((n) => n.slot);
      expect(Math.max(...mixedSlots)).toBeLessThanOrEqual(
        physical + CALIBRATION_MAX_MIXED_SLOTS + 1, // + the base plate slot is solo, so none
      );
      expect(Math.max(...p.nubs.map((n) => n.slot))).toBe(
        physical + distinctMixed(p).size,
      );
      // every solo is still on the plate
      for (const s of [1, 2, 3, 6, 7])
        expect(p.nubs.some((n) => n.recipe.slots.join() === String(s))).toBe(
          true,
        );
    }
  });
  it('CMYKW (19 mixes) and a 4-filament set are not capped', async () => {
    const p = planCalibration(); // the built-in CMYKW set
    expect(distinctMixed(p).size).toBe(19);
    expect(p.mixedBudget).toBeUndefined();
    await Sets.saveSet(preset('rgbw'));
    expect(planCalibration().mixedBudget).toBeUndefined();
  });
  it('a set of more filaments than Bambu Studio takes is refused', async () => {
    const big: FilamentSet = {
      id: 'huge',
      name: 'huge',
      filaments: Array.from({ length: 33 }, (_, i) => ({
        slot: i + 1,
        name: 'F' + i,
        hex: '#' + (i * 7).toString(16).padStart(2, '0').repeat(3),
      })),
    };
    await Sets.saveSet(big);
    expect(Sets.setupProblems().join(' ')).toMatch(/at most 32 filaments/);
  });
});
