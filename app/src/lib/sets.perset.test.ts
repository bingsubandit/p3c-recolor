// Fits belong to filaments (Maia, Dec 21: calibrations match per filament), which replaced release plan v2 check 1
// (no set reads another set's fits). The invariant now: calibrating or resetting X changes exactly the sets that contain X;
// the newest fit of a filament wins, ties go to the set's own.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
beforeEach(() => {
  mem.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-01T00:00:00Z'));
});
afterEach(async () => {
  vi.useRealTimers();
  await Sets.resetSetupForTests();
});
/** later fits are newer: the newest fit of a filament wins */
const later = () => vi.setSystemTime(new Date(Date.now() + 60_000));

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

describe('a fit made in another set', () => {
  it('calibrates a set that holds the same filament, and a fit of its own replaces it', async () => {
    await Sets.saveSet(setA());
    await fit(3); // cyan mut 3, magenta 4, yellow 5
    await Sets.saveSet(setB());
    const B = Sets.activeSet();
    expect(Sets.composeModel(B).filaments.map((f) => f.mut[0])).toEqual([3, 4]);
    expect(Cal.currentModel().filaments.map((f) => f.mut[0])).toEqual([3, 4]);
    expect(Sets.calibrationStatus(B).map((f) => f.calibrated)).toEqual([
      true,
      true,
    ]);
    expect(Sets.setFamily(B).family).toBe('v1');
    // the other set holds the fit; B wrote nothing
    expect(
      Object.keys(JSON.parse(mem.get('p3c-recolor.filament-library.v1')!).sets),
    ).toEqual(['iso-a']);
    later();
    await fit(40);
    expect(Sets.composeModel(Sets.activeSet()).filaments[0].mut[0]).toBe(40);
  }, 60_000);

  it('without any other set’s fit the estimate is the hex and TD one', async () => {
    await Sets.saveSet(setB());
    expect(
      Sets.calibrationStatus(Sets.activeSet()).some((f) => f.calibrated),
    ).toBe(false);
    expect(Sets.composeModel(Sets.activeSet()).filaments[0].mut[0]).not.toBe(3);
  }, 60_000);
});

describe('fits follow the filament', () => {
  it('calibrating B changes A exactly where they share filaments, and the newest fit wins', async () => {
    await Sets.saveSet(setA());
    await fit(3);
    const A = JSON.parse(view(get('iso-a')).model);
    await Sets.saveSet(setB());
    later();
    await fit(40); // cyan and magenta of B
    const A2 = JSON.parse(view(get('iso-a')).model);
    expect(A2.filaments.map((f: { mut: number[] }) => f.mut[0])).toEqual([
      40,
      41,
      A.filaments[2].mut[0],
    ]);
    later();
    await Sets.selectSet('iso-a');
    await fit(70);
    expect(Sets.composeModel(get('iso-a')).filaments[0].mut[0]).toBe(70);
    // B reads A's newer fit of its filaments
    expect(Sets.composeModel(get('iso-b')).filaments[0].mut[0]).toBe(70);
  }, 60_000);

  it('Reset in B removes the fits of its filaments everywhere and names the other set', async () => {
    await Sets.saveSet(setA());
    await fit(3);
    await Sets.saveSet(setB());
    const others = await Sets.resetActiveCalibration();
    expect(others).toEqual([get('iso-a').name]);
    expect(Sets.calibrationStatus().some((f) => f.calibrated)).toBe(false);
    // A keeps the yellow only
    expect(
      Sets.calibrationStatus(get('iso-a')).map((f) => f.calibrated),
    ).toEqual([false, false, true]);
    await Sets.restoreSetup();
    expect(Sets.calibrationStatus().some((f) => f.calibrated)).toBe(false);
  }, 60_000);

  it('swapping a filament out of a set and back returns its calibration', async () => {
    await Sets.saveSet(setA());
    await fit(3);
    const a = Sets.activeSet();
    await Sets.saveSet({
      ...a,
      filaments: a.filaments.map((f, i) =>
        i === 0 ? { ...f, name: 'Another cyan' } : f,
      ),
    });
    expect(Sets.calibrationStatus().map((f) => f.calibrated)).toEqual([
      false,
      true,
      true,
    ]);
    await Sets.saveSet(a);
    expect(Sets.calibrationStatus().every((f) => f.calibrated)).toBe(true);
    expect(Sets.composeModel(Sets.activeSet()).filaments[0].mut[0]).toBe(3);
  }, 60_000);

  it('a fork or copy starts with the origin\u2019s fits; recalibrating the copy reaches the origin for the same filaments', async () => {
    await Sets.saveSet(setA());
    await fit(3);
    const origin = Sets.activeSet();
    const copy = await Sets.copySet(origin, 'copy');
    expect(Sets.calibrationStatus().every((f) => f.calibrated)).toBe(true);
    later();
    await fit(40); // recalibrate the copy
    expect(Sets.composeModel(get(copy.id)).filaments[0].mut[0]).toBe(40);
    expect(Sets.composeModel(get('iso-a')).filaments[0].mut[0]).toBe(40);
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

  it('deleting a set keeps its fits: they belong to the filaments', async () => {
    await Sets.saveSet(setA());
    await fit(3);
    await Sets.deleteSet('iso-a');
    expect(
      JSON.parse(mem.get('p3c-recolor.filament-library.v1')!),
    ).toHaveProperty('sets.iso-a');
    await Sets.saveSet(setA());
    expect(Sets.calibrationStatus().every((f) => f.calibrated)).toBe(true);
  }, 60_000);
});
