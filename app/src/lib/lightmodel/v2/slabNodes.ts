// The thickness nodes of a wall table and how it is read (slabTable.ts fills it). No imports but types: the shader and
// its tests need only this.
import type { RGB } from '../../color';

/**
 * Thickness nodes, mm: 0, then log-spaced from SLAB_T1 to SLAB_TMAX. Below a quarter layer (0.05 mm) a printed wall
 * does not exist; 512 mm is past the diagonal of the largest supported build volume (355 x 320 x 325 mm, about 580 mm,
 * where every channel that absorbs at all has long saturated). The count keeps linear interpolation within one 8-bit
 * step of the kernel (test).
 */
export const SLAB_NODES = 40;
export const SLAB_T1 = 0.05;
export const SLAB_TMAX = 512;
/** ratio of neighbouring nodes past the first */
export const SLAB_RATIO = (SLAB_TMAX / SLAB_T1) ** (1 / (SLAB_NODES - 2));

export const slabThickness = (k: number): number =>
  k === 0 ? 0 : SLAB_T1 * SLAB_RATIO ** (k - 1);

/** Fractional node index of a thickness (the shader computes the same). */
export function slabIndex(mm: number): number {
  const x =
    mm <= SLAB_T1
      ? Math.max(0, mm) / SLAB_T1
      : 1 + Math.log(mm / SLAB_T1) / Math.log(SLAB_RATIO);
  return Math.min(SLAB_NODES - 1, x);
}

export interface SlabTable {
  /** SLAB_NODES x 3 (node, channel) */
  r: Float32Array;
  t: Float32Array;
}

/** R and T at any thickness, linear between the nodes (as the shader reads them). */
export function slabLookup(table: SlabTable, mm: number): { r: RGB; t: RGB } {
  const x = slabIndex(mm);
  const k = Math.min(SLAB_NODES - 2, Math.floor(x));
  const f = x - k;
  const at = (a: Float32Array) =>
    [0, 1, 2].map(
      (c) => a[k * 3 + c] * (1 - f) + a[(k + 1) * 3 + c] * f,
    ) as RGB;
  return { r: at(table.r), t: at(table.t) };
}
