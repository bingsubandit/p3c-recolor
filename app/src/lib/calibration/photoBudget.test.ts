import { describe, expect, it } from 'vitest';
import {
  DEVICE_BUDGET_MB,
  PEAK_BASE_MB,
  PHOTO_PEAK_MB,
  PHOTO_WARN_AFTER,
  photoCountWarning,
} from './photoBudget';

// measured peak RSS (MB) after photo 1..10, scripts/photo_memory.ts: 12 MP and 48 MP, JPEG and DNG (photoBudget.ts)
const MEASURED_PEAKS = {
  'jpg 12 MP': [725, 884, 992, 1182, 1305, 1518, 1683, 1832, 1996, 2150],
  'dng 12 MP': [682, 808, 930, 1170, 1293, 1394, 1435, 1679, 1803, 1922],
  'jpg 48 MP': [966, 1238, 1319, 1411, 1513, 1706, 1823, 1831, 2054, 2105],
  'dng 48 MP': [647, 792, 1106, 1208, 1322, 1492, 1634, 1746, 1852, 1990],
};

describe('photo count budget (soft warning only)', () => {
  it('the line covers every measured peak, 12 MP and 48 MP, JPEG and DNG', () => {
    for (const [name, peaks] of Object.entries(MEASURED_PEAKS))
      peaks.forEach((p, i) =>
        expect(
          PEAK_BASE_MB + PHOTO_PEAK_MB * (i + 1),
          `${name} photo ${i + 1}`,
        ).toBeGreaterThanOrEqual(p),
      );
  });
  it('the limit follows from the measured line and the stated budget', () => {
    expect(PHOTO_WARN_AFTER).toBe(3);
    // three photos stay inside the budget, the fourth does not
    expect(PEAK_BASE_MB + PHOTO_PEAK_MB * PHOTO_WARN_AFTER).toBeLessThanOrEqual(
      DEVICE_BUDGET_MB,
    );
    expect(
      PEAK_BASE_MB + PHOTO_PEAK_MB * (PHOTO_WARN_AFTER + 1),
    ).toBeGreaterThan(DEVICE_BUDGET_MB);
  });
  it('warns above the limit, never refuses, and says nothing up to it', () => {
    for (const n of [1, 2, 3]) expect(photoCountWarning(n)).toBeUndefined();
    expect(photoCountWarning(4)).toMatch(/4 photos use a lot of memory/);
    expect(photoCountWarning(30)).toMatch(/30 photos/);
  });
});
