// Transparent closed-mesh PART (docs/transparency-model.md): a filament optics PRIOR for clear or tinted filaments
// and a prediction of a part of a given thickness over a white, black, backlit or scene background, using the
// existing v2 kernel. UNCALIBRATED and UNVALIDATED against prints. Surface alpha is out of scope. Nothing here
// is called by the optimiser or export, so every existing prediction is unchanged. With a model and a slot
// (stage 3C G1) the part is a one-filament observation of the model (`predictObs`); without them the prior
// `transparentOptics` is used.
import { hexToLin, type RGB } from '../../color';
import type { Transparency } from '../../palette';
import { runKernel } from './kernel';
import { BACK_K, BACK_W } from './opacity';
import { buildKernelInput } from './predict';
import type {
  FilamentOpticsV2,
  KernelInput,
  ModelV2,
  ObsGeometry,
  Prediction,
  RecipeRef,
} from './types';

/** Scattering floor of every transparent filament, 1/mm: 14/TD at the TD 100 of Prusament / Overture clear PETG. */
export const CLEAR_MUS = 0.14;
/** Attenuation length used when a tinted filament gives none, mm. A guess, to be replaced by a measurement. */
export const DEFAULT_ATTENUATION_MM = 5;
/** Lowest transmittance at one attenuation length (a channel of the tint that is exactly 0). */
export const MIN_TINT_T = 0.01;
/** Backings of the "white" and "black" backgrounds: the shared pair of opacity.ts (white a convention, see there). */
export const BACKGROUND_R = { white: BACK_W, black: BACK_K } as const;
/** Reflectance of the 'scene' background when the caller gives none: a mid grey. Assumption. */
export const DEFAULT_SCENE_R = 0.18;
const LAYER = 0.2;

export type PartBackground = NonNullable<Transparency['background']>;

/**
 * Optics prior of a clear or tinted filament. Tint colour = white-normalised linear transmittance T_c of a slab one
 * attenuation length L thick; Beer-Lambert in linear light then gives mu_a,c = -ln(T_c) / L (T_c floored at
 * MIN_TINT_T). Clear = T_c 1 (no absorption). Every channel gets the same scattering floor CLEAR_MUS.
 * mut = mu_a + mu_s, alb = mu_s / mut, g = 0.
 */
export function transparentOptics(
  t: Pick<Transparency, 'kind' | 'tintHex' | 'attenuationMm'>,
  fallbackHex?: string,
): FilamentOpticsV2 {
  const L =
    t.attenuationMm !== undefined && t.attenuationMm > 0
      ? t.attenuationMm
      : DEFAULT_ATTENUATION_MM;
  const hex = t.kind === 'tinted' ? (t.tintHex ?? fallbackHex) : undefined;
  const tint: RGB = hex ? hexToLin(hex) : [1, 1, 1];
  const mut: RGB = [0, 0, 0];
  const alb: RGB = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const mua = -Math.log(Math.min(1, Math.max(MIN_TINT_T, tint[c]))) / L;
    mut[c] = mua + CLEAR_MUS;
    alb[c] = CLEAR_MUS / mut[c];
  }
  return { mut, alb, g: 0 };
}

export type ThicknessResult =
  | { ok: true; mm: number }
  | { ok: false; reason: 'auto-not-implemented' | 'invalid' };

/**
 * Thickness of a part, mm. A number is used as is. 'auto' (or absent) needs the caller's `autoMm` (a local
 * thickness measured from the mesh); no mesh helper exists yet, so without it the result is
 * { ok: false, reason: 'auto-not-implemented' }.
 */
export function resolvePartThickness(
  thicknessMm: number | 'auto' | undefined,
  autoMm?: number,
): ThicknessResult {
  const v =
    thicknessMm === undefined || thicknessMm === 'auto' ? autoMm : thicknessMm;
  if (v === undefined) return { ok: false, reason: 'auto-not-implemented' };
  return v > 0 && Number.isFinite(v)
    ? { ok: true, mm: v }
    : { ok: false, reason: 'invalid' };
}

export interface PartOptions {
  photons: number;
  seed?: number;
  /** Overrides transparency.thicknessMm. */
  thicknessMm?: number | 'auto';
  /** Overrides transparency.background; default 'white'. */
  background?: PartBackground;
  /** Local thickness from the mesh, used for 'auto'. */
  autoThicknessMm?: number;
  /** Reflectance of the 'scene' background (default DEFAULT_SCENE_R). */
  sceneReflectance?: number;
  /** Calibrated optics (replace the prior). */
  optics?: FilamentOpticsV2;
  /** Hex used as tint when a tinted part has no tintHex (the filament's own hex). */
  fallbackHex?: string;
  /**
   * 1-based slot of the part's filament in the model (stage 3C G1). With a full ModelV2 as first argument, the
   * part is then predicted from that filament's optics (the mix path's material), through `buildKernelInput`.
   * `opts.optics` replaces the filament's optics for this call.
   */
  slot?: number;
  /**
   * Opt-in refracting surface of the part (stage 3C G3, KernelInput.surface): the index relative to air. Absent: the
   * legacy constant internal reflection `ri`. With a surface a 'white', 'black' or 'scene' background lies under an air
   * gap, and a 'backlit' part has Fresnel back face.
   */
  surface?: { n: number };
  /**
   * Opt-in reflecting diffuser behind a 'backlit' part (stage 3C G7): `r` the effective reflectance seen by the part
   * and `specular` the share of the specular round trip that lands on the diffuser again (see viewFactor.ts).
   * `kernelOutput` of the run then carries (T_s, R_s) in `Prediction.diffuser`.
   */
  diffuser?: { r: number; specular?: number };
}

/** The material and geometry of a one-filament part: the recipe, observation geometry and model it is predicted on. */
export function partObservation(
  m: ModelV2,
  slot: number,
  thicknessMm: number,
  background: PartBackground,
  sceneReflectance: number = DEFAULT_SCENE_R,
  optics?: FilamentOpticsV2,
  surface?: { n: number },
  diffuser?: { r: number; specular?: number },
): { model: ModelV2; recipe: RecipeRef; geom: ObsGeometry } {
  const model = optics
    ? {
        ...m,
        filaments: m.filaments.map((f, i) => (i === slot - 1 ? optics : f)),
      }
    : m;
  const paper: ObsGeometry['backing'] = {
    kind: 'lambert',
    r:
      background === 'scene' || background === 'backlit'
        ? sceneReflectance
        : BACKGROUND_R[background],
  };
  const backing: ObsGeometry['backing'] =
    background === 'backlit'
      ? diffuser
        ? { kind: 'diffuser', ...diffuser }
        : { kind: 'escape' }
      : surface
        ? { kind: 'air', then: paper }
        : paper;
  return {
    model,
    recipe: { comps: [slot - 1], ratios: [1] },
    geom: {
      mode: background === 'backlit' ? 'transmit' : 'top',
      theta: 0,
      psi: 0,
      depth: thicknessMm,
      layer: m.layer,
      backing,
    },
  };
}

/**
 * Appearance of a transparent part of thickness t seen along its thickness (flat slab, mode 'top') over a
 * background: 'white' / 'black' (Lambert backings), 'scene' (Lambert at sceneReflectance) or 'backlit' (the
 * fraction of a diffuse backlight that leaves through the far face, 'transmit' mode). Same Prediction shape as
 * predictObs: linear RGB value and Monte Carlo variance per channel. Uses the model's index ratio `ri`.
 * UNCALIBRATED: see docs/transparency-model.md. Throws when the thickness cannot be resolved.
 */
export function predictPart(
  m: Pick<ModelV2, 'ri'> | ModelV2,
  t: Transparency,
  opts: PartOptions,
): Prediction {
  const th = resolvePartThickness(
    opts.thicknessMm ?? t.thicknessMm,
    opts.autoThicknessMm,
  );
  if (!th.ok) throw new Error(`predictPart: thickness ${th.reason}`);
  const bg = opts.background ?? t.background ?? 'white';
  // one material representation (stage 3C G1): with the model and the part's slot, the part is a one-filament
  // observation of the model, predicted by the same kernel input as any recipe
  if (
    'filaments' in m &&
    opts.slot !== undefined &&
    m.filaments[opts.slot - 1]
  ) {
    const ob = partObservation(
      m,
      opts.slot,
      th.mm,
      bg,
      opts.sceneReflectance,
      opts.optics,
      opts.surface,
      opts.diffuser,
    );
    // the non-gradient path of `predictObs` (not imported: it would pull adding-doubling into the bundle)
    const v: RGB = [0, 0, 0];
    const va: RGB = [0, 0, 0];
    const pair: NonNullable<Prediction['diffuser']> = {
      ts: [0, 0, 0],
      rs: [0, 0, 0],
      tsVar: [0, 0, 0],
      rsVar: [0, 0, 0],
    };
    let st = 0;
    for (let c = 0; c < 3; c++) {
      const built = buildKernelInput(
        ob.model,
        ob.recipe,
        ob.geom,
        c,
        opts.photons,
        opts.seed ?? 7,
      ).input;
      const out = runKernel(
        opts.surface ? { ...built, surface: opts.surface } : built,
      );
      v[c] = out.value;
      va[c] = out.variance ?? 0;
      st += out.steps;
      if (out.diffuser) {
        pair.ts[c] = out.diffuser.ts;
        pair.rs[c] = out.diffuser.rs;
        pair.tsVar[c] = out.diffuser.tsVar;
        pair.rsVar[c] = out.diffuser.rsVar;
      }
    }
    return {
      value: v,
      variance: va,
      steps: st,
      ...(opts.diffuser && { diffuser: pair }),
    };
  }
  const o = opts.optics ?? transparentOptics(t, opts.fallbackHex);
  const back =
    bg === 'backlit'
      ? ({ kind: 'escape' } as const)
      : {
          kind: 'lambert' as const,
          r:
            bg === 'scene'
              ? (opts.sceneReflectance ?? DEFAULT_SCENE_R)
              : BACKGROUND_R[bg],
        };
  const value: RGB = [0, 0, 0];
  const variance: RGB = [0, 0, 0];
  let steps = 0;
  for (let c = 0; c < 3; c++) {
    const inp: KernelInput = {
      geometry: {
        mode: bg === 'backlit' ? 'transmit' : 'top',
        theta: 0,
        psi: 0,
        depth: th.mm,
        layer: LAYER,
        backing: back,
      },
      stack: { mat: Int32Array.of(0), zend: Float64Array.of(LAYER) },
      materials: {
        mut: Float64Array.of(o.mut[c]),
        alb: Float64Array.of(o.alb[c]),
        g: Float64Array.of(o.g ?? 0),
      },
      ri: m.ri,
      photons: opts.photons,
      seed: (opts.seed ?? 7) + c,
      lambertWeight: true,
    };
    const out = runKernel(inp);
    value[c] = out.value;
    variance[c] = out.variance ?? 0;
    steps += out.steps;
  }
  return { value, variance, steps };
}
