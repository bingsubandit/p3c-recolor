import { it } from 'vitest';
import { createGpuKernel } from '../src/lib/lightmodel/v2/gpu/kernelGpu';
import { nodeGpu } from '../src/lib/lightmodel/v2/gpu/gpuNode';
import { equivConfigs } from '../tests/helpers/gpuEquiv';
import { prepareKernel } from '../src/lib/lightmodel/v2/kernel';
it('dbg', async () => {
  const gpu = (await createGpuKernel((await nodeGpu())!))!;
  const N = 1_000_000;
  for (const c of equivConfigs(N, 3, /^F:roofF solo( \+planes)?$/)) {
    const t = await gpu.tallies(prepareKernel({ ...c.input, seed: 50 }).input, N / 16);
    console.log(`DBG ${c.name}: steps ${t[5]} stuck ${t[15]}`);
  }
  gpu.destroy();
}, 3_600_000);
