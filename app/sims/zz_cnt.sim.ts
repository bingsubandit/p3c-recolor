import { it } from 'vitest';
import { createGpuKernel } from '../src/lib/lightmodel/v2/gpu/kernelGpu';
import { nodeGpu } from '../src/lib/lightmodel/v2/gpu/gpuNode';
import { equivConfigs } from '../tests/helpers/gpuEquiv';
import { prepareKernel } from '../src/lib/lightmodel/v2/kernel';
it('cnt', async () => {
  const gpu = (await createGpuKernel((await nodeGpu())!))!;
  const N = 400_000;
  const base = equivConfigs(N, 3, /^F:roofF solo \+planes$/)[0].input;
  const inp = { ...base, interfaces: { rLayer: 0, rLoop: 0.05, loopWidth: base.interfaces?.loopWidth } };
  const t = await gpu.tallies(prepareKernel({ ...inp, seed: 60 }).input, N / 16);
  console.log(`CNT per photon: layer ${(t[14] / N).toFixed(3)} loop ${(t[15] / N).toFixed(3)} region/split ${(t[3] / N).toFixed(3)} none ${(t[4] / N).toFixed(3)} steps ${(t[5] / N).toFixed(3)}`);
  gpu.destroy();
}, 600000);
