/**
 * Reflectance R(t) and transmittance T(t) of a flat wall of one recipe, per channel, for the peeled 3D view
 * (project/research/transparent-preview-2026-12.md, section 4), from the adding-doubling kernel with a refracting
 * surface. R is what comes back with nothing behind (over black, air gap); T is what leaves the far face. Both are
 * of the camera cone at normal incidence: a slanted view uses the longer path `wall / cos(refracted)` but the same
 * surfaces (the angle dependence of Fresnel reflection is left out).
 */
import type { RGB } from '../../color';
import type { LightRow } from '../../peelLight';
import type { SetFilament } from '../../filaments';
import {
  FORM_INDEX,
  formOptics,
  SEE_THROUGH_FORM,
  type SeeThroughForm,
} from '../../seeThrough';
import type { Recipe } from '../../types';
import type { FilamentOptics } from '../model';
import { adDiffuseTransmittance, adValue } from './ad';
import { SLAB_NODES, slabThickness, type SlabTable } from './slabNodes';
import type { Backing, KernelInput } from './types';

export * from './slabNodes';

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

/**
 * A recipe's row of the peeled view: its wall table, and the diffuse transmittance and reflectance of one wall
 * `wall` mm deep, which light the inside of a walled part (lib/peelLight.ts).
 */
export function lightRow(o: SlabOptics, wall: number): LightRow {
  const each = (f: (input: KernelInput) => number) =>
    [0, 1, 2].map((c) => f(slabInput(o, wall, c, 't'))) as RGB;
  return {
    ...o,
    table: computeSlabTable(o),
    td: each((i) =>
      adDiffuseTransmittance({
        ...i,
        geometry: { ...i.geometry, backing: { kind: 'escape' } },
      }),
    ),
    rd: each((i) => adValue(i).diffuser!.rs),
  };
}

/** Cache key: everything a table depends on. */
export const slabKey = (o: SlabOptics): string =>
  JSON.stringify([o.mut, o.alb, o.n, o.n > 1 ? 0 : o.ri]);
