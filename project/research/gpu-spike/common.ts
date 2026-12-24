import fixture from '../tests/fixtures/kernel_v2_ref.json' with { type: 'json' };
import type { KernelInput, ObsGeometry } from '../src/lib/lightmodel/v2/types';
export interface RefCase {
  name: string;
  geometry: ObsGeometry;
  stack: { mat: number[]; zend: number[] };
  farStack?: { mat: number[]; zend: number[] };
  materials: { mut: number[]; alb: number[]; g: number[] };
  ri: number;
  ref: { value: number; se: number; photons: number };
}
export const cases = (fixture as any).cases as RefCase[];
export function input(
  c: RefCase,
  photons: number,
  seed: number,
  extra: Partial<KernelInput> = {},
): KernelInput {
  const stk = (s: { mat: number[]; zend: number[] }) => ({
    mat: Int32Array.from(s.mat),
    zend: Float64Array.from(s.zend),
  });
  return {
    geometry: c.geometry,
    stack: stk(c.stack),
    farStack: c.farStack ? stk(c.farStack) : undefined,
    materials: {
      mut: Float64Array.from(c.materials.mut),
      alb: Float64Array.from(c.materials.alb),
      g: Float64Array.from(c.materials.g),
    },
    ri: c.ri,
    photons,
    seed,
    ...extra,
  };
}
