// CPU side of the GPU benchmark: runs the shipped kernel (lightmodel/v2/kernel.ts) on one reference case per message.
import { runKernel } from '../lib/lightmodel/v2/kernel';
import type { KernelInput, ObsGeometry } from '../lib/lightmodel/v2/types';

interface Stk {
  mat: number[];
  zend: number[];
}
export interface CaseJson {
  name: string;
  geometry: ObsGeometry;
  stack: Stk;
  farStack?: Stk;
  materials: { mut: number[]; alb: number[]; g: number[] };
  ri: number;
  ref: { value: number; se: number; photons: number };
}
export interface CpuJob {
  id: number;
  c: CaseJson;
  photons: number;
  seed: number;
}
export interface CpuResult {
  id: number;
  value: number;
  variance: number;
  steps: number;
  ms: number;
}

const stk = (s: Stk) => ({
  mat: Int32Array.from(s.mat),
  zend: Float64Array.from(s.zend),
});

self.onmessage = (e: MessageEvent<CpuJob>) => {
  const { id, c, photons, seed } = e.data;
  const inp: KernelInput = {
    geometry: c.geometry,
    stack: stk(c.stack),
    materials: {
      mut: Float64Array.from(c.materials.mut),
      alb: Float64Array.from(c.materials.alb),
      g: Float64Array.from(c.materials.g),
    },
    ri: c.ri,
    photons,
    seed,
  };
  if (c.farStack) inp.farStack = stk(c.farStack);
  const t0 = performance.now();
  const o = runKernel(inp);
  const r: CpuResult = {
    id,
    value: o.value,
    variance: o.variance ?? 0,
    steps: o.steps,
    ms: performance.now() - t0,
  };
  self.postMessage(r);
};
