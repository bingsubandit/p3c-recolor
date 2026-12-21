import { describe, expect, it } from 'vitest';
import {
  AMBIENT_SHARE,
  defaultLightFor,
  lightIntensities,
  shade,
} from './viewerLighting';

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

import {
  LIGHT_PRESETS,
  lightSetup,
  lightVector,
  peakShade,
  presetDir,
  presetOf,
  presetShade,
} from './viewerLighting';

const sphere = (n = 400): [number, number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const z = 1 - (2 * (i + 0.5)) / n,
      r = Math.sqrt(1 - z * z),
      t = i * Math.PI * (3 - Math.sqrt(5));
    return [r * Math.cos(t), r * Math.sin(t), z];
  });

describe('lighting presets', () => {
  it('lists Colour-true first and as the default, then the four others, each with a one-line rationale', () => {
    expect(LIGHT_PRESETS.map((p) => p.id)).toEqual([
      'colour-true',
      'studio',
      'window',
      'overhead',
      'backlit',
    ]);
    for (const p of LIGHT_PRESETS) {
      expect(p.rationale.length).toBeGreaterThan(20);
      expect(p.rationale).not.toContain('\n');
      expect(p.lights.length).toBeGreaterThan(0);
    }
  });

  it('Colour-true is exactly the Lambert a = k = 1/2 headlight rig, and its face toward the camera shows its own colour', () => {
    const p = presetOf('colour-true');
    expect(p.headlight).toBe(true);
    const base = lightIntensities();
    const s = lightSetup(p);
    // sky = ground = ambient (pi / 2), key = pi / 2: the same numbers the viewer used before presets
    expect(s.sky).toBeCloseTo(base.ambient, 12);
    expect(s.ground).toBeCloseTo(base.ambient, 12);
    expect(s.lights[0].intensity).toBeCloseTo(base.key, 12);
    expect((s.sky + s.lights[0].intensity) / Math.PI).toBeCloseTo(1, 12);
    expect(peakShade(p)).toBe(1);
  });

  it('every preset has the same exposure: no face over its own colour, the brightest exactly at it', () => {
    for (const p of LIGHT_PRESETS.filter((q) => !q.headlight)) {
      let peak = 0;
      for (const n of sphere()) {
        const v = presetShade(p, n);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1 + 1e-9);
        peak = Math.max(peak, v);
      }
      expect(peak).toBeGreaterThan(0.97); // the sample grid is coarser than the 2000-point peak search
    }
  });

  it('keeps the same exposure when the key is moved', () => {
    const p = presetOf('studio');
    for (const d of [
      { az: 90, el: 10 },
      { az: -120, el: 80 },
    ])
      for (const n of sphere(300))
        expect(presetShade(p, n, d)).toBeLessThanOrEqual(1 + 1e-9);
  });

  it('uses only white lights: intensities are non-negative numbers, the share is the only parameter', () => {
    for (const p of LIGHT_PRESETS) {
      const s = lightSetup(p);
      expect(s.sky).toBeGreaterThanOrEqual(0);
      expect(s.ground).toBeGreaterThanOrEqual(0);
      for (const l of s.lights) expect(l.intensity).toBeGreaterThan(0);
    }
  });

  it('Overhead lights the top most and the sides least; Backlit leaves the camera side dim', () => {
    const o = presetOf('overhead');
    expect(presetShade(o, [0, 0, 1])).toBeGreaterThan(
      presetShade(o, [1, 0, 0]),
    );
    expect(presetShade(o, [0, 0, -1])).toBeLessThan(presetShade(o, [1, 0, 0]));
    const b = presetOf('backlit');
    // camera at azimuth 0 sits on +x: a face toward the camera is lit by ambient only, a face away from it by the key
    expect(presetShade(b, [1, 0, 0])).toBeLessThan(
      presetShade(b, [-1, 0, 0.5]),
    );
    expect(b.background).toBe(0xffffff);
  });

  it("light vectors: azimuth 0 is toward the camera, positive azimuth is to the viewer's right, elevation is above the bed", () => {
    // camera on +x looking toward -x: its right is +y... (right-handed, Z up) -> viewer's right = (0, 1, 0) seen from +x
    const [x, y, z] = lightVector(0, 0, 0);
    expect([x, y, z].map((v) => Math.round(v * 1e9) / 1e9)).toEqual([1, 0, 0]);
    const r = lightVector(90, 0, 0);
    expect(r[1]).toBeCloseTo(1, 12);
    const up = lightVector(0, 90, 1.234);
    expect(up[2]).toBeCloseTo(1, 12);
    // turning the camera turns the light with it
    const c = lightVector(0, 30, Math.PI / 2);
    expect(c[1]).toBeCloseTo(Math.cos(Math.PI / 6), 12);
  });

  it('the direction override moves the key and carries the other lights along', () => {
    const p = presetOf('studio');
    const k = presetDir(p);
    const s = lightSetup(p, { az: k.az + 20, el: 55 });
    expect(s.lights[0]).toMatchObject({ az: k.az + 20, el: 55 });
    expect(s.lights[1].az).toBeCloseTo(p.lights[1].az + 20, 12);
    expect(s.lights[1].el).toBe(p.lights[1].el);
  });
});

describe('default lighting per view', () => {
  it('predicted starts on Colour-true, painted on a shaded side-lit preset (not the headlight)', () => {
    expect(defaultLightFor('predicted')).toBe('colour-true');
    expect(defaultLightFor('painted')).toBe('studio');
    expect(presetOf(defaultLightFor('painted')).headlight).toBeFalsy();
  });
});
