import { describe, expect, it } from 'vitest';
import { builtinModel } from '../../../../tests/fixtures/historical/ownerFit';
import {
  backingFor,
  bakeGeometry,
  DEFAULT_CAVITY_GAP,
  farRecipe,
  modelPrintGeometry,
} from './backing';
import { v1ToV2 } from './model';
import type { ObsGeometry, PrintGeometry } from './types';

const R = { comps: [0, 3], ratios: [0.5, 0.5] };
const pg: PrintGeometry = {
  wallLoops: 3,
  lineWidth: 0.4,
  infillDensity: 0,
  topShellLayers: 5,
  bottomShellLayers: 3,
  layer: 0.2,
};

describe('backingFor', () => {
  it('wall over a mirror interior is the legacy mirror', () => {
    expect(backingFor(pg, 'wall', R, { kind: 'mirror', rback: 0.93 })).toEqual({
      kind: 'mirror',
    });
  });
  it('wall over a cavity: gap from the part thickness, far wall of the same recipe, then escape', () => {
    const b = backingFor({ ...pg, partThickness: 10.5 }, 'wall', R, {
      kind: 'cavity',
    });
    expect(b).toMatchObject({
      kind: 'cavity',
      farWall: { recipe: R },
      then: { kind: 'escape' },
    });
    if (b.kind === 'cavity') {
      expect(b.gap).toBeCloseTo(10.5 - 2 * 1.2, 12);
      expect(b.farWall.depth).toBeCloseTo(1.2, 12);
    }
    const d = backingFor(pg, 'wall', R, { kind: 'cavity' });
    expect(d.kind === 'cavity' && d.gap).toBe(DEFAULT_CAVITY_GAP);
  });
  it('wall with infill is an infill chain', () => {
    const b = backingFor({ ...pg, infillDensity: 0.15 }, 'wall', R, {
      kind: 'cavity',
    });
    expect(b.kind).toBe('infill');
    if (b.kind === 'infill') expect(b.density).toBe(0.15);
  });
  it('top: shell is the region; cavity, bottom shell, then the bed', () => {
    const b = backingFor(pg, 'top', R, { kind: 'mirror', rback: 1 });
    expect(b).toMatchObject({ kind: 'cavity', then: { kind: 'lambert' } });
    if (b.kind === 'cavity') expect(b.farWall.depth).toBeCloseTo(0.6, 12);
  });
});

describe('bakeGeometry and farRecipe', () => {
  const m = v1ToV2(builtinModel());
  it('wall defaults come from the model', () => {
    const g = bakeGeometry(m, R, 90);
    expect(g).toMatchObject({
      mode: 'face',
      theta: 90,
      psi: 0,
      layer: m.layer,
    });
    expect(g.depth).toBeCloseTo(m.depth, 12);
    expect(g.backing).toEqual({ kind: 'mirror' });
    expect(modelPrintGeometry(m).wallLoops * 0.42).toBeCloseTo(m.depth, 12);
  });
  it('top mode uses the top shell depth', () => {
    const g = bakeGeometry(m, R, 'top');
    expect(g.mode).toBe('top');
    expect(g.depth).toBeCloseTo(5 * m.layer, 12);
  });
  it('farRecipe finds the far-wall recipe and rejects two different ones', () => {
    const g = bakeGeometry({ ...m, interior: { kind: 'cavity' } }, R, 90);
    expect(farRecipe(g)).toEqual(R);
    expect(farRecipe(bakeGeometry(m, R, 90))).toBeUndefined();
    const other = { comps: [1], ratios: [1] };
    const bad: ObsGeometry = {
      ...g,
      backing: {
        kind: 'cavity',
        gap: 1,
        farWall: { recipe: R, depth: 1 },
        then: {
          kind: 'infill',
          density: 1,
          recipe: other,
          thickness: 1,
          then: { kind: 'escape' },
        },
      },
    };
    expect(() => farRecipe(bad)).toThrow();
  });
});
