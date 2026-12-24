import { afterEach, describe, expect, it, vi } from 'vitest';
import { deltaE00, hexToLab, hexToLin, linToHex, linToLab } from './color';
import * as C from './corrections';
import {
  basePredictedLin,
  displayHex,
  fromDisplayLin,
  optimizeColor,
  predictedLin,
  previewHex,
  recipeKey,
} from './optimizer';

const R = { slots: [1, 3], ratios: [0.5, 0.5] };
const key = recipeKey(R);

afterEach(() => {
  C.clearAll();
  vi.unstubAllGlobals();
});

describe('corrections', () => {
  it('observed colour replaces the prediction at 90 deg and shifts all angles by the same Lab delta', () => {
    const before90 = predictedLin(R, 90),
      before50 = predictedLin(R, 20);
    expect(before90).toEqual(basePredictedLin(R, 90));
    C.setFromMeasurement(key, hexToLin('#3A8A55'));
    expect(C.isCorrected(key)).toBe(true);
    expect(
      deltaE00(linToLab(predictedLin(R, 90)), hexToLab('#3A8A55')),
    ).toBeLessThan(0.3);
    expect(previewHex(R)).toBe(linToHex(predictedLin(R, 90)));
    const l0 = linToLab(before90),
      l1 = linToLab(predictedLin(R, 90));
    const m0 = linToLab(before50),
      m1 = linToLab(predictedLin(R, 20));
    for (let i = 0; i < 3; i++)
      expect(m1[i] - m0[i]).toBeCloseTo(l1[i] - l0[i], 0);
    C.reset(key);
    expect(predictedLin(R, 90)).toEqual(before90);
  });
  it('optimizer compensates: the corrected recipe is avoided for the old target', () => {
    // model colours and observed colours as picked are on the shown scale
    const t = displayHex(R);
    expect(optimizeColor(t, { simplicityPenalty: 0 }).best.de).toBeLessThan(
      0.5,
    );
    C.setObserved(key, fromDisplayLin(hexToLin('#101010')));
    const alt = optimizeColor(t, { simplicityPenalty: 0 }).best;
    expect(recipeKey(alt.recipe)).not.toBe(key);
    // and the corrected recipe now matches its observed color
    expect(
      optimizeColor('#101010', { simplicityPenalty: 0 }).alternatives.some(
        (a) => recipeKey(a.recipe) === key,
      ),
    ).toBe(true);
  });
  it('nudges move Lab in the named direction', () => {
    const lin = hexToLin('#808080');
    const L = (x: typeof lin) => linToLab(x);
    expect(L(C.nudgeLin(lin, 'lighter'))[0]).toBeGreaterThan(L(lin)[0]);
    expect(L(C.nudgeLin(lin, 'darker'))[0]).toBeLessThan(L(lin)[0]);
    expect(L(C.nudgeLin(lin, 'warmer'))[2]).toBeGreaterThan(L(lin)[2]);
    expect(L(C.nudgeLin(lin, 'cooler'))[2]).toBeLessThan(L(lin)[2]);
    const c = hexToLin('#B04040');
    const ch = (x: typeof c) => Math.hypot(L(x)[1], L(x)[2]);
    expect(ch(C.nudgeLin(c, 'moreSaturated'))).toBeGreaterThan(ch(c));
    expect(ch(C.nudgeLin(c, 'lessSaturated'))).toBeLessThan(ch(c));
  });
  it('exports and imports JSON, ignoring unknown recipes', () => {
    C.setObservedHex(key, '#336699');
    const json = C.exportJSON();
    C.clearAll();
    expect(C.count()).toBe(0);
    const parsed = JSON.parse(json);
    parsed.observed['9+9@1.0000'] = { lin: [0, 0, 0] };
    expect(C.importJSON(JSON.stringify(parsed))).toBe(1);
    expect(C.isCorrected(key)).toBe(true);
    expect(() => C.importJSON('{"nope":1}')).toThrow();
  });
  it('persists to localStorage when present and works without it', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    C.setObservedHex(key, '#336699');
    // stored by material identity, not by slot numbers
    const saved = store.get(C.STORAGE_KEY)!;
    expect(saved).toContain('cyan'); // the filament key is normalised to lower case
    C.clearAll();
    expect(store.has(C.STORAGE_KEY)).toBe(false);
    store.set(C.STORAGE_KEY, saved);
    expect(C.loadPersisted()).toBe(1);
    expect(C.isCorrected(key)).toBe(true);
  });
  it('does not throw when localStorage is missing or throws', () => {
    vi.stubGlobal('localStorage', {
      getItem() {
        throw new Error('denied');
      },
      setItem() {
        throw new Error('denied');
      },
      removeItem() {
        throw new Error('denied');
      },
    });
    expect(() => C.setObservedHex(key, '#336699')).not.toThrow();
    expect(C.isCorrected(key)).toBe(true);
    expect(C.loadPersisted()).toBe(0);
    vi.stubGlobal('localStorage', undefined);
    expect(() => C.reset(key)).not.toThrow();
  });
});
