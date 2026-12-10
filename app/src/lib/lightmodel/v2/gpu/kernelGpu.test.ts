// The WebGPU photon kernel against the WebAssembly kernel: every tally within Monte Carlo noise (z-test), and a fixed
// seed gives the same tallies every time. Skipped when no WebGPU adapter is available (CI has none).
import { describe, expect, it } from 'vitest';
import { chi2Sf } from '../../../../../tests/helpers/stats';
import {
  compareConfig,
  equivConfigs,
} from '../../../../../tests/helpers/gpuEquiv';
import { prepareKernel } from '../kernel';
import { createGpuKernel } from './kernelGpu';
import { nodeGpu } from './gpuNode';

const gpuApi = await nodeGpu();
const gpu = gpuApi ? await createGpuKernel(gpuApi) : null;

describe.skipIf(!gpu)('WebGPU kernel', () => {
  const photons = 200_000;
  const threads = photons / 16;
  const configs = equivConfigs(
    photons,
    7,
    /^(F:wall solo|F:skinK mix|T:top mix|T:wedgeW solo|F:roofF solo \+planes \+anchor|F:wall solo clear)$/,
  );

  it('has the configurations', () => {
    expect(configs.length).toBe(6);
  });

  it('agrees with the CPU kernel on every tally (z-test)', async () => {
    let chi2 = 0;
    let n = 0;
    for (const [i, c] of configs.entries()) {
      const r = await compareConfig(gpu!, c, 11 + i, 4001 + i, threads);
      // single runs: heavy-tailed score sums reach |z| of 4 now and then (see sims/gpu_equiv_reps.sim.ts), 5 is a bug
      expect(r.maxAbsZ, `${c.name} worst tally ${r.worst.index}`).toBeLessThan(
        5,
      );
      chi2 += r.chi2;
      n += r.n;
    }
    expect(chi2Sf(chi2, n), `chi2 ${chi2} over ${n} tallies`).toBeGreaterThan(
      1e-4,
    );
  }, 300_000);

  it('is deterministic for a fixed seed', async () => {
    const input = prepareKernel({ ...configs[0].input, seed: 99 }).input;
    const a = await gpu!.tallies(input, threads);
    const b = await gpu!.tallies(input, threads);
    expect(Array.from(b)).toEqual(Array.from(a));
    const c = await gpu!.tallies(
      prepareKernel({ ...configs[0].input, seed: 100 }).input,
      threads,
    );
    expect(c[0]).not.toBe(a[0]);
  });
});
