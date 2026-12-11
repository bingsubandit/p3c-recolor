import { describe, expect, it } from 'vitest';
import { drawTruth, priorModel } from '../../../../tests/helpers/simObsV3';
import { bakeGeometry } from './backing';
import { cellSolve } from './cell2d';
import {
  adPredictGrad,
  cellPredictGrad,
  cellSupports,
  naturalValue,
  routeOf,
} from './hybrid';
import { buildKernelInput } from './predict';
import { predictObs } from './predict';
import type { RecipeRef } from './types';

const model = drawTruth(priorModel(), 81);
const mix: RecipeRef = { comps: [0, 3], ratios: [0.9, 0.1] };
const solo: RecipeRef = { comps: [0], ratios: [1] };

describe('multi-fidelity routing and AD gradients', () => {
  it('routes exact 1D rows to ad and laminates, roofs and white cores elsewhere', () => {
    expect(routeOf(model, mix, bakeGeometry(model, mix, 'top'))).toBe('ad');
    expect(routeOf(model, solo, bakeGeometry(model, solo, 90))).toBe('ad');
    expect(routeOf(model, mix, bakeGeometry(model, mix, 90))).toBe('gap');
    expect(routeOf(model, solo, bakeGeometry(model, solo, 45))).toBe('gap');
    const skinW = {
      ...bakeGeometry(model, mix, 90),
      depth: 0.42,
      backing: {
        kind: 'solid' as const,
        material: 4,
        thickness: 7.58,
        then: { kind: 'escape' as const },
      },
    };
    expect(routeOf(model, mix, skinW)).toBe('tail');
    expect(routeOf(model, solo, skinW)).toBe('ad');
  });

  it('forceAd sends a mixed mirror wall to adding-doubling, off by default', () => {
    const m = { ...model, interior: { kind: 'mirror' as const, rback: 0.93 } };
    const wall = {
      ...bakeGeometry(m, mix, 90),
      backing: { kind: 'mirror' as const },
    };
    expect(routeOf(m, mix, wall, {}, { cell: true })).not.toBe('ad');
    expect(routeOf(m, mix, wall, {}, { cell: true, forceAd: true })).toBe('ad');
  });

  it('AD finite-difference gradients agree with the kernel score gradients (top mix)', () => {
    const g = bakeGeometry(model, mix, 'top');
    const ad = adPredictGrad(model, mix, g, { grad: true });
    const mc = predictObs(model, mix, g, {
      photons: 150000,
      seed: 3,
      grad: true,
    });
    for (let c = 0; c < 3; c++) {
      expect(Math.abs(ad.value[c] - mc.value[c])).toBeLessThan(
        4 * Math.sqrt(mc.variance![c]) + 1e-4,
      );
      for (const key of ['mut:0', 'alb:0', 'alb:3', 'ri', 'lambert']) {
        const a = ad.grad![c][key];
        const b = mc.grad![c][key];
        // the score gradients are noisier than the values: compare on the scale of the largest gradient
        const scale = Math.max(
          ...Object.values(ad.grad![c]).map((v) => Math.abs(v)),
          1e-3,
        );
        expect(Math.abs(a - b), `${key} ch${c}: ${a} vs ${b}`).toBeLessThan(
          0.08 * scale + 1e-3,
        );
      }
    }
  });

  it('natural values of the gradient keys', () => {
    const g = bakeGeometry(model, mix, 'top');
    expect(naturalValue(model, g, 'mut:0', 1)).toBe(model.filaments[0].mut[1]);
    expect(naturalValue(model, g, 'ri', 0)).toBe(model.ri);
    expect(naturalValue(model, g, 'lambert', 0)).toBe(0.9);
  });
});

describe('cell route', () => {
  const skinW = {
    ...bakeGeometry(model, mix, 90),
    depth: 0.42,
    backing: {
      kind: 'solid' as const,
      material: 4,
      thickness: 7.58,
      then: { kind: 'escape' as const },
    },
  };
  const ro = { cell: true };
  const roofCell = { cell: true, cellRoofs: true };
  const COARSE = { n: 6, nPhi: 4, coneNs: 2, conePh: 4 };

  it('is off by default and routes walls, skins and roofs to the cell when on', () => {
    expect(routeOf(model, mix, bakeGeometry(model, mix, 90))).toBe('gap');
    expect(routeOf(model, mix, bakeGeometry(model, mix, 90), {}, ro)).toBe(
      'cell',
    );
    expect(routeOf(model, mix, skinW, {}, ro)).toBe('cell');
    expect(
      routeOf(model, solo, bakeGeometry(model, solo, 45), {}, roofCell),
    ).toBe('cell');
    expect(
      routeOf(model, mix, bakeGeometry(model, mix, 45), {}, roofCell),
    ).toBe('cell');
    // roofs are off by default (G3)
    expect(routeOf(model, solo, bakeGeometry(model, solo, 45), {}, ro)).toBe(
      'mc',
    );
  });

  it('keeps 1D rows on AD and sends roofs to the plain kernel (mc) with cellRoofs false', () => {
    expect(routeOf(model, mix, bakeGeometry(model, mix, 'top'), {}, ro)).toBe(
      'ad',
    );
    expect(routeOf(model, solo, bakeGeometry(model, solo, 90), {}, ro)).toBe(
      'ad',
    );
    const noRoof = { cell: true, cellRoofs: false };
    expect(
      routeOf(model, solo, bakeGeometry(model, solo, 45), {}, noRoof),
    ).toBe('mc');
    expect(routeOf(model, mix, bakeGeometry(model, mix, 90), {}, noRoof)).toBe(
      'cell',
    );
  });

  it('leaves what the cell does not solve (windows, z-split cores, g != 0) to the kernel routes', () => {
    const g = bakeGeometry(model, mix, 90);
    const base = buildKernelInput(model, mix, g, 0, 1, 0).input;
    expect(cellSupports(base)).toBe(true);
    const zc = {
      ...g,
      backing: { zSplit: 1, below: g.backing, above: g.backing },
    } as typeof g;
    expect(
      cellSupports({
        ...base,
        geometry: { ...base.geometry, backing: zc.backing },
      }),
    ).toBe(false);
    expect(
      cellSupports({
        ...base,
        geometry: { ...base.geometry, window: { z0: 0, z1: 0.5 } },
      }),
    ).toBe(false);
    const gm = { ...base.materials, g: base.materials.g.map(() => 0.3) };
    expect(cellSupports({ ...base, materials: gm })).toBe(false);
    const top = buildKernelInput(
      model,
      mix,
      bakeGeometry(model, mix, 'top'),
      0,
      1,
      0,
    ).input;
    expect(cellSupports(top)).toBe(false);
  });

  it('the value is the cell solver per channel', () => {
    const g = bakeGeometry(model, mix, 90);
    const r = cellPredictGrad(model, mix, g, { grad: false, cell: COARSE });
    for (let c = 0; c < 3; c++) {
      const inp = buildKernelInput(model, mix, g, c, 1, 0).input;
      expect(r.value[c]).toBe(cellSolve(inp, COARSE).value);
    }
    expect(r.grad).toBeUndefined();
  });

  it('adjoint gradients agree with central differences of the cell (mesh frozen), wall and roof', () => {
    for (const angle of [90, 45] as const) {
      const g = bakeGeometry(model, mix, angle);
      const meshMut = buildKernelInput(model, mix, g, 1, 1, 0).input.materials
        .mut;
      const opts = { ...COARSE, meshMut };
      const r = cellPredictGrad(model, mix, g, {
        grad: true,
        cell: opts,
      });
      const at = (mm: typeof model) =>
        cellPredictGrad(mm, mix, g, { grad: false, cell: opts }).value[1];
      const scale = Math.max(
        ...Object.values(r.grad![1]).map((v) => Math.abs(v)),
        1e-3,
      );
      const bump = (f: (x: typeof model, d: number) => void, h: number) => {
        const a = cloneM(model);
        f(a, h);
        const b = cloneM(model);
        f(b, -h);
        return (at(a) - at(b)) / (2 * h);
      };
      const fd: Record<string, number> = {
        'mut:0': bump((x, d) => (x.filaments[0].mut[1] *= 1 + d), 1e-3),
        'alb:3': bump((x, d) => (x.filaments[3].alb[1] += d), 1e-4),
        ri: bump((x, d) => (x.ri += d), 1e-4),
      };
      // d/dmut by relative step: convert to absolute
      fd['mut:0'] /= model.filaments[0].mut[1];
      for (const [key, v] of Object.entries(fd))
        expect(
          Math.abs(r.grad![1][key] - v),
          `${angle} ${key}: ${r.grad![1][key]} vs ${v}`,
        ).toBeLessThan(0.02 * scale);
      expect(r.grad![1].lambert).toBe(0);
      expect(r.grad![1]['g:0']).toBe(0);
    }
  });
});

function cloneM<T>(m: T): T {
  return JSON.parse(JSON.stringify(m)) as T;
}
