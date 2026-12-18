// The index estimator of the clear fit coupons (indexEstimator.ts), on SYNTHETIC data only: a known n, the forward
// model plus deterministic Gaussian noise. No real measurement is read.
import { describe, expect, it } from 'vitest';
import { fresnelAir } from '../../internalReflectance';
import { PLA_INDEX } from '../../genericOptics';
import {
  INDEX_BAND,
  PETG_INDEX_BOUND,
  estimateIndex,
  plateauTransmittance,
  type PlateauCoupon,
} from './indexEstimator';

/** Park-Miller generator and Box-Muller: deterministic standard normals. */
function normals(seed: number) {
  let s = seed;
  const u = () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647;
  };
  return () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
}

const SD = 0.004;
const AP = { window: 12, gap: 1.2 };
function synth(n: number, z: () => number, noise = 1): PlateauCoupon[] {
  const conds = [
    { rd: 0 },
    { rd: 0.5, aperture: AP },
    { rd: 0.85, aperture: AP },
    { rd: 0.5, aperture: AP, psiDeg: 10 },
  ];
  return conds.map((c) => ({
    split: 'fit',
    y: plateauTransmittance(n, c) + noise * SD * z(),
    sd: SD,
    ...c,
  }));
}

describe('the forward model', () => {
  it('is the closed-form plateau (1 - R) / (1 + R) at normal incidence', () => {
    for (const n of [PLA_INDEX, 1.5, PETG_INDEX_BOUND]) {
      const R = fresnelAir(n, 1);
      expect(plateauTransmittance(n, {})).toBeCloseTo((1 - R) / (1 + R), 3);
    }
  });
  it('falls with the index', () => {
    expect(plateauTransmittance(1.57, {})).toBeLessThan(
      plateauTransmittance(PLA_INDEX, {}),
    );
  });
});

describe('estimateIndex on synthetic data', () => {
  it('recovers a known n exactly from noise-free coupons', () => {
    const z = normals(1);
    const e = estimateIndex(synth(1.52, z, 0));
    expect(e.n).toBeCloseTo(1.52, 5);
    expect(e.chi2).toBeLessThan(1e-6);
    expect(e.atBound).toBe(false);
    expect(e.se).toBeGreaterThan(0);
  });

  it('its standard error describes the scatter of repeated noisy estimates', () => {
    const z = normals(42);
    const est = Array.from({ length: 14 }, () => estimateIndex(synth(1.52, z)));
    const mean = est.reduce((a, e) => a + e.n, 0) / est.length;
    const sdEmp = Math.sqrt(
      est.reduce((a, e) => a + (e.n - mean) ** 2, 0) / (est.length - 1),
    );
    const se = est.reduce((a, e) => a + e.se, 0) / est.length;
    expect(Math.abs(mean - 1.52)).toBeLessThan(
      3 * (sdEmp / Math.sqrt(14)) + 1e-4,
    );
    expect(sdEmp / se).toBeGreaterThan(0.5);
    expect(sdEmp / se).toBeLessThan(2);
  });

  it('flags a truth outside the band', () => {
    const z = normals(3);
    const e = estimateIndex(synth(1.62, z, 0));
    expect(e.atBound).toBe(true);
    expect(e.n).toBeCloseTo(PETG_INDEX_BOUND, 5);
    expect(INDEX_BAND).toEqual([PLA_INDEX, PETG_INDEX_BOUND]);
  });

  it('refuses a reserved coupon, and an empty set', () => {
    const z = normals(5);
    const c = synth(1.5, z, 0);
    c[1] = { ...c[1], split: 'reserved' };
    expect(() => estimateIndex(c)).toThrow(/reserved/);
    expect(() => estimateIndex([])).toThrow();
  });
});
