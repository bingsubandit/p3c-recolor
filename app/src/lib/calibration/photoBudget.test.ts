import { describe, expect, it } from 'vitest';
import {
  DEVICE_BUDGET_MB,
  PEAK_BASE_MB,
  PHOTO_PEAK_MB,
  PHOTO_WARN_AFTER,
  photoCountWarning,
} from './photoBudget';

describe('photo count budget (soft warning only)', () => {
  it('the limit follows from the measured line and the stated budget', () => {
    expect(PHOTO_WARN_AFTER).toBe(5);
    // five photos stay inside the budget, the sixth does not
    expect(PEAK_BASE_MB + PHOTO_PEAK_MB * PHOTO_WARN_AFTER).toBeLessThanOrEqual(
      DEVICE_BUDGET_MB,
    );
    expect(
      PEAK_BASE_MB + PHOTO_PEAK_MB * (PHOTO_WARN_AFTER + 1),
    ).toBeGreaterThan(DEVICE_BUDGET_MB);
  });
  it('warns above the limit, never refuses, and says nothing up to it', () => {
    for (const n of [1, 2, 3, 5]) expect(photoCountWarning(n)).toBeUndefined();
    expect(photoCountWarning(6)).toMatch(/6 photos use a lot of memory/);
    expect(photoCountWarning(30)).toMatch(/30 photos/);
  });
});
