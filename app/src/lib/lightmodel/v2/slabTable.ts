/**
 * Reflectance R(t) and transmittance T(t) of a flat wall of one recipe, per channel, for the peeled 3D view
 * (project/research/transparent-preview-2026-12.md, section 4), from the adding-doubling kernel with a refracting
 * surface. R is what comes back with nothing behind (over black, air gap); T is what leaves the far face. Both are
 * of the camera cone at normal incidence: a slanted view uses the longer path `wall / cos(refracted)` but the same
 * surfaces (the angle dependence of Fresnel reflection is left out).
 */
import type { RGB } from '../../color';
import type { SetFilament } from '../../filaments';
import {
  FORM_INDEX,
  formOptics,
  SEE_THROUGH_FORM,
  type SeeThroughForm,
} from '../../seeThrough';
import type { Recipe } from '../../types';
import type { FilamentOptics } from '../model';
import { adValue } from './ad';
import type { Backing, KernelInput } from './types';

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

/** What decides a wall's R and T: a homogenised recipe and its surface. */
export interface SlabOptics {
  /** extinction per channel, 1/mm */
  mut: RGB;
  /** single-scattering albedo per channel */
  alb: RGB;
  /** refractive index of the refracting surface; 0: none, the constant internal reflection `ri` */
  n: number;
  ri: number;
}

/**
 * Optics of a recipe's wall: the volume-weighted extinction and scattering of its filaments (the layering of the mix
 * is not resolved). `source` is the light model (or quick optics) by slot; a registered see-through `form` replaces
 * the optics of every see-through filament of `set`, and decides whether the surface refracts.
 */
export function recipeSlabOptics(
  recipe: Recipe,
  source: { filaments: FilamentOptics[] },
  set: readonly Pick<SetFilament, 'slot' | 'hex' | 'transparency'>[],
  ri: number,
  form: SeeThroughForm | null = SEE_THROUGH_FORM,
): SlabOptics {
  const mut: RGB = [0, 0, 0];
  const mus: RGB = [0, 0, 0];
  recipe.slots.forEach((slot, i) => {
    const own = set.find((f) => f.slot === slot);
    const f =
      form && own?.transparency
        ? formOptics(own, form)
        : source.filaments[slot - 1];
    if (!f) throw new Error(`recipe slot ${slot} is not in the light model`);
    for (let c = 0; c < 3; c++) {
      mut[c] += recipe.ratios[i] * f.mut[c];
      mus[c] += recipe.ratios[i] * f.alb[c] * f.mut[c];
    }
  });
  return {
    mut,
    alb: mut.map((m, c) => (m > 0 ? mus[c] / m : 0)) as RGB,
    n: !form || form.surface ? FORM_INDEX : 0,
    ri,
  };
}

/** The kernel input of one channel of a wall `mm` thick: reflection over black, or transmission. */
export function slabInput(
  o: SlabOptics,
  mm: number,
  c: number,
  want: 'r' | 't',
): KernelInput {
  const black: Backing = { kind: 'lambert', r: 0 };
  return {
    geometry: {
      mode: want === 'r' ? 'top' : 'transmit',
      theta: 0,
      psi: 0,
      depth: mm,
      layer: mm,
      backing:
        want === 't'
          ? { kind: 'diffuser', r: 0, specular: 1 }
          : o.n > 1
            ? { kind: 'air', then: black }
            : black,
    },
    stack: { mat: Int32Array.of(0), zend: Float64Array.of(mm) },
    materials: {
      mut: Float64Array.of(o.mut[c]),
      alb: Float64Array.of(o.alb[c]),
      g: Float64Array.of(0),
    },
    ri: o.ri,
    photons: 1,
    seed: 1,
    lambertWeight: true,
    ...(o.n > 1 ? { surface: { n: o.n } } : {}),
  };
}

export interface SlabTable {
  /** SLAB_NODES x 3 (node, channel) */
  r: Float32Array;
  t: Float32Array;
}

/** R and T of a wall exactly `mm` thick. */
export function slabAt(o: SlabOptics, mm: number): { r: RGB; t: RGB } {
  const r: RGB = [0, 0, 0];
  const t: RGB = [0, 0, 0];
  // a zero thickness is the two surfaces alone; the kernel needs a positive depth
  const d = Math.max(mm, 1e-9);
  for (let c = 0; c < 3; c++) {
    r[c] = adValue(slabInput(o, d, c, 'r')).value;
    t[c] = adValue(slabInput(o, d, c, 't')).diffuser!.ts;
  }
  return { r, t };
}

/** The whole table of one wall (about 0.3 s: run it in the worker, slabTableRun.ts). */
export function computeSlabTable(o: SlabOptics): SlabTable {
  const r = new Float32Array(SLAB_NODES * 3);
  const t = new Float32Array(SLAB_NODES * 3);
  for (let k = 0; k < SLAB_NODES; k++) {
    const v = slabAt(o, slabThickness(k));
    r.set(v.r, k * 3);
    t.set(v.t, k * 3);
  }
  return { r, t };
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

/** Cache key: everything a table depends on. */
export const slabKey = (o: SlabOptics): string =>
  JSON.stringify([o.mut, o.alb, o.n, o.n > 1 ? 0 : o.ri]);
