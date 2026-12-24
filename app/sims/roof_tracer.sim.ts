// Roof check at alb 0: independent ray tracer vs kernel vs cell solver. CASES = JSON [[mut, ri, psi, D, G, theta?]].
import { it } from 'vitest';
import { cellSolve } from '../src/lib/lightmodel/v2/cell2d';
import { runKernel } from '../src/lib/lightmodel/v2/kernel';
import type { KernelInput } from '../src/lib/lightmodel/v2/types';
import { traceRoof } from '../tests/helpers/roofTracer';

const mk = (
  mut: number,
  ri: number,
  psi: number,
  D: number,
  G: number,
  theta: number,
): KernelInput => ({
  geometry: {
    mode: 'face',
    theta,
    psi,
    depth: D,
    layer: 0.2,
    backing:
      G < 0
        ? { kind: 'escape' }
        : {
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
  photons: Number(process.env.PH ?? 400000),
  seed: 7,
  mumax: Math.max(mut, 5),
});
it('roof tracer', () => {
  const cases = JSON.parse(process.env.CASES!) as number[][];
  for (const [mut, ri, psi, D, G, th] of cases) {
    const theta = th ?? 45;
    const tr = traceRoof({
      theta,
      psi,
      D,
      G,
      D2: D,
      mut,
      ri,
      n: Number(process.env.NT ?? 40000),
      seed: 3,
    });
    const inp = mk(mut, ri, psi, D, G, theta);
    const k = runKernel(inp).value;
    const t0 = performance.now();
    const c = process.env.NOCELL
      ? NaN
      : cellSolve(inp, { n: 6, nPhi: 6, coneNs: 3, conePh: 6 }).value;
    console.log(
      'TRC',
      JSON.stringify([mut, ri, psi, D, G, theta]),
      'tracer',
      tr.toExponential(4),
      'kernel',
      k.toExponential(4),
      'cell',
      c.toExponential(4),
      'cellms',
      Math.round(performance.now() - t0),
    );
  }
});
