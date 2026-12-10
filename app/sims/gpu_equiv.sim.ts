// Equivalence of the WebGPU photon kernel with the CPU kernel on the representative configurations of
// tests/helpers/gpuEquiv.ts: z of every tally (difference over combined Monte Carlo sd), max |z| and chi-square.
// Env: PHOTONS (1000000), THREADS (photons / 16), SEED (1), ONLY (substring of a configuration name).
// Needs a WebGPU adapter (the `webgpu` package: Metal, Vulkan or D3D12).
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';

// vitest swallows console output when Dawn is loaded: also append to LOG
const log = (s: string) => {
  console.log(s);
  if (process.env.LOG) appendFileSync(process.env.LOG, s + '\n');
};
import { createGpuKernel } from '../src/lib/lightmodel/v2/gpu/kernelGpu';
import { nodeGpu } from '../src/lib/lightmodel/v2/gpu/gpuNode';
import {
  compareConfig,
  equivConfigs,
  tallyName,
} from '../tests/helpers/gpuEquiv';
import { chi2Sf } from '../tests/helpers/stats';

it('gpu equivalence', async () => {
  const gpuApi = await nodeGpu();
  if (!gpuApi) throw new Error('no WebGPU adapter');
  const gpu = (await createGpuKernel(gpuApi))!;
  const photons = Number(process.env.PHOTONS ?? 1_000_000);
  const threads = Number(process.env.THREADS ?? photons / 16);
  const seed = Number(process.env.SEED ?? 1);
  log(`adapter ${gpu.adapterInfo}; ${photons} photons, ${threads} threads`);
  let all = 0;
  let nAll = 0;
  let worstAll = 0;
  for (const c of equivConfigs(photons, seed * 7919)) {
    if (process.env.ONLY && !c.name.includes(process.env.ONLY)) continue;
    const t0 = performance.now();
    const r = await compareConfig(
      gpu,
      c,
      seed * 11 + 1,
      seed * 13 + 100000,
      threads,
    );
    all += r.chi2;
    nAll += r.n;
    worstAll = Math.max(worstAll, r.maxAbsZ);
    const nm = c.input.materials.mut.length;
    if (process.env.VERBOSE)
      log(
        r.zs
          .map((q) => `${tallyName(q.index, nm)}:${q.z.toFixed(1)}`)
          .join(' '),
      );
    log(
      `${r.name.padEnd(28)} n=${String(r.n).padStart(3)} max|z|=${r.maxAbsZ.toFixed(2)} chi2=${r.chi2.toFixed(1)} p=${chi2Sf(r.chi2, r.n).toFixed(3)} worst[${r.worst.index}] cpu=${r.worst.cpu.toPrecision(6)} gpu=${r.worst.gpu.toPrecision(6)} sd=${r.worst.sd.toPrecision(3)} (${((performance.now() - t0) / 1000).toFixed(1)} s)`,
    );
  }
  log(
    `TOTAL n=${nAll} max|z|=${worstAll.toFixed(2)} chi2=${all.toFixed(1)} p=${chi2Sf(all, nAll).toFixed(3)}`,
  );
  gpu.destroy();
}, 3_600_000);
