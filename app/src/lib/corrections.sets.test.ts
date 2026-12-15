// Release plan 0C: a colour correction recorded for one filament set never reaches another set.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUILTIN_SET, type FilamentSet } from './filaments';
import { hexToLin } from './color';
import * as C from './corrections';
import { predictedLin, previewHex, recipeKey } from './optimizer';
import * as Sets from './sets';
import { KEYS } from './state/storage';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};

const R = { slots: [1, 3], ratios: [0.5, 0.5] };
const key = recipeKey(R);
const GREEN = '#22aa44';
const isGreenish = (hex: string) => {
  const [r, g] = [1, 3].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return g > r;
};
// a set whose cyan and yellow slots are red: base prediction of 1+3 is red
const redSet = (): FilamentSet => ({
  id: 'red',
  name: 'Reds',
  filaments: BUILTIN_SET.filaments.map((f, i) =>
    i === 0 || i === 2
      ? { ...f, hex: '#cc2222', name: `Red ${i}`, brand: 'Redco' }
      : { ...f },
  ),
});
// the built-in materials with slots 1 and 3 swapped (Yellow in slot 1, Cyan in slot 3)
const swappedSet = (): FilamentSet => {
  const [c, m, y, ...rest] = BUILTIN_SET.filaments;
  const fs = [y, m, c, ...rest].map((f, i) => ({ ...f, slot: i + 1 }));
  return { id: 'swapped', name: 'Swapped', filaments: fs };
};
// same slot count and slot 1 different, cyan gone
const otherSet = (): FilamentSet => ({
  id: 'other',
  name: 'Other',
  filaments: BUILTIN_SET.filaments.map((f, i) =>
    i === 0 ? { ...f, hex: '#884400', name: 'Brown' } : { ...f },
  ),
});

beforeEach(async () => {
  mem.clear();
  await Sets.resetSetupForTests();
  C.loadPersisted();
});
afterEach(async () => {
  C.clearAll();
  mem.clear();
  await Sets.resetSetupForTests();
});

describe('corrections belong to a filament set', () => {
  it('A green at 50/50, B stays red (also after a reload), A restores green', async () => {
    const baseA = previewHex(R);
    C.setObservedHex(key, GREEN);
    expect(previewHex(R)).not.toBe(baseA);
    await Sets.saveSet(redSet());
    const baseB = previewHex(R);
    expect(isGreenish(baseB)).toBe(false);
    expect(C.isCorrected(key)).toBe(false);
    expect(C.count()).toBe(0);
    // reload: storage -> memory, while B is active
    C.loadPersisted();
    expect(previewHex(R)).toBe(baseB);
    expect(C.isCorrected(key)).toBe(false);
    await Sets.selectSet('cmykw');
    expect(C.isCorrected(key)).toBe(true);
    expect(C.count()).toBe(1);
    expect(previewHex(R)).not.toBe(baseA);
    expect(
      predictedLin(R, 90).map((x, i) => Math.abs(x - hexToLin(GREEN)[i])),
    ).toEqual(expect.arrayContaining([expect.any(Number)]));
  });
  it('B has its own correction for the same slots and ratios', async () => {
    C.setObservedHex(key, GREEN);
    await Sets.saveSet(redSet());
    C.setObservedHex(key, '#101010');
    expect(C.count()).toBe(1);
    await Sets.selectSet('cmykw');
    expect(C.count()).toBe(1);
    expect(C.getObserved(key)).toEqual(hexToLin(GREEN).map((x) => x));
  });
  it('reordered slots keep the correction; other materials in the same slot do not', async () => {
    const a = { slots: [1, 3], ratios: [0.25, 0.75] }; // 25% Cyan, 75% Yellow
    C.setObservedHex(recipeKey(a), GREEN);
    await Sets.saveSet(swappedSet());
    // the same materials: Yellow is now slot 1 (75%), Cyan slot 3 (25%)
    const b = { slots: [1, 3], ratios: [0.75, 0.25] };
    expect(C.isCorrected(recipeKey(b))).toBe(true);
    expect(C.isCorrected(recipeKey(a))).toBe(false);
    await Sets.saveSet(otherSet());
    expect(C.isCorrected(recipeKey(a))).toBe(false);
    expect(C.isCorrected(recipeKey(b))).toBe(false);
    expect(C.count()).toBe(0);
  });
  it('a mismatched import never lands on a set without those materials', async () => {
    C.setObservedHex(key, GREEN);
    const text = C.exportJSON();
    await Sets.saveSet(redSet());
    const base = previewHex(R);
    expect(C.importJSON(text)).toBe(0);
    expect(C.lastImportSkipped()).toBe(1);
    expect(previewHex(R)).toBe(base);
    // a file made on a set with reordered slots maps by material
    await Sets.selectSet('cmykw');
    C.clearAll();
    await Sets.saveSet(swappedSet());
    C.setObservedHex(recipeKey({ slots: [1, 3], ratios: [0.75, 0.25] }), GREEN);
    const swapped = C.exportJSON();
    await Sets.selectSet('cmykw');
    expect(C.importJSON(swapped)).toBe(1);
    expect(
      C.isCorrected(recipeKey({ slots: [1, 3], ratios: [0.25, 0.75] })),
    ).toBe(true);
  });
  it('a measurement that arrives after the set changed is refused', async () => {
    const target = C.captureTarget();
    await Sets.saveSet(redSet());
    expect(C.setFromMeasurement(key, hexToLin(GREEN), target)).toBe(false);
    expect(C.count()).toBe(0);
    await Sets.selectSet('cmykw');
    expect(C.count()).toBe(0);
    // a target taken now and used now is accepted
    expect(C.setFromMeasurement(key, hexToLin(GREEN), C.captureTarget())).toBe(
      true,
    );
    expect(C.count()).toBe(1);
  });
  it('legacy slot-keyed corrections are put on hold, then attached or discarded on request', async () => {
    mem.set(
      KEYS.corrections,
      JSON.stringify({
        app: 'p3c-recolor',
        version: 1,
        observed: { [key]: { hex: GREEN, lin: hexToLin(GREEN) } },
      }),
    );
    expect(C.loadPersisted()).toBe(0);
    expect(C.count()).toBe(0);
    expect(C.quarantineCount()).toBe(1);
    expect(mem.has(KEYS.corrections)).toBe(false);
    expect(mem.has(KEYS.correctionsQuarantine)).toBe(true);
    await Sets.saveSet(redSet());
    expect(C.isCorrected(key)).toBe(false);
    // held across a reload
    C.loadPersisted();
    expect(C.quarantineCount()).toBe(1);
    expect(C.attachQuarantine()).toBe(1);
    expect(C.isCorrected(key)).toBe(true);
    expect(C.quarantineCount()).toBe(0);
    expect(mem.has(KEYS.correctionsQuarantine)).toBe(false);
    await Sets.selectSet('cmykw');
    expect(C.isCorrected(key)).toBe(false);
    mem.set(
      KEYS.corrections,
      JSON.stringify({ observed: { [key]: { lin: hexToLin(GREEN) } } }),
    );
    C.loadPersisted();
    C.discardQuarantine();
    expect(C.quarantineCount()).toBe(0);
    expect(mem.has(KEYS.correctionsQuarantine)).toBe(false);
  });
});
