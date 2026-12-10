// The GPU kernel backend (opt-in): runs the photon kernels of a batch on a WebGPU device. Created through
// `createGpuBackend`, which checks that an adapter exists and that the device reproduces the CPU kernel on two small
// reference runs; when either fails it warns and returns null, so the caller falls back to the CPU backend.
import type { KernelBackend } from '../backend';
import { prepareKernel, runKernel } from '../kernel';
import type { Backing, KernelInput, KernelStack } from '../types';
import { createGpuKernel, type GpuKernel } from './kernelGpu';

export interface GpuBackend extends KernelBackend {
  readonly name: 'gpu';
  readonly adapterInfo: string;
  destroy(): void;
}

const MATS = {
  mut: Float64Array.from([22, 40, 9]),
  alb: Float64Array.from([0.96, 0.5, 0.85]),
  g: Float64Array.from([0.1, 0, 0.3]),
};
const STACK: KernelStack = {
  mat: Int32Array.from([0, 2, 1]),
  zend: Float64Array.from([0.07, 0.14, 0.2]),
};
const BACKING: Backing = { kind: 'mirror', r: 0.9 };

/** Two reference runs: a wall and a top, with the gradients on, so the paths and the tallies of both modes are used. */
function selfTestInputs(photons: number): KernelInput[] {
  const mk = (mode: 'face' | 'top', theta: number): KernelInput => ({
    geometry: {
      mode,
      theta,
      psi: 10,
      depth: 1.2,
      layer: 0.2,
      backing: BACKING,
    },
    stack: STACK,
    farStack: STACK,
    materials: MATS,
    ri: 0.5,
    rback: 0.9,
    photons,
    seed: 3,
    grad: {
      mut: true,
      alb: true,
      g: true,
      ri: true,
      rback: false,
      lambert: false,
    },
  });
  return [mk('face', 90), mk('top', 0)];
}

/** True when the device's outputs match the CPU kernel's within Monte Carlo noise (5 combined standard deviations). */
export async function gpuSelfTest(
  gpu: GpuKernel,
  photons = 60_000,
): Promise<{ ok: boolean; detail: string }> {
  const inputs = selfTestInputs(photons);
  const g = await gpu.runBatch(inputs.map(prepareKernel));
  const lines: string[] = [];
  let ok = true;
  inputs.forEach((inp, i) => {
    const c = runKernel(inp);
    const sd = Math.sqrt((c.variance ?? 0) + (g[i].variance ?? 0));
    const z = sd > 0 ? Math.abs(c.value - g[i].value) / sd : Infinity;
    const stepRatio = g[i].steps / c.steps;
    const good =
      Number.isFinite(g[i].value) &&
      g[i].value > 0 &&
      z < 5 &&
      Math.abs(stepRatio - 1) < 0.05;
    ok &&= good;
    lines.push(
      `run ${i}: cpu ${c.value.toFixed(5)} gpu ${g[i].value.toFixed(5)} z ${z.toFixed(2)} steps ${stepRatio.toFixed(3)}`,
    );
  });
  return { ok, detail: lines.join('; ') };
}

/** The GPU backend on `gpu` (default `navigator.gpu`), or null (with a console warning) when it cannot be used. */
export async function createGpuBackend(
  gpu?: GPU,
  opts: { photonsPerThread?: number } = {},
): Promise<GpuBackend | null> {
  const api =
    gpu ?? (typeof navigator !== 'undefined' ? navigator.gpu : undefined);
  if (!api) {
    console.warn('GPU backend: WebGPU is not available, using the CPU kernel');
    return null;
  }
  let kernel: GpuKernel | null = null;
  try {
    kernel = await createGpuKernel(api, opts);
    if (!kernel) {
      console.warn('GPU backend: no WebGPU adapter, using the CPU kernel');
      return null;
    }
    const t = await gpuSelfTest(kernel);
    if (!t.ok) {
      console.warn(
        `GPU backend: self-test failed (${t.detail}), using the CPU kernel`,
      );
      kernel.destroy();
      return null;
    }
  } catch (e) {
    console.warn(`GPU backend: ${String(e)}, using the CPU kernel`);
    kernel?.destroy();
    return null;
  }
  const k = kernel;
  return {
    name: 'gpu',
    adapterInfo: k.adapterInfo,
    runBatch: (inputs) => k.runBatch(inputs.map(prepareKernel)),
    destroy: () => k.destroy(),
  };
}
