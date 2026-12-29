// See-through (transparent) solid parts: which filament slot a see-through group prints in, the preview colour
// of the part (docs/transparency-model.md, predictPart, UNCALIBRATED) and the print setting the export writes.
// Scope: closed-mesh solid parts through their volume only, never surface alpha.
import { deltaE00, hexToLab, hexToLin, linToHex, type RGB } from './color';
import {
  SEE_THROUGH_INFILL_PATTERN,
  SEE_THROUGH_INFILL_PCT,
  SEE_THROUGH_SHELL_LAYERS,
} from './seeThroughPrint';
import { genericShared } from './genericOptics';
import { engineModel } from './lightmodel/engine';
import type { Model } from './lightmodel/model';
import { runKernel } from './lightmodel/v2/kernel';
import { buildKernelInput } from './lightmodel/v2/predict';
import {
  DEFAULT_ATTENUATION_MM,
  DEFAULT_SCENE_R,
  MIN_TINT_T,
  partObservation,
  predictPart,
} from './lightmodel/v2/transparent';
import { spoolOptics } from './lightmodel/v2/spoolTint';
import type { FilamentOpticsV2, ModelV2 } from './lightmodel/v2/types';
import type { SetFilament } from './filaments';
import { mixGrids } from './customMix';
import { modelRecipe, recipeKey } from './optimizer';
import { quickOptics } from './previewOptics';
import type { Transparency } from './palette';
import { localThickness, type PartThickness } from './partThickness';
import type { LoadedModel, Recipe } from './types';

export {
  SEE_THROUGH_INFILL_PATTERN,
  SEE_THROUGH_INFILL_PCT,
  SEE_THROUGH_SHELL_LAYERS,
};

/**
 * Photons of the preview estimate. Measured (4-core box, docs/transparency-model.md): a thick clear part traps light
 * (ri 0.6), so its cost grows with thickness: clear 20 mm over white took 4.0 s at 3000 photons, 0.70 s at 500 and
 * 0.35 s at 250; thin parts take 10 to 120 ms at 500. The standard error is 0.01 to 0.02 in linear light (about 1
 * to 2 L*) at these counts, enough for a flat estimate. Parts thicker than THICK_MM use the lower count.
 */
export const PREVIEW_PHOTONS = 500;
export const PREVIEW_PHOTONS_THICK = 250;
const THICK_MM = 8;
export const previewPhotons = (mm: number): number =>
  mm > THICK_MM ? PREVIEW_PHOTONS_THICK : PREVIEW_PHOTONS;

/** Short label for every see-through colour: it comes from the prior, not from a measured print. */
export const SEE_THROUGH_ESTIMATE_LABEL = 'estimate, not calibrated';

/** See-through filaments of the set that may be used in a model. */
export const seeThroughFilaments = (
  filaments: readonly SetFilament[],
): SetFilament[] =>
  filaments.filter((f) => !!f.transparency && !f.calibrationOnly);

/**
 * Slot (1-based) a see-through group prints in: the filament the user picked (`t.slot`) when it is still a
 * see-through one of the set, else the one closest in colour (dE00) to the part's `colour`. Undefined when the set
 * has none: the group then stays opaque.
 */
export function resolveSeeThroughSlot(
  t: Pick<Transparency, 'slot'>,
  colour: string,
  filaments: readonly SetFilament[],
): number | undefined {
  const c = seeThroughFilaments(filaments);
  if (t.slot !== undefined && c.some((f) => f.slot === t.slot)) return t.slot;
  const target = hexToLab(colour);
  const d = c.map((f) => deltaE00(hexToLab(f.hex), target));
  return c[d.indexOf(Math.min(...d))]?.slot;
}

/**
 * Whether a part with the setting `t` that prints in `recipe` is exported solid (100 % infill, shells all
 * through). With a percentage: the mix holds a transparent filament. Without one (saved before it): the set has
 * a filament the setting resolves to.
 */
export function printsSolid(
  t: Transparency,
  colour: string,
  recipe: Recipe | undefined,
  filaments: readonly SetFilament[],
): boolean {
  if (t.percent === undefined)
    return resolveSeeThroughSlot(t, colour, filaments) !== undefined;
  return (
    t.percent > 0 &&
    !!recipe?.slots.some((s) =>
      seeThroughFilaments(filaments).some((f) => f.slot === s),
    )
  );
}

type MixFilament = Pick<
  SetFilament,
  'slot' | 'name' | 'calibrationOnly' | 'transparency'
>;

/** Recipe of `base` with `share` of the colour in slot `colour`: components in slot order (higher slot on top). */
const mixRecipe = (base: number, colour: number, share: number): Recipe => {
  const c = Math.round(share * 1e4) / 1e4;
  const b = Math.round((1 - c) * 1e4) / 1e4;
  return colour < base
    ? { slots: [colour, base], ratios: [c, b] }
    : { slots: [base, colour], ratios: [b, c] };
};

/**
 * Colours that can be added to the see-through filament in slot `base`: every other filament of the set that may
 * be used in a model, with the shares the table holds and the printer can lay (the grid
 * of the custom mix editor).
 */
export function seeThroughMixOptions(
  base: number,
  filaments: readonly MixFilament[],
): { slot: number; name: string; shares: number[] }[] {
  const g = mixGrids()[0];
  return filaments
    .filter((f) => f.slot !== base && !f.calibrationOnly)
    .map((f) => {
      const shares: number[] = [];
      for (let u = g.lo; u <= g.step - g.lo; u++)
        if (modelRecipe(mixRecipe(base, f.slot, u / g.step)))
          shares.push(u / g.step);
      return { slot: f.slot, name: f.name, shares };
    })
    .filter((o) => o.shares.length);
}

/**
 * What a see-through group prints in: its see-through filament alone, or mixed with the colour the user added
 * (dropped when that filament or share can no longer be printed). Undefined: the group stays opaque.
 */
export function resolveSeeThrough(
  t: Pick<Transparency, 'slot' | 'mix'>,
  colour: string,
  filaments: readonly SetFilament[],
): Recipe | undefined {
  const base = resolveSeeThroughSlot(t, colour, filaments);
  if (base === undefined) return undefined;
  const alone: Recipe = { slots: [base], ratios: [1] };
  if (!t.mix) return alone;
  const want = mixRecipe(base, t.mix.slot, t.mix.share);
  const offered = seeThroughMixOptions(base, filaments).some(
    (o) =>
      o.slot === t.mix!.slot &&
      o.shares.some(
        (s) => recipeKey(mixRecipe(base, o.slot, s)) === recipeKey(want),
      ),
  );
  return offered ? want : alone;
}

/**
 * The see-through optics in a form of the registered test (project/research/s3c-prereg-2026-12-24.md): S0 or S1
 * (`surface`) with its fitted strengths. It is `null` until that print is scored: the preview then keeps the
 * unfitted optics. Switching the frozen result in is setting this one value.
 */
export interface SeeThroughForm {
  surface: boolean;
  muaClear: number;
  musClear: number;
  tint: number;
}
export const SEE_THROUGH_FORM = null as SeeThroughForm | null;
/** PLA index of the registered S1 form. */
export const FORM_INDEX = 1.459;

/** Optics of a see-through filament in a registered form (the formulas of benchmark/s3cModel.ts). */
export function formOptics(
  f: Pick<SetFilament, 'hex' | 'transparency'>,
  form: SeeThroughForm,
): FilamentOpticsV2 {
  const lin = hexToLin(f.hex);
  const mut: RGB = [0, 0, 0];
  const alb: RGB = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const mua =
      f.transparency?.kind === 'clear'
        ? form.muaClear
        : (-Math.log(Math.min(1, Math.max(MIN_TINT_T, lin[c]))) /
            DEFAULT_ATTENUATION_MM) *
          form.tint;
    mut[c] = mua + form.musClear;
    alb[c] = form.musClear / mut[c];
  }
  return { mut, alb, g: 0 };
}

/** A clear-plus-colour mix to predict: the recipe and the set it takes its filaments from. */
export interface SeeThroughMix {
  recipe: Recipe;
  filaments: readonly SetFilament[];
}

/**
 * The model a mix is predicted on: the light model when there is one; else, for the provisional preview, the see-through
 * prior for the group's filament and the quick hex/TD optics for the others. A registered form replaces the optics of
 * every see-through filament.
 */
function mixModel(
  t: Transparency,
  mix: SeeThroughMix,
  base: SeeThroughFilament,
  model: Model | undefined,
  form: SeeThroughForm | null,
): ModelV2 {
  let m: ModelV2;
  if (model) m = engineOf(model);
  else {
    const quick = quickOptics({ filaments: [...mix.filaments] }).filaments;
    const prior = engineOf({
      ...genericShared(),
      filaments: quick,
    } as Model);
    m = {
      ...prior,
      filaments: prior.filaments.map((f, i) =>
        i === base.slot! - 1 ? materialOf(t, base, undefined, form).optics : f,
      ),
    };
  }
  if (!form) return m;
  return {
    ...m,
    filaments: m.filaments.map((f, i) =>
      mix.filaments[i]?.transparency ? formOptics(mix.filaments[i], form) : f,
    ),
  };
}

/** Linear colour of a part of a mix: one-filament `predictPart`'s geometry with the mix's sub-layers. */
function predictMix(
  m: ModelV2,
  recipe: Recipe,
  thicknessMm: number,
  background: NonNullable<Transparency['background']>,
  surface: boolean,
  sceneR: number,
): RGB {
  const ob = partObservation(
    m,
    recipe.slots[0],
    thicknessMm,
    background,
    sceneR,
    undefined,
    surface ? { n: FORM_INDEX } : undefined,
  );
  const ref = {
    comps: recipe.slots.map((s) => s - 1),
    ratios: recipe.ratios,
  };
  const out: RGB = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const input = buildKernelInput(
      ob.model,
      ref,
      ob.geom,
      c,
      previewPhotons(thicknessMm),
      7,
    ).input;
    out[c] = runKernel(
      surface ? { ...input, surface: { n: FORM_INDEX } } : input,
    ).value;
  }
  return out;
}

export interface SeeThroughColor {
  lin: RGB;
  hex: string;
  thicknessMm: number;
}

const cache = new Map<string, SeeThroughColor>();

/** The filament of a see-through part: its colour, see-through kind and, with a model, its 1-based slot. */
export type SeeThroughFilament = Pick<
  SetFilament,
  'hex' | 'transparency' | 'td'
> & {
  slot?: number;
};

const v2Of = new WeakMap<Model, ModelV2>();
const engineOf = (model: Model): ModelV2 => {
  let v = v2Of.get(model);
  if (!v) v2Of.set(model, (v = engineModel(model)));
  return v;
};

/**
 * Material of a part. With a model and a slot of it, the slot's filament is the material (its optics and the
 * model's index ratio) (stage 3C G1: one representation). Without them the prior (`spoolOptics`) of that
 * filament, which is what a printed part is made of, and the generic index ratio of PLA. The group's own stored
 * kind, tint and attenuation (older files) count only without a see-through filament.
 */
function materialOf(
  t: Transparency,
  filament: SeeThroughFilament | undefined,
  model: Model | undefined,
  form: SeeThroughForm | null = SEE_THROUGH_FORM,
): { model?: ModelV2; slot?: number; optics: FilamentOpticsV2; ri: number } {
  const slot = filament?.slot;
  if (form && filament?.transparency)
    return {
      optics: formOptics(filament, form),
      ri: model ? engineOf(model).ri : genericShared().ri,
    };
  if (model && slot !== undefined && model.filaments[slot - 1]) {
    const m = engineOf(model);
    return { model: m, slot, optics: m.filaments[slot - 1], ri: m.ri };
  }
  return {
    optics: spoolOptics({
      // without a see-through filament, the group's own stored tint
      hex: filament ? filament.hex : t.tintHex,
      td: filament?.td,
      attenuationMm: (filament?.transparency ?? t).attenuationMm,
    }),
    ri: genericShared().ri,
  };
}

const keyOf = (
  t: Transparency,
  mm: number,
  filament?: SeeThroughFilament,
  model?: Model,
  mix?: SeeThroughMix,
  form: SeeThroughForm | null = SEE_THROUGH_FORM,
  sceneR?: number,
): string => {
  const mat = materialOf(t, filament, model, form);
  return JSON.stringify([
    mix && filament
      ? [
          mix.recipe,
          mix.recipe.slots.map((s) => {
            const f = mixModel(t, mix, filament, model, form).filaments[s - 1];
            return [Array.from(f.mut), Array.from(f.alb), f.g ?? 0];
          }),
        ]
      : null,
    form,
    t.kind,
    t.background ?? 'white',
    mm,
    Array.from(mat.optics.mut),
    Array.from(mat.optics.alb),
    mat.optics.g ?? 0,
    mat.ri,
    // the model's observation and the prior's are computed differently, also where their optics agree
    !!mat.model,
    ...(sceneR === undefined ? [] : [sceneR]),
  ]);
};

/** Key of one colour request: the optics, index ratio, thickness and background that decide it. */
export const seeKey = keyOf;

/**
 * The light model a see-through part is predicted on (stage 3C G1, one representation with the mixes). The set's
 * estimate is published as the active calibration (uncalibrated or partial) when `ensureEstimate` finishes, so
 * `active` is then the very model the mix path uses. Until then there is none and the group's tint prior is shown
 * (the app marks that state provisional through the estimate state). `current` is read only when `active`: the
 * store's synchronous fallback (`composeModel`, seconds on the main thread) is never started for the preview.
 */
export const partLightModel = <M>(
  active: boolean,
  current: () => M,
): M | undefined => (active ? current() : undefined);

/** The colour when it is already computed (no work), else undefined. */
export const cachedSeeThroughColor = (
  t: Transparency,
  mm: number,
  filament?: SeeThroughFilament,
  model?: Model,
  mix?: SeeThroughMix,
  sceneR?: number,
): SeeThroughColor | undefined =>
  cache.get(keyOf(t, mm, filament, model, mix, SEE_THROUGH_FORM, sceneR));

/**
 * Predicted colour of a see-through part of the given thickness over the control's background (default white),
 * seen along its thickness. Deterministic (fixed seed) and cached. With `model` and the filament's slot the
 * part is made of that filament, as in the mixes (`predictPart` on the model); otherwise the prior of that
 * filament (see `materialOf`).
 */
export function seeThroughColor(
  t: Transparency,
  thicknessMm: number,
  filament?: SeeThroughFilament,
  model?: Model,
  mix?: SeeThroughMix,
  form: SeeThroughForm | null = SEE_THROUGH_FORM,
  /** reflectance behind a part whose background is 'scene' */
  sceneR?: number,
): SeeThroughColor {
  const key = keyOf(t, thicknessMm, filament, model, mix, form, sceneR);
  const hit = cache.get(key);
  if (hit) return hit;
  const value =
    mix && filament
      ? predictMix(
          mixModel(t, mix, filament, model, form),
          mix.recipe,
          thicknessMm,
          t.background ?? 'white',
          !!form?.surface,
          sceneR ?? DEFAULT_SCENE_R,
        )
      : predictPure(t, thicknessMm, filament, model, form, sceneR);
  const lin: RGB = [
    Math.min(1, Math.max(0, value[0])),
    Math.min(1, Math.max(0, value[1])),
    Math.min(1, Math.max(0, value[2])),
  ];
  const out = { lin, hex: linToHex(lin), thicknessMm };
  if (cache.size > 200) cache.clear();
  cache.set(key, out);
  return out;
}

/** The same of the filament alone. */
function predictPure(
  t: Transparency,
  thicknessMm: number,
  filament: SeeThroughFilament | undefined,
  model: Model | undefined,
  form: SeeThroughForm | null,
  sceneR: number | undefined,
): RGB {
  const mat = materialOf(t, filament, model, form);
  const background = t.background ?? 'white';
  const opts = {
    photons: previewPhotons(thicknessMm),
    thicknessMm,
    background,
    ...(sceneR === undefined ? {} : { sceneReflectance: sceneR }),
    ...(form?.surface ? { surface: { n: FORM_INDEX } } : {}),
  };
  // a registered surface needs the model path of predictPart, with the form's optics on a one-filament model
  if (form?.surface)
    return predictPart(
      {
        ...engineOf({ ...genericShared(), filaments: [] } as Model),
        ri: mat.ri,
        filaments: [mat.optics],
      },
      t,
      { ...opts, slot: 1 },
    ).value;
  return mat.model
    ? predictPart(mat.model, t, { ...opts, slot: mat.slot }).value
    : predictPart({ ri: mat.ri }, t, { ...opts, optics: mat.optics }).value;
}

const thick = new WeakMap<LoadedModel, Map<string, PartThickness | null>>();

/** Thickness measured from the mesh for the group of `members` ('auto'), cached per model. */
export function autoThickness(
  model: LoadedModel,
  members: readonly number[],
): PartThickness | null {
  let m = thick.get(model);
  if (!m) thick.set(model, (m = new Map()));
  const k = members.join(',');
  if (!m.has(k))
    m.set(
      k,
      localThickness(model.positions, model.states, model.partIds, members),
    );
  return m.get(k) ?? null;
}

/** Thickness used when the mesh gives none (no triangles of the group): a typical wall, mm. */
export const FALLBACK_THICKNESS_MM = 2;
