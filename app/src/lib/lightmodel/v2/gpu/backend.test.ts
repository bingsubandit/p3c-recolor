// The GPU backend: self-test, fallback to the CPU, batch determinism and reduction accuracy. The device tests are
// skipped when no WebGPU adapter is available (CI has none).
import { describe, expect, it, vi } from 'vitest';
import { equivConfigs } from '../../../../../tests/helpers/gpuEquiv';
import {
  evalRequest,
  evalRequestBatch,
} from '../../../calibration/fitv2/evalcore';
import { runFitV2 } from '../../../calibration/fitv2/run';
import { prepareKernel } from '../kernel';
import { createGpuBackend, gpuSelfTest } from './backend';
import { nodeGpu } from './gpuNode';
import { createGpuKernel } from './kernelGpu';

const gpuApi = await nodeGpu();
const kernel = gpuApi ? await createGpuKernel(gpuApi) : null;

describe('GPU backend fallback', () => {
  it('returns null with a warning when there is no WebGPU', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const noAdapter = { requestAdapter: async () => null } as unknown as GPU;
    expect(await createGpuBackend(noAdapter)).toBeNull();
    expect(await createGpuBackend({} as GPU)).toBeNull();
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it("runFitV2 with backend 'gpu' and no adapter warns and runs the CPU fit", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const noAdapter = { requestAdapter: async () => null } as unknown as GPU;
    const { priorModel } =
      await import('../../../../../tests/helpers/simObsV3');
    const opts = {
      blackModel: 'patch' as const,
      photons: 200,
      maxIter: 0,
      workers: 0,
    };
    const cpu = await runFitV2(priorModel(), [], opts);
    const fb = await runFitV2(priorModel(), [], {
      ...opts,
      backend: 'gpu',
      gpu: noAdapter,
    });
    expect(warn).toHaveBeenCalled();
    expect(fb.cost).toEqual(cpu.cost);
    warn.mockRestore();
  });
});

describe.skipIf(!kernel)('GPU backend on a device', () => {
  const configs = equivConfigs(
    40_000,
    3,
    /^(F:wall mix|F:skinK mix \+tail|T:top mix)$/,
  );

  it('passes its self-test', async () => {
    const t = await gpuSelfTest(kernel!);
    expect(t.ok, t.detail).toBe(true);
    const b = await createGpuBackend(gpuApi!);
    expect(b).not.toBeNull();
    b!.destroy();
  }, 120_000);

  it('a batch gives the same tallies as the runs alone, and the same on every call', async () => {
    const inputs = configs.map(
      (c) => prepareKernel({ ...c.input, seed: 5 }).input,
    );
    const batch = await kernel!.batchTallies(inputs);
    const again = await kernel!.batchTallies(inputs);
    expect(batch.map((t) => Array.from(t))).toEqual(
      again.map((t) => Array.from(t)),
    );
    for (const [i, input] of inputs.entries()) {
      const alone = await kernel!.batchTallies([input]);
      expect(Array.from(alone[0])).toEqual(Array.from(batch[i]));
    }
  }, 300_000);

  it('the on-device thread sum matches the host sum of the partial tallies', async () => {
    const input = prepareKernel({ ...configs[0].input, seed: 9 }).input;
    const [dev] = await kernel!.batchTallies([input]);
    const { part, stride } = await kernel!.partials(input, 1024);
    const host = new Float64Array(stride);
    for (let t = 0; t < 1024; t++)
      for (let i = 0; i < stride; i++) host[i] += part[t * stride + i];
    const [dev2] = await kernel!.batchTallies([input], 1024);
    let scale = 0;
    for (const v of host) scale = Math.max(scale, Math.abs(v));
    for (let i = 0; i < stride; i++)
      expect(Math.abs(dev2[i] - host[i])).toBeLessThan(1e-5 * scale);
    expect(dev.length).toBe(stride);
  }, 120_000);

  it('evalRequestBatch on the GPU agrees with the CPU within noise', async () => {
    const b = (await createGpuBackend(gpuApi!))!;
    const { priorModel } =
      await import('../../../../../tests/helpers/simObsV3');
    const { plateSurfaces } =
      await import('../../../../../tests/helpers/gpuEquiv');
    const s = plateSurfaces().find((x) => /^F:wall mix/.test(x.id))!;
    const req = {
      model: priorModel(),
      items: [{ recipe: s.recipe, geometry: s.geometry, seed: 4 }],
      photons: 200_000,
      grad: false,
    };
    const g = (await evalRequestBatch(req, b))[0];
    const c = evalRequest(req)[0];
    b.destroy();
    for (let ch = 0; ch < 3; ch++) {
      const sd = Math.sqrt(g.variance[ch] + c.variance[ch]);
      expect(Math.abs(g.value[ch] - c.value[ch])).toBeLessThan(5 * sd);
    }
  }, 120_000);
});
