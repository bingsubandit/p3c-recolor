import { describe, expect, it } from 'vitest';
import { traceRoof } from '../../../../tests/helpers/roofTracer';
import { cellSolve } from './cell2d';
import { runKernel } from './kernel';
import type { KernelInput } from './types';

/** Roof (theta 45) at albedo 0 with a cavity: the value is geometry, attenuation and Fresnel branching only. */
const roof = (
  mut: number,
  ri: number,
  psi: number,
  D: number,
  G: number,
): KernelInput => ({
  geometry: {
    mode: 'face',
    theta: 45,
    psi,
    depth: D,
    layer: 0.2,
    backing: {
      kind: 'cavity',
      gap: G,
      farWall: { recipe: { comps: [0], ratios: [1] }, depth: D },
      then: { kind: 'escape' },
    },
  },
  stack: { mat: Int32Array.from([0]), zend: Float64Array.from([0.2]) },
  materials: {
    mut: Float64Array.from([mut]),
    alb: Float64Array.from([0]),
    g: Float64Array.from([0]),
  },
  ri,
  photons: 20000,
  seed: 7,
  mumax: Math.max(mut, 5),
});

const COARSE = { n: 6, nPhi: 6, coneNs: 3, conePh: 6 };
const tracer = (mut: number, ri: number, psi: number, D: number, G: number) =>
  traceRoof({ theta: 45, psi, D, G, D2: D, mut, ri, n: 10000, seed: 3 });

describe('roof cell solver against the independent ray tracer (alb 0)', () => {
  for (const [mut, ri, psi, D, G] of [
    [0.5, 0.3, 0, 0.6, 1],
    [0.5, 0.3, 0, 0.6, 0.001],
    [0.5, 0.3, 31.31, 1.26, 5.48],
    [0.5, 0.3, -45.76, 1.26, 5.48],
  ])
    it(`mut ${mut} ri ${ri} psi ${psi} D ${D} G ${G}`, () => {
      const t = tracer(mut, ri, psi, D, G);
      const c = cellSolve(roof(mut, ri, psi, D, G), COARSE).value;
      expect(Math.abs(c / t - 1)).toBeLessThan(0.05);
    });
});

describe('roof kernel against the independent ray tracer (alb 0)', () => {
  // Expected to fail until the kernel's staircase-gap handling is physical
  // (project/research/kernel-roof-gap-defect.md); passes then. Do not weaken.
  it.fails('cavity roof, gap 1 mm: kernel within 5% of the tracer', () => {
    const t = tracer(0.5, 0.3, 0, 0.6, 1);
    const k = runKernel(roof(0.5, 0.3, 0, 0.6, 1)).value;
    expect(Math.abs(k / t - 1)).toBeLessThan(0.05);
  });
  it.fails(
    'cavity roof, camera tilt -45.76 and gap 5.48 mm: kernel within 5% of the tracer',
    () => {
      const t = tracer(0.5, 0.3, -45.76, 1.26, 5.48);
      const k = runKernel(roof(0.5, 0.3, -45.76, 1.26, 5.48)).value;
      expect(Math.abs(k / t - 1)).toBeLessThan(0.05);
    },
  );
});
