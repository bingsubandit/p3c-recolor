// One channel of one wall observation, solved without noise, with its slopes. A row job is plain data and
// `solveRow` is pure, so rows can be solved on any number of workers in any order: the fit sums them by index.
import { adValue } from '../v2/ad';
import { cellSolve, type CellOptions } from '../v2/cell2d';
import type { KernelInput } from '../v2/types';

/** Polar nodes of adding-doubling for single-filament walls. */
const AD_NODES = { n: 16 };
/** Central-difference steps of the adding-doubling slopes: relative in mu_t, absolute in albedo. */
const AD_MUT_STEP = 1e-4;
const AD_ALB_STEP = 1e-6;

export interface RowJob {
  input: KernelInput;
  /** the material of a single-filament wall (adding-doubling); absent: a mix, solved on the cell */
  solo?: number;
  /** mesh and ordinates of the cell solver */
  cell: CellOptions;
  /** the value is enough (the slopes come back as zeros) */
  valueOnly?: boolean;
}

export interface RowResult {
  value: number;
  /** d value / d mu_t and d albedo per material of the input */
  dMut: Float64Array;
  dAlb: Float64Array;
}

/** Value of a single-filament wall with material `k` set to `mut` and `alb`. */
export function soloValue(
  input: KernelInput,
  k: number,
  mut: number,
  alb: number,
): number {
  const materials = {
    mut: Float64Array.from(input.materials.mut),
    alb: Float64Array.from(input.materials.alb),
    g: input.materials.g,
  };
  materials.mut[k] = mut;
  materials.alb[k] = alb;
  return adValue({ ...input, materials }, AD_NODES).value;
}

/** d value / d mu_t and d value / d albedo of a single-filament wall. */
export function soloSlopes(
  input: KernelInput,
  k: number,
): { dMut: number; dAlb: number } {
  const mut = input.materials.mut[k];
  const alb = input.materials.alb[k];
  const h = AD_MUT_STEP * mut;
  const lo = Math.max(0, alb - AD_ALB_STEP);
  const hi = Math.min(1, alb + AD_ALB_STEP);
  return {
    dMut:
      (soloValue(input, k, mut + h, alb) - soloValue(input, k, mut - h, alb)) /
      (2 * h),
    dAlb:
      (soloValue(input, k, mut, hi) - soloValue(input, k, mut, lo)) / (hi - lo),
  };
}

export function solveRow({ input, solo, cell, valueOnly }: RowJob): RowResult {
  const n = input.materials.mut.length;
  const dMut = new Float64Array(n);
  const dAlb = new Float64Array(n);
  if (solo === undefined) {
    const r = cellSolve(input, { ...cell, grad: !valueOnly });
    return { value: r.value, dMut: r.dMut ?? dMut, dAlb: r.dAlb ?? dAlb };
  }
  if (!valueOnly) {
    const slopes = soloSlopes(input, solo);
    dMut[solo] = slopes.dMut;
    dAlb[solo] = slopes.dAlb;
  }
  return { value: adValue(input, AD_NODES).value, dMut, dAlb };
}

/** Solves rows and returns the results in the order of the jobs. */
export type RowSolver = (jobs: RowJob[]) => RowResult[] | Promise<RowResult[]>;

export const solveRowsHere: RowSolver = (jobs) => jobs.map(solveRow);
