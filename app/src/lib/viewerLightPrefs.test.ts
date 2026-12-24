import { describe, expect, it } from 'vitest';
import {
  LIGHT_KEY,
  defaultLightPrefs,
  dirOf,
  hasStoredLight,
  loadLightPrefs,
  saveLightPrefs,
} from './viewerLightPrefs';
import { presetDir, presetOf } from './viewerLighting';

const memory = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  };
};

describe('viewer light preferences', () => {
  it('start with Colour-true and no moved direction', () => {
    expect(loadLightPrefs(memory())).toEqual(defaultLightPrefs());
    expect(defaultLightPrefs().id).toBe('colour-true');
  });

  it('keep the preset and the direction of each preset across a reload', () => {
    const s = memory();
    saveLightPrefs(
      {
        id: 'window',
        dirs: { window: { az: 10, el: 20 }, studio: { az: 1, el: 2 } },
      },
      s,
    );
    const back = loadLightPrefs(s);
    expect(back.id).toBe('window');
    expect(dirOf(back)).toEqual({ az: 10, el: 20 });
    expect(back.dirs.studio).toEqual({ az: 1, el: 2 });
    // a preset never moved uses its own direction
    expect(dirOf({ id: 'overhead', dirs: {} })).toEqual(
      presetDir(presetOf('overhead')),
    );
  });

  it('fall back to the default for unknown or damaged values', () => {
    const s = memory();
    s.setItem(LIGHT_KEY, '{"id":"disco","dirs":{"studio":{"az":"x","el":5}}}');
    const p = loadLightPrefs(s);
    expect(p.id).toBe('colour-true');
    expect(p.dirs).toEqual({});
    s.setItem(LIGHT_KEY, 'not json');
    expect(loadLightPrefs(s)).toEqual(defaultLightPrefs());
  });

  it('clamp a stored elevation to 0..90', () => {
    const s = memory();
    s.setItem(LIGHT_KEY, '{"id":"studio","dirs":{"studio":{"az":0,"el":400}}}');
    expect(loadLightPrefs(s).dirs.studio?.el).toBe(90);
  });
});

describe('hasStoredLight', () => {
  it('is false until a choice is saved, then true', () => {
    const m = memory();
    expect(hasStoredLight(m)).toBe(false);
    saveLightPrefs({ id: 'window', dirs: {} }, m);
    expect(hasStoredLight(m)).toBe(true);
  });
});
