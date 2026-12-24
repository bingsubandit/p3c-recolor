// Benchmark code only: imported by no app code (the comparator arm `estimate-tdreg`, reported only, no decision).
// The Dec 3 2026 hex-to-TD regression for filaments without a published TD, coefficients as published in
// project/research/precalibration-prior.md (fitted on 378 HueForge PLA entries by precalibration-prior-scripts/tdreg.py,
// external data, no job 1 or test-set input). ln TD = INTERCEPT + L_COEF L* + C_COEF C*, with C* = hypot(a*, b*).
import { hexToLab } from '../color';
import type { FilamentSet } from '../filaments';

export const TD_REG_INTERCEPT = -1.01;
export const TD_REG_L_COEF = 0.021;
export const TD_REG_C_COEF = 0.013;

/** TD (mm) predicted from the hex of a filament. */
export function tdFromHexRegression(hex: string): number {
  const [l, a, b] = hexToLab(hex);
  return Math.exp(
    TD_REG_INTERCEPT + TD_REG_L_COEF * l + TD_REG_C_COEF * Math.hypot(a, b),
  );
}

/** A copy of the set with td filled by the regression for every filament without a published TD; others untouched. */
export function withRegressedTd(set: FilamentSet): FilamentSet {
  return {
    ...set,
    filaments: set.filaments.map((f) =>
      f.td !== undefined && f.td > 0
        ? f
        : { ...f, td: tdFromHexRegression(f.hex) },
    ),
  };
}
