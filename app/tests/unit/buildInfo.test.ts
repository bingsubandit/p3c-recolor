import { describe, expect, it } from 'vitest';
import { buildInfo } from '../../buildInfo';

describe('buildInfo (vite define source)', () => {
  it('uses BUILD_SHA from the environment, shortened to 7 characters, and BUILD_DATE', () => {
    const b = buildInfo({
      BUILD_SHA: '0123456789abcdef0123456789abcdef01234567',
      BUILD_DATE: '2026-12-15',
    });
    expect(b).toEqual({ sha: '0123456', date: '2026-12-15' });
  });

  it('reads this checkout when the environment has nothing', () => {
    const b = buildInfo({});
    expect(b.sha).toMatch(/^([0-9a-f]{7}|unknown)$/);
    expect(b.date).toMatch(/^(\d{4}-\d{2}-\d{2}|unknown)$/);
  });
});
