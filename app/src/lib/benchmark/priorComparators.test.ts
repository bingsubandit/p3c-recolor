import { describe, expect, it } from 'vitest';
import { hexToLab } from '../color';
import {
  BUILTIN_SET,
  modelFromSet,
  muPrior,
  muPriorAt,
  type FilamentSet,
} from '../filaments';
import { priorComparatorArms } from './arms';
import { tdFromHexRegression, withRegressedTd } from './tdRegression';

const TMAX = [0.02, 0.1, 0.3, 0.6, 0.9, 1];
const LSTAR = [0, 5, 12, 20, 25, 30, 35, 50, 80, 100];
const TD = [undefined, 0, 0.2, 1, 3.5, 8, 30, 200];

describe('muPrior opt-in options (P4)', () => {
  it('the default output is bit-identical to an explicit darkFloor: true, over a grid including TD undefined', () => {
    for (const t of TMAX)
      for (const l of LSTAR)
        for (const td of TD) {
          const d = muPriorAt(t, l, td);
          expect(Object.is(d, muPriorAt(t, l, td, {}))).toBe(true);
          expect(Object.is(d, muPriorAt(t, l, td, { darkFloor: true }))).toBe(
            true,
          );
        }
  });

  it('darkFloor: false changes the value only below the fade-out of the floor, and never raises it', () => {
    let changed = 0;
    for (const t of TMAX)
      for (const l of LSTAR)
        for (const td of TD) {
          const d = muPriorAt(t, l, td);
          const n = muPriorAt(t, l, td, { darkFloor: false });
          expect(n).toBeLessThanOrEqual(d);
          if (l >= 40) expect(Object.is(n, d)).toBe(true);
          if (n !== d) changed++;
        }
    expect(changed).toBeGreaterThan(0);
  });

  it('muPrior passes the options through', () => {
    const black = BUILTIN_SET.filaments.find((f) => hexToLab(f.hex)[0] < 20)!;
    expect(muPrior(black.hex, black.td, { darkFloor: false })).toBeLessThan(
      muPrior(black.hex, black.td),
    );
  });

  it('modelFromSet is bit-identical by default and with prior: { darkFloor: true }; the nofloor model differs only for dark filaments', () => {
    const o = { photons: 300 };
    const a = modelFromSet(BUILTIN_SET, o);
    const b = modelFromSet(BUILTIN_SET, {
      ...o,
      prior: { darkFloor: true },
    });
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    const c = modelFromSet(BUILTIN_SET, {
      ...o,
      prior: { darkFloor: false },
    });
    BUILTIN_SET.filaments.forEach((f, i) => {
      const same =
        JSON.stringify(c.filaments[i]) === JSON.stringify(a.filaments[i]);
      if (hexToLab(f.hex)[0] >= 40) expect(same).toBe(true);
    });
  });
});

describe('prior comparator arms (P4, reported only)', () => {
  it('the regression is exp(-1.01 + 0.021 L* + 0.013 C*)', () => {
    const [l, a, b] = hexToLab('#808080');
    expect(tdFromHexRegression('#808080')).toBeCloseTo(
      Math.exp(-1.01 + 0.021 * l + 0.013 * Math.hypot(a, b)),
      12,
    );
  });

  it('the transform leaves filaments with a published TD untouched and fills the others', () => {
    const set: FilamentSet = {
      ...BUILTIN_SET,
      filaments: [
        { ...BUILTIN_SET.filaments[0], td: 2.5 },
        { ...BUILTIN_SET.filaments[1], td: undefined },
        { ...BUILTIN_SET.filaments[2], td: 0 },
      ],
    };
    const out = withRegressedTd(set);
    expect(out.filaments[0]).toBe(set.filaments[0]);
    expect(out.filaments[1].td).toBe(tdFromHexRegression(set.filaments[1].hex));
    expect(out.filaments[2].td).toBe(tdFromHexRegression(set.filaments[2].hex));
    expect(set.filaments[1].td).toBeUndefined();
  });

  it('two arms, family comparator, with the declared ids', () => {
    const arms = priorComparatorArms(BUILTIN_SET, { regions: [] });
    expect(arms.map((a) => a.id)).toEqual([
      'estimate-nofloor',
      'estimate-tdreg',
    ]);
    expect(arms.every((a) => a.family === 'comparator')).toBe(true);
  });

  it('estimate-nofloor equals the estimate for a set without a dark filament (the model)', () => {
    const light: FilamentSet = {
      ...BUILTIN_SET,
      filaments: BUILTIN_SET.filaments.filter((f) => hexToLab(f.hex)[0] >= 40),
    };
    const a = modelFromSet(light, { photons: 300 });
    const b = modelFromSet(light, {
      photons: 300,
      prior: { darkFloor: false },
    });
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });
});
