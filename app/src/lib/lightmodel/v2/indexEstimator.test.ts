// The index estimator of the clear fit coupons (indexEstimator.ts), on SYNTHETIC data only: a known n, the forward
// model plus deterministic Gaussian noise. No real measurement is read.
import { describe, expect, it } from 'vitest';
import { fresnelAir } from '../../internalReflectance';
import { PLA_INDEX } from '../../genericOptics';
import {
  INDEX_BAND,
  PETG_INDEX_BOUND,
  estimateClear,
  estimateIndex,
  clearTransmittance,
  ABSORPTION_BAND,
  plateauTransmittance,
  type ClearCoupon,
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

// Joint fit of n and the absorption scale s from all clear fit coupons (1, 2, 4, 10 mm), synthetic data only.
const THICK = [1, 2, 4, 10];
function clearSynth(
  n: number,
  s: number,
  z: () => number,
  noise = 1,
  thick = THICK,
): ClearCoupon[] {
  return thick.map((t) => {
    const c = { thicknessMm: t, rd: 0.5, aperture: AP };
    return {
      split: 'fit',
      y: clearTransmittance(n, s, c) + noise * SD * z(),
      sd: SD,
      ...c,
    };
  });
}

describe('estimateClear (joint n and absorption scale) on synthetic data', () => {
  it('the forward model falls with thickness and with the absorption scale', () => {
    const c = (t: number) => ({ thicknessMm: t, rd: 0.5, aperture: AP });
    expect(clearTransmittance(1.52, 0.2, c(10))).toBeLessThan(
      clearTransmittance(1.52, 0.2, c(1)),
    );
    expect(clearTransmittance(1.52, 1, c(4))).toBeLessThan(
      clearTransmittance(1.52, 0.2, c(4)),
    );
  });

  it('recovers both parameters exactly from noise-free coupons', () => {
    for (const [n, s] of [
      [1.52, 0.15],
      [1.47, 0.6],
      [1.56, 0.05],
    ]) {
      const e = estimateClear(clearSynth(n, s, normals(1), 0));
      expect(e.n).toBeCloseTo(n, 4);
      expect(e.s).toBeCloseTo(s, 4);
      expect(e.chi2).toBeLessThan(1e-6);
      expect(e.atBound).toEqual({ n: false, s: false });
      expect(e.singular).toBe(false);
      expect(e.dof).toBe(2);
    }
  });

  it('the four thicknesses identify the pair: information not singular, correlation below 1, and better than one thickness', () => {
    const e4 = estimateClear(clearSynth(1.52, 0.15, normals(1), 0));
    expect(e4.singular).toBe(false);
    expect(Math.abs(e4.corr)).toBeLessThan(0.99);
    expect(e4.seN).toBeGreaterThan(0);
    expect(e4.seS).toBeGreaterThan(0);
    // two conditions at the one thin thickness cannot separate absorption from the faces as well
    const thin: ClearCoupon[] = [0, 1].map((k) => ({
      ...clearSynth(1.52, 0.15, normals(1), 0, [1])[0],
      rd: k === 0 ? 0.5 : 0.85,
      y: clearTransmittance(1.52, 0.15, {
        thicknessMm: 1,
        rd: k === 0 ? 0.5 : 0.85,
        aperture: AP,
      }),
    }));
    const e1 = estimateClear(thin);
    expect(e1.seS).toBeGreaterThan(e4.seS);
  });

  it('its standard errors describe the scatter of repeated noisy estimates', () => {
    const z = normals(7);
    const R = 12;
    const est = Array.from({ length: R }, () =>
      estimateClear(clearSynth(1.52, 0.4, z)),
    );
    for (const k of ['n', 's'] as const) {
      const mean = est.reduce((a, e) => a + e[k], 0) / R;
      const sdEmp = Math.sqrt(
        est.reduce((a, e) => a + (e[k] - mean) ** 2, 0) / (R - 1),
      );
      const se = est.reduce((a, e) => a + (k === 'n' ? e.seN : e.seS), 0) / R;
      expect(Math.abs(mean - (k === 'n' ? 1.52 : 0.4))).toBeLessThan(
        3 * (sdEmp / Math.sqrt(R)) + 1e-4,
      );
      expect(sdEmp / se, k).toBeGreaterThan(0.5);
      expect(sdEmp / se, k).toBeLessThan(2);
    }
  });

  it('flags a parameter that ends at a band end', () => {
    const noAbs = estimateClear(clearSynth(1.52, 0, normals(3), 0));
    expect(noAbs.atBound.s).toBe(true);
    expect(noAbs.s).toBeCloseTo(ABSORPTION_BAND[0], 6);
    const out = estimateClear(clearSynth(1.62, 0.2, normals(3), 0));
    expect(out.atBound.n).toBe(true);
    expect(out.n).toBeCloseTo(PETG_INDEX_BOUND, 5);
  });

  it('refuses a reserved coupon, and an empty set', () => {
    const c = clearSynth(1.5, 0.2, normals(5), 0);
    c[2] = { ...c[2], split: 'reserved' };
    expect(() => estimateClear(c)).toThrow(/reserved/);
    expect(() => estimateClear([])).toThrow();
  });
});
