// Fits belong to one filament set each: calibrating or resetting in one set never changes another set's status,
// optics or predictions (release plan v2, check 1).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as Sets from './sets';
import * as Cal from './calibration/store';
import { PRESETS, type FilamentSet } from './filaments';
import { cloneModel } from './lightmodel/model';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};
beforeEach(() => mem.clear());
afterEach(async () => {
  await Sets.resetSetupForTests();
});

const setA = (): FilamentSet =>
  JSON.parse(
    JSON.stringify({ ...PRESETS.find((p) => p.id === 'cmy')!, id: 'iso-a' }),
  );
/** shares cyan and magenta with A */
const setB = (): FilamentSet => {
  const a = setA();
  return { ...a, id: 'iso-b', name: 'B', filaments: a.filaments.slice(0, 2) };
};

/** a fit of the active set with recognisable numbers */
async function fit(k: number) {
  const m = cloneModel(Cal.currentModel());
  m.filaments.forEach((f, i) => {
    f.mut = [k + i, k + 1, k + 2];
    f.alb = [0.3 + k / 100, 0.5, 0.7];
  });
  m.rback = 0.1 + k / 100;
  await Sets.recordFit(m);
}
/** everything that reads A: status, composed model, and the stored fits */
const get = (id: string) => Sets.allSets().find((s) => s.id === id)!;
const view = (s: FilamentSet) => ({
  status: JSON.stringify(Sets.calibrationStatus(s)),
  model: JSON.stringify(Sets.composeModel(s)),
  family: Sets.setFamily(s).family,
});

describe('fits are per set', () => {
  it('calibrating B leaves A byte-identical and A again leaves B identical', async () => {
    await Sets.saveSet(setA());
    await fit(3);
    const A = view(Sets.activeSet());
    expect(Sets.calibrationStatus().every((f) => f.calibrated)).toBe(true);
    await Sets.saveSet(setB());
    // sharing filaments with A does not calibrate B
    expect(Sets.calibrationStatus().some((f) => f.calibrated)).toBe(false);
    await fit(40);
    expect(Sets.calibrationStatus().every((f) => f.calibrated)).toBe(true);
    expect(view(get('iso-a'))).toEqual(A);
    const B = view(Sets.activeSet());
    await Sets.selectSet('iso-a');
    await fit(70);
    expect(view(get('iso-a'))).not.toEqual(A);
    expect(view(get('iso-b'))).toEqual(B);
    expect(Sets.composeModel(get('iso-b')).filaments[0].mut[0]).toBe(40);
    expect(Sets.composeModel(get('iso-a')).filaments[0].mut[0]).toBe(70);
  }, 60_000);

  it('Reset in either set leaves the other untouched', async () => {
    await Sets.saveSet(setA());
    await fit(3);
    await Sets.saveSet(setB());
    await fit(40);
    const A = view(get('iso-a'));
    await Sets.resetActiveCalibration(); // B
    expect(Sets.calibrationStatus().some((f) => f.calibrated)).toBe(false);
    expect(view(get('iso-a'))).toEqual(A);
    // a new fit in A does not reach the reset B
    await Sets.selectSet('iso-a');
    await fit(3);
    expect(Sets.calibrationStatus(get('iso-b')).some((f) => f.calibrated)).toBe(
      false,
    );
    // B calibrated again, then Reset in A leaves B alone, also after a reload
    await Sets.selectSet('iso-b');
    await fit(40);
    const B = view(get('iso-b'));
    await Sets.selectSet('iso-a');
    await Sets.resetActiveCalibration(); // A
    expect(Sets.calibrationStatus().some((f) => f.calibrated)).toBe(false);
    expect(view(get('iso-b'))).toEqual(B);
    await Sets.restoreSetup();
    expect(view(get('iso-b'))).toEqual(B);
  }, 60_000);

  it('a fork or copy starts with the origin\u2019s fits; recalibrating either leaves the other byte-identical', async () => {
    await Sets.saveSet(setA());
    await fit(3);
    const origin = Sets.activeSet();
    const copy = await Sets.copySet(origin, 'copy');
    expect(Sets.calibrationStatus().every((f) => f.calibrated)).toBe(true);
    const A = view(get('iso-a'));
    await fit(40); // recalibrate the copy
    expect(view(get('iso-a'))).toEqual(A);
    const C = view(get(copy.id));
    expect(JSON.parse(C.model).filaments[0].mut[0]).toBe(40);
    await Sets.selectSet('iso-a');
    await fit(70);
    expect(view(get(copy.id))).toEqual(C);
  }, 60_000);

  it('a fit records its set and the identity of the calibration that produced it', async () => {
    await Sets.saveSet(setA());
    await fit(3);
    const lib = JSON.parse(mem.get('p3c-recolor.filament-library.v1')!);
    const e = Object.values(lib.sets['iso-a'].entries)[0] as {
      setId: string;
      identity: string;
    };
    expect(e.setId).toBe('iso-a');
    expect(e.identity).toBe(Sets.setIdentity(Sets.activeSet()));
    expect(lib.entries).toEqual({});
  }, 60_000);

  it('deleting a set removes its fits', async () => {
    await Sets.saveSet(setA());
    await fit(3);
    await Sets.deleteSet('iso-a');
    expect(
      JSON.parse(mem.get('p3c-recolor.filament-library.v1')!),
    ).not.toHaveProperty('sets.iso-a');
  }, 60_000);
});
