import { describe, expect, it } from 'vitest';
import { adEnclosure, adValue } from './ad';
import { backingFor, enclosureBackingFor, topDepth } from './backing';
import {
  faceAreas,
  fParallel,
  fPerpendicular,
  sheetMedium,
  solveEnclosure,
  viewFactors,
} from './enclosure';
import { buildKernelInput } from './predict';
import type { Backing, ModelV2, ObsGeometry, PrintGeometry } from './types';

const boxes = [
  { size: 20, height: 18.4 },
  { size: 5, height: 30 },
  { size: 40, height: 2 },
];

describe('box view factors', () => {
  it('reciprocity and the summation rule', () => {
    for (const g of boxes) {
      const F = viewFactors(g);
      const A = faceAreas(g);
      for (let i = 0; i < 6; i++) {
        expect(F[i].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
        for (let j = 0; j < 6; j++)
          expect(A[i] * F[i][j]).toBeCloseTo(A[j] * F[j][i], 10);
      }
    }
  });
  it('a cube has 1/5 to every other face (symmetry)', () => {
    const F = viewFactors({ size: 3, height: 3 });
    for (let i = 0; i < 6; i++)
      for (let j = 0; j < 6; j++)
        if (i !== j && F[i][j] !== 0.2 && !(F[i][j] > 0.19 && F[i][j] < 0.21))
          throw new Error(`F[${i}][${j}] = ${F[i][j]}`);
    expect(F[0][1]).toBeCloseTo(0.19982, 4);
    expect(F[0][2]).toBeCloseTo(0.20004, 4);
  });
  it('perpendicular factor against midpoint quadrature of the defining integral', () => {
    // plate z in [0,1] x [0, l=1] at x = 0... surface 1: y in [0,l], t in [0,z] on the plane x=0 (t = distance from
    // the shared edge); surface 2: y in [0,l], s in [0,w] on the plane t=0 (s = distance from the edge)
    const l = 1.3;
    const z = 0.7;
    const w = 2.1;
    const n = 22;
    let sum = 0;
    for (let a = 0; a < n; a++)
      for (let b = 0; b < n; b++)
        for (let c = 0; c < n; c++)
          for (let d = 0; d < n; d++) {
            const y1 = ((a + 0.5) / n) * l;
            const t = ((b + 0.5) / n) * z;
            const y2 = ((c + 0.5) / n) * l;
            const s = ((d + 0.5) / n) * w;
            // points (0, y1, t) and (s, y2, 0); normals along x and z
            const dx = s;
            const dy = y2 - y1;
            const dz = -t;
            const r2 = dx * dx + dy * dy + dz * dz;
            sum += (s * t) / (Math.PI * r2 * r2);
          }
    const area1 = l * z;
    const dA = (l / n) * (z / n) * (l / n) * (w / n);
    // cos1 cos2 / (pi r^2) with cos1 = dx / r, cos2 = t / r
    const F = (sum * dA) / area1;
    expect(fPerpendicular(l, z, w)).toBeCloseTo(F, 2);
  });
  it('parallel plates: infinite limit to 1, far limit to a^2 b^2 / (pi a b c^2) ~ A/(pi c^2)', () => {
    expect(fParallel(1e4, 1e4, 1)).toBeGreaterThan(0.999);
    expect(fParallel(1, 1, 100)).toBeCloseTo(1 / (Math.PI * 1e4), 7);
  });
});

describe('solveEnclosure', () => {
  const g = { size: 20, height: 18.4 };
  it('conserves energy: returned + surface losses + medium = 1', () => {
    for (const rho of [
      [0.9, 0.3, 0.3, 0.3, 0.3],
      [0.05, 0.05, 0.05, 0.05, 0.05],
      [1, 0.6, 0.2, 0.9, 0.4],
    ])
      for (const med of [
        undefined,
        { mut: 0.0625, omega: 0.7 },
        { mut: 0.3, omega: 0 },
        { mut: 2, omega: 1 },
      ]) {
        const r = solveEnclosure(g, rho, med);
        expect(r.reflectance + r.surfaces + r.medium).toBeCloseTo(1, 12);
        expect(r.medium).toBeGreaterThan(-1e-12);
        expect(r.reflectance).toBeGreaterThanOrEqual(0);
        expect(r.reflectance).toBeLessThanOrEqual(1);
      }
  });
  it('no absorption anywhere: everything comes back (also through a medium)', () => {
    const ones = [1, 1, 1, 1, 1];
    expect(solveEnclosure(g, ones).reflectance).toBeCloseTo(1, 12);
    expect(
      solveEnclosure(g, ones, { mut: 0.5, omega: 1 }).reflectance,
    ).toBeCloseTo(1, 12);
  });
  it('absorbing surfaces and no medium: nothing comes back', () => {
    expect(solveEnclosure(g, [0, 0, 0, 0, 0]).reflectance).toBeCloseTo(0, 12);
  });
  it('infinite lateral size, empty: the reflectance of the bottom (planar cavity)', () => {
    for (const rb of [0.05, 0.4, 0.9]) {
      const r = solveEnclosure({ size: 1e5, height: 10 }, [rb, 0, 0, 0, 0]);
      expect(r.reflectance).toBeCloseTo(rb, 3);
    }
  });
  it('sanity ordering between the K-like and W-like limits, and monotone in the walls', () => {
    const k = solveEnclosure(g, [0.05, 0.05, 0.05, 0.05, 0.05]).reflectance;
    const w = solveEnclosure(g, [0.9, 0.9, 0.9, 0.9, 0.9]).reflectance;
    const mixed = solveEnclosure(g, [0.9, 0.05, 0.05, 0.05, 0.05]).reflectance;
    expect(k).toBeGreaterThan(0);
    expect(k).toBeLessThan(mixed);
    expect(mixed).toBeLessThan(w);
    expect(w).toBeLessThan(1);
    // a participating medium with absorption lowers it; the dry case is the upper bound
    const wet = solveEnclosure(g, [0.9, 0.9, 0.9, 0.9, 0.9], {
      mut: 0.0625,
      omega: 0.5,
    }).reflectance;
    expect(wet).toBeLessThan(w);
  });
  it('medium thinning to zero gives the dry enclosure', () => {
    const rho = [0.8, 0.4, 0.4, 0.4, 0.4];
    const dry = solveEnclosure(g, rho).reflectance;
    expect(
      solveEnclosure(g, rho, { mut: 1e-9, omega: 0.9 }).reflectance,
    ).toBeCloseTo(dry, 6);
  });
});

describe('random-sheet medium', () => {
  it('mean free chord 4(1 - phi)/S with S = 2 phi / w: about 16 mm at 5 %', () => {
    const m = sheetMedium(0.05, 0.42, 0, 0);
    expect(1 / m.mut).toBeCloseTo((2 * 0.95 * 0.42) / 0.05, 10);
    expect(1 / m.mut).toBeCloseTo(15.96, 2);
  });
  it('a transmitting sheet is a null event; albedo is R / (1 - T)', () => {
    const m = sheetMedium(0.05, 0.42, 0.3, 0.5);
    expect(m.mut).toBeCloseTo(0.5 / 15.96, 10);
    expect(m.omega).toBeCloseTo(0.6, 12);
    expect(sheetMedium(0.05, 0.42, 0, 1).mut).toBe(0);
    expect(sheetMedium(0, 0.42, 0.3, 0.5).mut).toBe(0);
  });
});

// A small model: the same as predict.test.ts
const small = (): ModelV2 => ({
  family: 'v2',
  filaments: [
    { mut: [4, 6, 9], alb: [0.9, 0.85, 0.7], g: 0.1 },
    { mut: [12, 10, 8], alb: [0.5, 0.6, 0.7], g: 0.2 },
    { mut: [30, 28, 26], alb: [0.2, 0.25, 0.3], g: 0 },
    { mut: [20, 22, 25], alb: [0.95, 0.9, 0.85], g: 0.3 },
  ],
  ri: 0.6,
  interior: { kind: 'cavity' },
  layer: 0.2,
  depth: 1.2,
  blackModel: 'physical',
  black: { dK: 0.002, dC: 0.002, hW: 0.1, hC: 0.3 },
  dark: [2],
  white: [3],
});
const pg: PrintGeometry = {
  wallLoops: 3,
  lineWidth: 0.42,
  infillDensity: 0.05,
  topShellLayers: 5,
  bottomShellLayers: 3,
  layer: 0.2,
  partThickness: 20,
};
const recipe = { comps: [0], ratios: [1] };
const topGeom = (backing: Backing): ObsGeometry => ({
  mode: 'top',
  theta: 0,
  psi: 0,
  depth: topDepth(pg),
  layer: pg.layer,
  backing,
});
const val = (backing: Backing, ch = 0) =>
  adValue(buildKernelInput(small(), recipe, topGeom(backing), ch, 1, 1).input);
type Enc = Extract<Backing, { kind: 'enclosure' }>;
const enc = (over: Partial<Enc> = {}): Enc => ({
  ...(enclosureBackingFor(pg, recipe) as Enc),
  ...over,
});

describe('enclosure backing (AD)', () => {
  it('geometry from the print settings: 20 mm default, height = thickness - top - bottom', () => {
    const b = enclosureBackingFor({ ...pg, partThickness: undefined }, recipe);
    expect(b).toMatchObject({ kind: 'enclosure', size: 20, density: 0.05 });
    if (b.kind === 'enclosure') {
      expect(b.height).toBeCloseTo(20 - 1 - 0.6, 12);
      expect(b.wallDepth).toBeCloseTo(1.26, 12);
      expect(b.bottomDepth).toBeCloseTo(0.6, 12);
    }
  });
  it('the default backing is unchanged (an option, not the default)', () => {
    expect(backingFor(pg, 'top', recipe, { kind: 'cavity' }).kind).toBe(
      'infill',
    );
    expect(
      backingFor({ ...pg, infillDensity: 0 }, 'top', recipe, {
        kind: 'cavity',
      }).kind,
    ).toBe('cavity');
  });
  it('infinite size, no infill: the planar cavity (diffuse vs cone-resolved light within 0.02)', () => {
    for (const ch of [0, 1, 2]) {
      const e = val(enc({ size: 1e6, density: 0 }), ch).value;
      const p = val(
        backingFor({ ...pg, infillDensity: 0 }, 'top', recipe, {
          kind: 'cavity',
        }),
        ch,
      ).value;
      expect(Math.abs(e - p)).toBeLessThan(0.02);
    }
  });
  it('Lambert reflectance within [0, 1]; a lossless enclosure returns everything', () => {
    const inp = buildKernelInput(small(), recipe, topGeom(enc()), 0, 1, 1)
      .input;
    const r = adEnclosure(inp, enc());
    expect(r).toBeGreaterThan(0);
    expect(r).toBeLessThan(1);
    // walls thick and non-absorbing (albedo 1), bed perfect
    const m = small();
    m.filaments[0].alb = [1, 1, 1];
    const i2 = buildKernelInput(m, recipe, topGeom(enc()), 0, 1, 1).input;
    const lossless = adEnclosure(
      i2,
      enc({
        wallDepth: 60,
        bottomDepth: 60,
        density: 0,
        then: { kind: 'lambert', r: 1 },
      }),
    );
    // adding-doubling at 16 nodes is not exactly conservative (a 60 mm conservative slab returns 0.983, not 1), and
    // the enclosure compounds that over its bounces
    expect(lossless).toBeGreaterThan(0.9);
    expect(lossless).toBeLessThanOrEqual(1 + 1e-9);
  });
  it('lies between the dark and the bright limits of the terminal', () => {
    for (const ch of [0, 1, 2]) {
      const dark = val({ kind: 'lambert', r: 0 }, ch).value;
      const bright = val({ kind: 'lambert', r: 1 }, ch).value;
      const e = val(enc(), ch).value;
      expect(e).toBeGreaterThanOrEqual(dark - 1e-9);
      expect(e).toBeLessThanOrEqual(bright + 1e-9);
    }
  });
  it('thick opaque walls and a white bed approach the planar white-backed cavity from below', () => {
    const e = val(enc({ density: 0 })).value;
    const bigW = val(enc({ density: 0, size: 1e6 })).value;
    expect(e).toBeLessThan(bigW);
  });
  it('a sparse infill changes the reflectance a little, never raises it above the empty one', () => {
    const dry = val(enc({ density: 0 })).value;
    const wet = val(enc({ density: 0.05 })).value;
    expect(wet).toBeLessThanOrEqual(dry + 1e-9);
    expect(dry - wet).toBeLessThan(0.05);
  });
});
