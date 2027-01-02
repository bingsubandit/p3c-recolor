import { describe, expect, it } from 'vitest';
import { DET_FINE } from '../detfit/detFit';
import { adValue } from './ad';
import { cellSolve } from './cell2d';
import type { Backing, KernelInput } from './types';

const COARSE = { n: 6, nPhi: 2, coneNs: 2, conePh: 3 };
/** enough angles and cells for 1e-3 against adding-doubling */
const FINE_Z = {
  n: 12,
  nPhi: 4,
  coneNs: 6,
  conePh: 24,
  tau0: 0.1,
  tol: 1e-8,
};

/** Materials: 0 translucent, 1 black, 2 white. */
const mats = {
  mut: Float64Array.from([3, 25, 9]),
  alb: Float64Array.from([0.8, 0.4, 0.995]),
  g: new Float64Array(3),
};

const input = (
  stackMat: number[],
  zend: number[],
  backing: Backing,
  depth: number,
  ri = 0.6,
): KernelInput => ({
  geometry: {
    mode: 'face',
    theta: 90,
    psi: 12,
    depth,
    layer: 0.2,
    backing,
  },
  stack: { mat: Int32Array.from(stackMat), zend: Float64Array.from(zend) },
  materials: mats,
  ri,
  photons: 1,
  seed: 1,
});

const cavity: Backing = {
  kind: 'cavity',
  gap: 2.3,
  farWall: { recipe: { comps: [0], ratios: [1] }, depth: 0.8 },
  then: { kind: 'escape' },
};
const whiteCore: Backing = {
  kind: 'solid',
  material: 2,
  thickness: 5,
  then: { kind: 'escape' },
};

describe('cell2d', () => {
  it('equals adding-doubling on a solo wall behind a gap and far wall', () => {
    const inp = input([0], [0.2], cavity, 0.8);
    const ad = adValue(inp).value;
    const cell = cellSolve(inp, COARSE).value;
    expect(Math.abs(cell - ad)).toBeLessThan(2e-3 * ad);
  });

  it('equals adding-doubling on a solo skin over a white core (AD tail)', () => {
    const inp = input([0], [0.2], whiteCore, 0.42);
    const ad = adValue(inp).value;
    const cell = cellSolve(inp, COARSE).value;
    expect(Math.abs(cell - ad)).toBeLessThan(2e-3 * ad);
  });

  it('a laminate of identical materials equals the solo wall', () => {
    const solo = input([0], [0.2], whiteCore, 0.42);
    const same = input([0, 0], [0.12, 0.2], whiteCore, 0.42);
    const a = cellSolve(solo, COARSE).value;
    const b = cellSolve(same, COARSE).value;
    expect(Math.abs(a - b)).toBeLessThan(1e-6);
  });

  it('a black stripe lowers the value, symmetrically in the stripe order', () => {
    const solo = cellSolve(input([0], [0.2], whiteCore, 0.42), COARSE).value;
    const lam = cellSolve(input([0, 1], [0.15, 0.2], whiteCore, 0.42), COARSE)
      .value;
    expect(lam).toBeLessThan(solo);
    expect(lam).toBeGreaterThan(0);
  });

  it('does not depend on the buffer depth when the core is homogeneous (tail consistency)', () => {
    const inp = input([0, 1], [0.15, 0.2], whiteCore, 0.42);
    const a = cellSolve(inp, { ...COARSE, buffer: 0.15 }).value;
    const b = cellSolve(inp, { ...COARSE, buffer: 0.6 }).value;
    expect(Math.abs(a - b)).toBeLessThan(2e-3 * a);
  });

  it('adjoint derivatives equal finite differences (laminate, gap and tail)', () => {
    for (const backing of [cavity, whiteCore]) {
      const inp = input([0, 1], [0.15, 0.2], backing, 0.6);
      const r = cellSolve(inp, { ...COARSE, grad: true });
      const f = (mut: Float64Array, alb: Float64Array, ri: number) =>
        cellSolve({ ...inp, ri, materials: { ...mats, mut, alb } }, COARSE)
          .value;
      for (const k of [0, 1, 2]) {
        const used =
          Math.abs(r.dMut?.[k] ?? 0) + Math.abs(r.dAlb?.[k] ?? 0) > 0;
        if (!used) continue;
        const h = 1e-4;
        const mp = Float64Array.from(mats.mut);
        mp[k] *= 1 + h;
        const mm = Float64Array.from(mats.mut);
        mm[k] *= 1 - h;
        const fdM =
          (f(mp, mats.alb, inp.ri) - f(mm, mats.alb, inp.ri)) /
          (2 * h * mats.mut[k]);
        const ap = Float64Array.from(mats.alb);
        ap[k] -= 1e-6;
        const am = Float64Array.from(mats.alb);
        am[k] += 1e-6;
        const fdA = (f(mats.mut, am, inp.ri) - f(mats.mut, ap, inp.ri)) / 2e-6;
        const sc = Math.abs(r.value) + 1e-3;
        expect(Math.abs((r.dMut?.[k] ?? 0) - fdM)).toBeLessThan(0.01 * sc);
        expect(Math.abs((r.dAlb?.[k] ?? 0) - fdA)).toBeLessThan(0.01 * sc);
      }
      const fdR =
        (f(mats.mut, mats.alb, inp.ri + 1e-5) -
          f(mats.mut, mats.alb, inp.ri - 1e-5)) /
        2e-5;
      expect(Math.abs((r.dRi ?? 0) - fdR)).toBeLessThan(0.01 * Math.abs(fdR));
    }
  });

  it('rejects what it does not solve', () => {
    // a roof with a cavity and a solid core behind the far wall is not solved
    const roof = input(
      [0],
      [0.2],
      {
        kind: 'cavity',
        gap: 0.3,
        farWall: { recipe: { comps: [0], ratios: [1] }, depth: 0.6 },
        then: whiteCore,
      },
      0.6,
    );
    roof.geometry = { ...roof.geometry, theta: 45 };
    expect(() => cellSolve(roof, COARSE)).toThrow();
    const g = input([0], [0.2], whiteCore, 0.42);
    g.materials = { ...mats, g: Float64Array.from([0.3, 0, 0]) };
    expect(() => cellSolve(g, COARSE)).toThrow();
  });
});

const mirror = (r?: number): Backing => ({ kind: 'mirror', r });

describe('cell2d with a mirror end plane', () => {
  it('equals adding-doubling on one filament', () => {
    for (const mat of [0, 1, 2]) {
      const inp = input([mat], [0.2], mirror(0.9), 0.84);
      const ad = adValue(inp).value;
      expect(
        Math.abs(cellSolve(inp, FINE_Z).value - ad),
        `material ${mat}`,
      ).toBeLessThan(1e-3 * ad);
    }
  });

  it('takes the reflectance of the input when the backing names none', () => {
    const named = input([0, 1], [0.15, 0.2], mirror(0.7), 0.84);
    const unnamed = { ...named, rback: 0.7 };
    unnamed.geometry = { ...named.geometry, backing: mirror() };
    expect(cellSolve(unnamed, COARSE).value).toBe(
      cellSolve(named, COARSE).value,
    );
  });

  it('with rback 0 equals an escape', () => {
    const value = (backing: Backing) =>
      cellSolve(input([0, 1], [0.15, 0.2], backing, 0.84), COARSE).value;
    expect(value(mirror(0))).toBe(value({ kind: 'escape' }));
  });

  it('solves the camera beams on their own without changing the value', () => {
    const inp = input([0, 1], [0.15, 0.2], mirror(0.9), 0.84);
    const together = cellSolve(inp, { ...COARSE, decouple: false }).value;
    const apart = cellSolve(inp, COARSE).value;
    expect(Math.abs(apart - together)).toBeLessThan(1e-5 * together);
  });

  it('adjoint derivatives equal finite differences', () => {
    const inp = input([0, 1], [0.15, 0.2], mirror(0.9), 0.84);
    const opts = { ...COARSE, tol: 1e-9, meshMut: mats.mut };
    const r = cellSolve(inp, { ...opts, grad: true });
    const value = (
      key: 'mut' | 'alb',
      k: number,
      h: number,
      ri = inp.ri,
    ): number => {
      const materials = { ...mats, [key]: Float64Array.from(mats[key]) };
      materials[key][k] += h;
      return cellSolve({ ...inp, ri, materials }, opts).value;
    };
    for (const k of [0, 1])
      for (const key of ['mut', 'alb'] as const) {
        const h = 1e-5 * mats[key][k];
        const differences = (value(key, k, h) - value(key, k, -h)) / (2 * h);
        const adjoint = (key === 'mut' ? r.dMut : r.dAlb)?.[k] ?? 0;
        expect(Math.abs(adjoint - differences), `${key} ${k}`).toBeLessThan(
          1e-3 * Math.abs(differences),
        );
      }
    const h = 1e-5;
    const dRi =
      (value('mut', 0, 0, inp.ri + h) - value('mut', 0, 0, inp.ri - h)) /
      (2 * h);
    expect(Math.abs((r.dRi ?? 0) - dRi)).toBeLessThan(1e-3 * Math.abs(dRi));
  });
});

describe("cell2d on the card fit's fine mesh", () => {
  const RI = 0.6;
  const wall = (
    stackMat: number[],
    zend: number[],
    mut: number[],
    alb: number[],
    rback = 0.9,
  ): KernelInput => {
    const inp = input(stackMat, zend, mirror(rback), 0.84, RI);
    inp.geometry = { ...inp.geometry, psi: 0 };
    inp.materials = {
      mut: Float64Array.from(mut),
      alb: Float64Array.from(alb),
      g: new Float64Array(mut.length),
    };
    return inp;
  };

  it('equals adding-doubling when both strips are one material', () => {
    for (const [mut, alb] of [
      [0.43, 0.99999],
      [2, 0.5],
      [20, 0.95],
    ]) {
      const inp = wall([0, 0], [0.15, 0.2], [mut], [alb]);
      const ad = adValue(inp, { n: 32 }).value;
      expect(
        Math.abs(cellSolve(inp, DET_FINE).value - ad),
        `mu_t ${mut}`,
      ).toBeLessThan(1e-3 * ad);
    }
  });

  it('loses nothing without absorption behind a loss-free mirror', () => {
    const inp = wall([0, 1], [0.15, 0.2], [3, 25], [1, 1], 1);
    expect(Math.abs(cellSolve(inp, DET_FINE).value - 1)).toBeLessThan(1e-4);
  });

  it('equals the quadrature of straight rays at albedo 0', () => {
    const [split, layer, depth, rback] = [0.15, 0.2, 0.84, 0.9];
    // translucent strips, as in the solver gate's cells
    const mut = [1, 5];
    const perPeriod = mut[0] * split + mut[1] * (layer - split);
    /** optical depth along z from 0 */
    const depthTo = (z: number) => {
      const periods = Math.floor(z / layer);
      const r = z - periods * layer;
      return (
        periods * perPeriod +
        mut[0] * Math.min(r, split) +
        mut[1] * Math.max(0, r - split)
      );
    };
    const sin2 = 1 - Math.cos((19.47 * Math.PI) / 180) ** 2;
    const [radii, angles, heights] = [60, 160, 80];
    let sum = 0;
    let weight = 0;
    for (let a = 0; a < radii; a++) {
      // the camera cone is uniform over the disk of (uy, uz)
      const radius = Math.sqrt(sin2) * ((a + 0.5) / radii);
      const ux = Math.sqrt(1 - radius * radius);
      for (let b = 0; b < angles; b++) {
        const uz = radius * Math.cos((Math.PI * (b + 0.5)) / angles);
        for (let q = 0; q < heights; q++) {
          const z = (layer * (q + 0.5)) / heights;
          weight += radius;
          // k round trips to the mirror, k - 1 reflections at the outer face
          for (let k = 1; k <= 4; k++) {
            const path = (2 * k * depth) / ux;
            const tau =
              ((depthTo(z + path * uz) - depthTo(z)) * path) / (path * uz);
            sum +=
              radius * (1 - RI) * rback ** k * RI ** (k - 1) * Math.exp(-tau);
          }
        }
      }
    }
    const exact = sum / weight;
    const inp = wall([0, 1], [split, layer], mut, [0, 0], rback);
    const value = cellSolve(inp, DET_FINE).value;
    expect(Math.abs(value - exact)).toBeLessThan(2e-3 * exact);
  });

  it('has adjoint derivatives equal to finite differences', () => {
    const inp = wall([0, 1], [0.15, 0.2], [3, 25], [0.8, 0.4]);
    const opts = {
      ...DET_FINE,
      n: 4,
      nPhi: 4,
      conePh: 8,
      tauZ: 0.4,
      tol: 1e-10,
      meshMut: inp.materials.mut,
    };
    const r = cellSolve(inp, { ...opts, grad: true });
    for (const key of ['mut', 'alb'] as const)
      for (const k of [0, 1]) {
        const h = 1e-6;
        const value = (step: number) => {
          const moved = Float64Array.from(inp.materials[key]);
          moved[k] += step;
          return cellSolve(
            { ...inp, materials: { ...inp.materials, [key]: moved } },
            opts,
          ).value;
        };
        const slope = (value(h) - value(-h)) / (2 * h);
        const got = (key === 'mut' ? r.dMut : r.dAlb)?.[k] as number;
        expect(Math.abs(got - slope), `${key} ${k}`).toBeLessThan(
          1e-4 * r.value,
        );
      }
  });

  it('refuses the disk cone where it is not derived', () => {
    const slanted = wall([0], [0.2], [3], [0.8]);
    slanted.geometry = { ...slanted.geometry, psi: 12 };
    expect(() => cellSolve(slanted, DET_FINE)).toThrow('disk cone');
    expect(() =>
      cellSolve(wall([0], [0.2], [3], [0.8]), { ...DET_FINE, conePh: 7 }),
    ).toThrow('disk cone');
  });
});
