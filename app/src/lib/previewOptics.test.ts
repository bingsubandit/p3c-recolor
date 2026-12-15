import { describe, expect, it } from 'vitest';
import {
  MIN_TRANSMITTANCE,
  previewOptics,
  quickOptics,
  setHasTranslucent,
  transmissiveParams,
} from './previewOptics';
import { BUILTIN_SET, type FilamentSet } from './filaments';
import { builtinModel } from '../../tests/fixtures/historical/ownerFit';

const set = (tds: Record<string, [string, number]>): FilamentSet => ({
  id: 't',
  name: 't',
  filaments: Object.entries(tds).map(([name, [hex, td]], i) => ({
    slot: i + 1,
    name,
    hex,
    td,
  })),
});
const S = set({
  black: ['#111111', 0.6],
  white: ['#FFFFFF', 2],
  clear: ['#F2F2F2', 60],
  red: ['#D32F2F', 3],
});
const M = quickOptics(S);
const solo = (slot: number) => previewOptics({ slots: [slot], ratios: [1] }, M);

describe('previewOptics', () => {
  it('opaque black and white pass almost no light', () => {
    expect(solo(1).meanTransmittance).toBeLessThan(0.01);
    expect(solo(2).meanTransmittance).toBeLessThan(0.05);
    expect(solo(1).translucent).toBe(false);
  });
  it('a clear filament passes most light', () => {
    const c = solo(3);
    expect(c.meanTransmittance).toBeGreaterThan(0.6);
    expect(c.translucent).toBe(true);
    c.transmittance.forEach((t) => expect(t).toBeLessThanOrEqual(1));
  });
  it('mixing clear with black lowers transmittance monotonically', () => {
    let prev = 2;
    for (const r of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
      const t = previewOptics({ slots: [3, 1], ratios: [1 - r, r] }, M)
        .meanTransmittance;
      expect(t).toBeLessThanOrEqual(prev);
      prev = t;
    }
  });
  it('a mix of identical filaments equals the filament, ratios sum matters per channel', () => {
    const a = previewOptics({ slots: [3, 3], ratios: [0.5, 0.5] }, M);
    const b = solo(3);
    a.transmittance.forEach((t, i) =>
      expect(t).toBeCloseTo(b.transmittance[i], 9),
    );
  });
  it('thicker walls transmit less', () => {
    const r = { slots: [3], ratios: [1] };
    expect(previewOptics(r, M, 3).meanTransmittance).toBeLessThan(
      previewOptics(r, M, 1).meanTransmittance,
    );
  });
  it('is chromatic when the optics are per-channel', () => {
    const m = {
      filaments: [
        {
          mut: [0.1, 0.5, 2] as [number, number, number],
          alb: [0.2, 0.2, 0.2] as [number, number, number],
        },
      ],
    };
    const t = previewOptics({ slots: [1], ratios: [1] }, m).transmittance;
    expect(t[0]).toBeGreaterThan(t[1]);
    expect(t[1]).toBeGreaterThan(t[2]);
  });
  it('rejects unknown slots', () => {
    expect(() => previewOptics({ slots: [9], ratios: [1] }, M)).toThrow();
  });
});

describe('translucency of a set', () => {
  it('the built-in CMYKW (fitted optics) is opaque, a set with a clear filament is not', () => {
    expect(setHasTranslucent(BUILTIN_SET, builtinModel())).toBe(false);
    expect(setHasTranslucent(S)).toBe(true);
    expect(
      setHasTranslucent(set({ k: ['#111', 0.5], w: ['#fff', 2.15] })),
    ).toBe(false);
  });
  it('maps optics to material parameters', () => {
    const p = transmissiveParams(solo(3));
    expect(p.transmission).toBeGreaterThanOrEqual(MIN_TRANSMITTANCE);
    expect(p.transmission).toBeLessThanOrEqual(1);
    p.attenuationColor.forEach((a, i) =>
      expect(a).toBeCloseTo(solo(3).transmittance[i], 9),
    );
    expect(p.roughness).toBeGreaterThan(0.1);
  });
});
