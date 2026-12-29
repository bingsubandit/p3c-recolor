// Optical summary of a recipe for the 3D preview: how much light passes through a typical wall.
// Everything the viewer needs about transparency goes through previewOptics(); a more faithful
// treatment (e.g. a fitted slab model) can replace the body without touching the renderer.
import { hexToLin, type RGB } from './color';
import type { FilamentOptics } from './lightmodel/model';
import { muPrior, type FilamentTransparency } from './filaments';
import { spoolOptics } from './lightmodel/v2/spoolTint';
import type { Recipe } from './types';

/** What previewOptics needs of a light model (the full Model satisfies it). */
export interface OpticsSource {
  filaments: FilamentOptics[];
  /** wall depth mm of the model; used as the default preview thickness */
  depth?: number;
}

/** Typical printed wall (6 layers of 0.2 mm): the light model's own wall depth. */
export const PREVIEW_THICKNESS_MM = 1.2;

/**
 * Fraction of the scattering coefficient that counts as lost to the transmitted beam. Light scattered
 * in a slab is partly redirected forward (still transmitted, as haze) and partly back; 0 would treat
 * all scattered light as transmitted, 1 only the unscattered (ballistic) light. Midpoint heuristic.
 */
export const SCATTER_LOSS = 0.5;

/** A region is rendered as see-through when its mean transmittance reaches this (about 5%). */
export const MIN_TRANSMITTANCE = 0.05;

/**
 * "Show transparency" defaults on when some filament of the set passes at least this much light
 * through a typical wall (about TD 7.5 mm with default optics, i.e. clear or very pale translucent
 * PETG/PLA). Ordinary coloured filaments (CMYKW cyan and magenta pass 9-15%) stay on the opaque path.
 */
export const DEFAULT_ON_TRANSMITTANCE = 0.3;

export interface PreviewOptics {
  /** volume-weighted extinction per channel (1/mm) */
  mut: RGB;
  /** effective single-scattering albedo per channel (mu_s / mu_t) */
  albedo: RGB;
  /** wall thickness used (mm) */
  thickness: number;
  /** fraction of light per channel that gets through `thickness` (0..1) */
  transmittance: RGB;
  /** mean of transmittance */
  meanTransmittance: number;
  /** mean albedo: how milky (scattering) rather than absorbing the material is, 0..1 */
  haze: number;
  /** transmittance is meaningful: render as see-through */
  translucent: boolean;
}

/**
 * Transmittance of a recipe through a typical wall, from the per-filament optics.
 *
 * First approximation (documented limits below):
 *  - mu_t of a mix is the volume-weighted mean of the filaments' mu_t per channel (ratios are volume
 *    fractions of the layer stack), mu_s = sum(ratio * albedo * mu_t), albedo = mu_s / mu_t.
 *  - T = exp(-(mu_a + SCATTER_LOSS * mu_s) * thickness), Beer-Lambert on the effective extinction.
 * Limits: no layer ordering (a real stack is layered, the mean treats it as homogeneous), no multiple
 * scattering or phase function (haze is only a roughness hint), single thickness (the renderer applies
 * it everywhere, not the true local wall), no refraction at the surfaces beyond what three.js does.
 */
export function previewOptics(
  recipe: Recipe,
  model: OpticsSource,
  thickness: number = model.depth ?? PREVIEW_THICKNESS_MM,
): PreviewOptics {
  const mut: RGB = [0, 0, 0];
  const mus: RGB = [0, 0, 0];
  recipe.slots.forEach((slot, i) => {
    const f = model.filaments[slot - 1];
    if (!f) throw new Error(`recipe slot ${slot} is not in the light model`);
    const r = recipe.ratios[i];
    for (let c = 0; c < 3; c++) {
      mut[c] += r * f.mut[c];
      mus[c] += r * f.alb[c] * f.mut[c];
    }
  });
  const albedo = mut.map((m, c) => (m > 0 ? mus[c] / m : 0)) as RGB;
  const transmittance = mut.map((m, c) =>
    Math.exp(-(m - mus[c] + SCATTER_LOSS * mus[c]) * thickness),
  ) as RGB;
  const meanTransmittance =
    (transmittance[0] + transmittance[1] + transmittance[2]) / 3;
  return {
    mut,
    albedo,
    thickness,
    transmittance,
    meanTransmittance,
    haze: (albedo[0] + albedo[1] + albedo[2]) / 3,
    translucent: meanTransmittance >= MIN_TRANSMITTANCE,
  };
}

/**
 * Cheap stand-in light model for a filament set (no Monte Carlo): grey mu_t from hex and TD (muPrior), albedo per
 * channel from the hex via Kubelka-Munk (K/S = (1-R)^2 / 2R, albedo ~ S / (S + K)). See-through filaments get the
 * optics of the estimate (`spoolOptics`). Filaments with fitted optics keep them. Only for the preview; the optimizer's model is untouched.
 */
export function quickOptics(set: {
  filaments: {
    hex: string;
    td?: number;
    optics?: FilamentOptics;
    transparency?: FilamentTransparency;
  }[];
}): OpticsSource {
  return {
    filaments: set.filaments.map((f) => {
      if (f.optics) return { mut: [...f.optics.mut], alb: [...f.optics.alb] };
      if (f.transparency) {
        const t = spoolOptics({
          hex: f.hex,
          td: f.td,
          attenuationMm: f.transparency.attenuationMm,
        });
        return { mut: t.mut, alb: t.alb };
      }
      const mu = muPrior(f.hex, f.td);
      const alb = hexToLin(f.hex).map((v) => {
        const R = Math.min(0.999, Math.max(0.02, v));
        const ks = ((1 - R) * (1 - R)) / (2 * R);
        return 1 / (1 + ks);
      }) as RGB;
      return { mut: [mu, mu, mu] as RGB, alb };
    }),
  };
}

/**
 * `model` when it has optics for every slot of the set, else the quick optics: while another set's table is being
 * made active the model in effect may be the previous set's.
 */
export function coveringOptics(
  model: OpticsSource,
  set: Parameters<typeof quickOptics>[0],
): OpticsSource {
  return model.filaments.length >= set.filaments.length
    ? model
    : quickOptics(set);
}

/** True when any single filament of the set is clearly see-through: the default for "Show transparency". */
export function setHasTranslucent(
  set: Parameters<typeof quickOptics>[0],
  model: OpticsSource = quickOptics(set),
): boolean {
  return set.filaments.some(
    (_, i) =>
      previewOptics({ slots: [i + 1], ratios: [1] }, model).meanTransmittance >=
      DEFAULT_ON_TRANSMITTANCE,
  );
}

/** three.js MeshPhysicalMaterial parameters for a translucent region. */
export interface TransmissiveParams {
  transmission: number;
  thickness: number;
  /** linear RGB, the transmittance itself (so tinted translucent filaments keep their body colour and darken what is behind) */
  attenuationColor: RGB;
  attenuationDistance: number;
  roughness: number;
  ior: number;
}

/**
 * Map optics to material parameters. `transmission` carries the overall fraction of light passing
 * (the rest is shown as the diffuse body colour, which gives the milky look of scattering plastics);
 * the attenuation colour is the per-channel transmittance, and with attenuationDistance equal to the
 * thickness the colour is applied exactly once. FDM surfaces are never glossy: roughness rises with haze (slightly frosted, not blurred).
 */
export function transmissiveParams(o: PreviewOptics): TransmissiveParams {
  return {
    transmission: Math.min(1, o.meanTransmittance),
    thickness: o.thickness,
    attenuationColor: [...o.transmittance] as RGB,
    attenuationDistance: o.thickness,
    roughness: 0.12 + 0.25 * o.haze,
    ior: 1.45,
  };
}
