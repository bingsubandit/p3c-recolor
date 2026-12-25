// Contracts for the v2 light model. Types only: no runtime code lives here.
// Consumed by lightmodel/v2/* (kernel, materials, backings, predict), calibration/v3/* and calibration/fitv2/*.
import type { RGB } from '../../color';

/** 0-based filament index into ModelV2.filaments. */
export type MaterialRef = number;

/** A recipe over 0-based filament indices; ratios sum to 1. */
export interface RecipeRef {
  comps: number[];
  ratios: number[];
  /** the sub-layers as seen from below: the lowest slot is the outer face (default: the highest slot) */
  fromBelow?: boolean;
}

/** What lies behind a recipe region, along the depth axis. */
export type Backing =
  /** Legacy mirror. `r` undefined means ModelV2.interior.rback. */
  | { kind: 'mirror'; r?: number }
  /** Nothing behind: photons that reach it leave. */
  | { kind: 'escape' }
  /** Paper or bed under a top-down slab. */
  | { kind: 'lambert'; r: number }
  /**
   * A planar air gap between the slab and a Lambert backing `then` (reflectance r_b, measured in air). Needs
   * KernelInput.surface: the slab's underside is a Fresnel interface, light returning from the paper enters
   * through it or is reflected back to the paper, and the gap's multiple reflections come out of the photon loop.
   * Reflected-light slabs only (top mode).
   */
  | { kind: 'air'; then: Backing }
  /**
   * A reflecting diffuser behind a transmit slab. Every arrival at the back scores its weight w, then
   * the photon goes on with w r and a Lambert return into the slab; r = 0 is `escape`. `r` is the effective
   * reflectance seen by the slab (a finite aperture lowers the paper's own: see `diffuserViewFactor`). With
   * KernelInput.surface the return passes the slab's underside as `air`, and `specular` (default 1) is the share of
   * a specular round trip (underside, back to the diffuser) that lands on the diffuser again.
   */
  | { kind: 'diffuser'; r: number; specular?: number }
  /** A solid slab of one material (K or W core, base). */
  | { kind: 'solid'; material: MaterialRef; thickness: number; then: Backing }
  /** Free-flight gap, then a far wall (its own recipe and depth), then `then`. */
  | {
      kind: 'cavity';
      gap: number;
      farWall: { recipe: RecipeRef; depth: number };
      then: Backing;
    }
  /** Homogenised infill: mu_t_eff = density * mu_t, same albedo and g. Experimental until a print checks it. */
  | {
      kind: 'infill';
      density: number;
      recipe: RecipeRef;
      thickness: number;
      then: Backing;
    }
  /**
   * The space under a top shell as a diffuse enclosure (enclosure.ts): radiosity over the shell underside, the
   * bottom shell and four inner wall faces, filled with sparse infill as a random-sheet medium. The surface it
   * sits under is the aperture; `then` lies under the bottom shell (the bed). AD only (ad.ts), no parameters.
   */
  | {
      kind: 'enclosure';
      recipe: RecipeRef;
      /** lateral side of the square footprint, mm */
      size: number;
      /** free height between the shell underside and the bottom shell, mm */
      height: number;
      /** wall depth (wall loops x line width) and bottom shell depth, mm */
      wallDepth: number;
      bottomDepth: number;
      /** the face opposite the aperture is a wall seen edge-on (laminate homogenised), not a shell (default false) */
      bottomFace?: boolean;
      /** infill volume fraction (0 = empty) and its line width, mm */
      density: number;
      lineWidth: number;
      then: Backing;
    };

/** Skin columns: K core below zSplit (mm), W core above. */
export interface ZCore {
  zSplit: number;
  below: Backing;
  above: Backing;
}

/** Window restricting where photons enter, in z (faces) or x relative to a lateral K|W boundary (tops). */
export type ObsWindow =
  | { z0: number; z1: number }
  | {
      x0: number;
      x1: number;
      xEdge: number;
      left: Backing;
      right: Backing;
    };

/** Describes one predicted surface. Shared by the kernel, plate layout, observation builder and bake. */
export interface ObsGeometry {
  /** 'transmit' counts bottom escapes (optional backlit photo B). */
  mode: 'face' | 'top' | 'transmit';
  /** Face angle to horizontal: 90 wall, 45 roof, 0 flat (mode 'top' implies 0). */
  theta: number;
  /** Camera tilt from the face normal, degrees, in the cross-section plane. Yaw is ignored. */
  psi: number;
  /** Recipe thickness, mm (skin 0.42*n, wall loops*lineWidth, top shell, wedge t). */
  depth: number;
  /** Layer height, mm. */
  layer: number;
  backing: Backing | ZCore;
  window?: ObsWindow;
}

export type BlackModel = 'patch' | 'physical';

/** Dose and dispersal terms of the physical black model (mm per layer visit; dispersal fractions). */
export interface BlackParams {
  dK: number;
  dC: number;
  hW: number;
  hC: number;
}

export interface FilamentOpticsV2 {
  mut: RGB;
  alb: RGB;
  /** Henyey-Greenstein asymmetry; undefined means 0. */
  g?: number;
}

export type InteriorModel =
  | { kind: 'mirror'; rback: number }
  /** Physical backings (wall loops, cavity or infill, far wall, whatever lies beyond). */
  | { kind: 'cavity' };

export interface ModelV2 {
  family: 'v2';
  filaments: FilamentOpticsV2[];
  ri: number;
  interior: InteriorModel;
  /** Defaults for table bakes. */
  layer: number;
  /** Wall depth: wall loops * lineWidth, mm. */
  depth: number;
  blackModel: BlackModel;
  /** Present only with blackModel 'physical'. */
  black?: BlackParams;
  measuredBase?: RGB[];
  /**
   * Opt-in general per-visit deposit d, mm of extra thickness per head visit (plan steps 3-4). One shared value, or
   * one per filament. Absent or 0 leaves every stack unchanged.
   */
  deposit?: number | number[];
  /** Opt-in interface reflectances (see InterfaceParams); absent or 0 leaves the kernel unchanged. */
  rLayer?: number;
  rLoop?: number;
  loopWidth?: number;
  /** 0-based dark / white filament indices (roles). */
  dark?: number[];
  white?: number[];
  /** Estimator photon count. */
  photons?: number;
}

/** Print settings that affect colour for translucent filaments (see backingFor). */
export interface PrintGeometry {
  wallLoops: number;
  lineWidth: number;
  infillDensity: number;
  topShellLayers: number;
  bottomShellLayers: number;
  layer: number;
  partThickness?: number;
  /** Lateral side of the part, mm, for the enclosure backing (default: the part thickness, a cube). */
  partWidth?: number;
}

/**
 * Parameter key for gradients: 'mut:<filament>', 'alb:<filament>', 'g:<filament>', 'ri', 'rback',
 * 'dK', 'dC', 'hW', 'hC'. Per channel, since mut and alb are per channel.
 */
export type ParamKey = string;

/** Sparse derivative of one channel's value: param key -> d value / d param. */
export type GradTally = Record<ParamKey, number>;

/** Value per channel, plus optional per-channel gradients (same channel order as `value`). */
/** Which general-model terms get a gradient in a prediction (see FitV2Options.general). */
export interface GeneralGrad {
  /** 'shared' adds key 'deposit', 'perFilament' adds 'deposit:<i>' for each listed filament (central differences) */
  deposit?: 'shared' | 'perFilament';
  depositFilaments?: number[];
  /** score-function derivatives 'rLayer' / 'rLoop' */
  rLayer?: boolean;
  rLoop?: boolean;
}

export interface Prediction {
  value: RGB;
  /** Monte Carlo variance of each channel's value. */
  variance?: RGB;
  grad?: [GradTally, GradTally, GradTally];
  /** Smallest anchoring ESS / N over the channels (anchored predictions only). */
  ess?: number;
  /** Kernel photon steps spent on this prediction (all channels, including finite-difference runs). */
  steps?: number;
  /** A transmit part behind a diffuser: (T_s, R_s) per channel and their Monte Carlo variances (see KernelOutput.diffuser). */
  diffuser?: { ts: RGB; rs: RGB; tsVar: RGB; rsVar: RGB };
}

/** One channel's materials for the kernel; index = material id. */
export interface KernelMaterials {
  mut: Float64Array;
  alb: Float64Array;
  g: Float64Array;
}

/** Sub-layer stack, bottom to top; zend is the upper z of each sub-layer. */
export interface KernelStack {
  mat: Int32Array;
  zend: Float64Array;
}

export interface KernelGradFlags {
  mut: boolean;
  alb: boolean;
  g: boolean;
  ri: boolean;
  rback: boolean;
  /** Derivative w.r.t. the reflectance of every lambert backing (one shared paper). */
  lambert?: boolean;
  /** Derivatives w.r.t. KernelInput.interfaces.rLayer / rLoop (score function, no control variate). */
  rLayer?: boolean;
  rLoop?: boolean;
}

/**
 * Reflecting interface planes between beads (opt-in; absent or 0 is the legacy kernel, bit for bit). Each crossing
 * of a plane reflects the photon specularly with probability R (angle independent, no refraction) and otherwise
 * lets it pass undeflected. Layer planes are horizontal at multiples of the layer height; loop planes are vertical
 * at multiples of `loopWidth` (depth in face mode, lateral in top mode).
 */
export interface InterfaceParams {
  rLayer?: number;
  rLoop?: number;
  /** Line width, mm (default 0.42). */
  loopWidth?: number;
}

/**
 * Reflection operator of a homogeneous tail (a solid core and what lies behind it), from adding-doubling (ad.ts): a
 * photon that crosses into the first solid region is not followed any further. It leaves again from the same plane
 * with the weight multiplied by R(i | mu_in) / q_i, the direction drawn from the proposal q_i = w_i
 * over the nodes (the particles leaving a layer are about uniform in mu) and uniformly inside the node's bin. Opt-in (absent: the legacy kernel).
 */
export interface TailOp {
  n: number;
  mu: Float64Array;
  w: Float64Array;
  /** n + 1 bin edges of the nodes over (0, 1] (cumulative weights) */
  edge: Float64Array;
  /** cumulative proposal over the nodes */
  cq: Float64Array;
  /** R[i * n + j]: energy fraction of a beam at node j that leaves into node i */
  R: Float64Array;
}

/**
 * Refracting surface of a flat slab (opt-in, absent is the legacy kernel bit for bit). The camera cone is
 * refracted by Snell's law and enters with 1 - R(theta, n); the top face reflects light inside with the unpolarised
 * Fresnel R(theta, n) of the inside angle (total internal reflection beyond the critical angle) instead of the constant
 * `ri`; the back face of an `escape` backing (a free slab in air) does the same, in reflected and transmitted light.
 * The specular reflection of the source at the top face is not part of the value (the rig keeps the mirror
 * direction dark). Top and transmit slabs only. `ri` still serves the cavity gaps.
 */
export interface SurfaceParams {
  /** refractive index of the slab relative to air */
  n: number;
}

export interface KernelInput {
  /** Resolved: backings reference kernel material indices. */
  geometry: ObsGeometry;
  stack: KernelStack;
  materials: KernelMaterials;
  ri: number;
  photons: number;
  seed: number;
  grad?: KernelGradFlags;
  /** Sub-layer stack of cavity far walls and infill regions (defaults to `stack`). */
  farStack?: KernelStack;
  /** Reflectance of mirror backings with `r` undefined (ModelV2.interior.rback). Default 1. */
  rback?: number;
  /**
   * Lambert backings weight photons by their reflectance instead of a survival roulette: same expectation, the
   * value is smooth in the reflectance at fixed seeds and its derivative is pathwise (lower variance). Default
   * false (roulette).
   */
  lambertWeight?: boolean;
  /**
   * Subtract the value-times-score control variate from the mu_t, Ri and g likelihood-ratio gradients (same
   * expectation, lower variance). Default true; false gives the plain estimator.
   */
  baseline?: boolean;
  /** Woodcock majorant, 1/mm. Default max(60, max mu_t). Fix it when finite-differencing near the maximum. */
  mumax?: number;
  /** Interface reflectance planes (opt-in). */
  interfaces?: InterfaceParams;
  /** Tail operators of the two layouts (b defaults to a): face and top rows without a lateral window. */
  tail?: { a?: TailOp; b?: TailOp };
  /**
   * Anchored importance sampling (the fit; absent is the legacy kernel, bit for bit): the collision, Fresnel and plane
   * draws use these reference parameters (mut per material, ri, plane reflectances, which may sit above the true ones)
   * and the weights carry the likelihood ratio, so a fixed-seed value is smooth in the true parameters. mumax must
   * cover the true mu_t as well.
   */
  anchor?: { mut: Float64Array; ri: number; rLayer: number; rLoop: number };
  /** Refracting surface (opt-in, top and transmit slabs). */
  surface?: SurfaceParams;
}

export interface KernelOutput {
  value: number;
  /** Monte Carlo variance of `value` (delta method over the photons). */
  variance?: number;
  dMut?: Float64Array;
  dAlb?: Float64Array;
  dG?: Float64Array;
  dRi?: number;
  dRback?: number;
  dLambert?: number;
  dRLayer?: number;
  dRLoop?: number;
  /** Effective sample size of the anchoring likelihood ratios over the photons entered, as a fraction of them (1 = no loss). */
  ess?: number;
  /** Photon steps, for the work counter. */
  steps: number;
  /**
   * Transmit runs with a diffuser terminal: T(r) = ts / (1 - r rs), `value` is T at the terminal's r. ts is the first
   * arrival (r = 0), rs the arrival of one Lambert return (NaN when r = 0), with the Monte Carlo variances.
   */
  diffuser?: { ts: number; tsVar: number; rs: number; rsVar: number };
}

/**
 * For each virtual (dispersed) material index: its linear dependence on base materials,
 * so kernel gradients can be chain-ruled back to base mu_t, albedo and g.
 */
export type DerivedMap = Record<
  number,
  { base: MaterialRef; weight: number }[]
>;

/** Shared terms stored per family in the library. */
export interface SharedTermsV2 {
  ri: number;
  interior: InteriorModel;
  blackModel: BlackModel;
  black?: BlackParams;
  layer: number;
  depth: number;
  /** ISO timestamp. */
  fittedAt: string;
  plate: 'v3' | 'banded';
  photos: { raw: boolean }[];
}
