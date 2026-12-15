import { describe, expect, it } from 'vitest';
import { configVersions, enabledRoutes, ROUTES } from './release';

describe('release constants (the build manifest reads them)', () => {
  it('lists exactly the routes switched on, sorted', () => {
    const on = Object.entries(ROUTES)
      .filter(([, v]) => v)
      .map(([k]) => k)
      .sort();
    expect(enabledRoutes()).toEqual(on);
    expect(enabledRoutes()).toContain('estimate');
  });
  it('names the colour table and session format versions', () => {
    const v = configVersions();
    expect(String(v.colourTable).length).toBeGreaterThan(0);
    expect(typeof v.sessionFormat).toBe('number');
  });
});
