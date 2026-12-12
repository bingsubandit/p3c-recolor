import { describe, expect, it } from 'vitest';
import { AMBIENT_SHARE, lightIntensities, shade } from './viewerLighting';

describe('viewer lighting normalisation', () => {
  it('a face toward the camera shows exactly its own colour (ambient + key = 1)', () => {
    const { ambient, key } = lightIntensities();
    // three.js: Lambert radiance = colour / PI * (ambient + key * cos t)
    expect((ambient + key) / Math.PI).toBeCloseTo(1, 12);
    expect(shade(1)).toBeCloseTo(1, 12);
  });

  it('holds for any split, and never exceeds 1', () => {
    for (const a of [0, 0.25, 0.5, 0.9, 1]) {
      expect(shade(1, a)).toBeCloseTo(1, 12);
      for (let c = -1; c <= 1; c += 0.1)
        expect(shade(c, a)).toBeLessThanOrEqual(1 + 1e-12);
    }
  });

  it('shades smoothly: 75 % at 60 degrees (the 30 degree wall/roof convention), ambient share at grazing', () => {
    expect(shade(Math.cos(Math.PI / 3))).toBeCloseTo(0.75, 12);
    expect(shade(0)).toBeCloseTo(AMBIENT_SHARE, 12);
    expect(shade(-0.5)).toBeCloseTo(AMBIENT_SHARE, 12); // facing away: ambient only, no black
    let prev = 2;
    for (let d = 0; d <= 90; d += 5) {
      const v = shade(Math.cos((d * Math.PI) / 180));
      expect(v).toBeLessThan(prev);
      prev = v;
    }
  });
});
