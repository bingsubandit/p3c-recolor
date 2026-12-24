// See-through (transparent) solid parts: which filament slot a see-through group prints in, the preview colour
// of the part (docs/transparency-model.md, predictPart, UNCALIBRATED) and the print setting the export writes.
// Scope: closed-mesh solid parts through their volume only, never surface alpha.
import { linToHex, type RGB } from './color';
import { genericShared } from './genericOptics';
import { engineModel } from './lightmodel/engine';
import type { Model } from './lightmodel/model';
import { predictPart, transparentOptics } from './lightmodel/v2/transparent';
import type { FilamentOpticsV2, ModelV2 } from './lightmodel/v2/types';
import type { SetFilament } from './filaments';
import type { Transparency } from './palette';
import { localThickness, type PartThickness } from './partThickness';
import type { LoadedModel } from './types';

/** Infill the export writes on a see-through part (per part in model_settings.config). */
export const SEE_THROUGH_INFILL_PCT = 100;
/** Infill pattern of the part: gyroid is invalid at 100% in Bambu Studio (docs/bambu-studio-notes.md). */
export const SEE_THROUGH_INFILL_PATTERN = 'zig-zag';
/**
 * Top and bottom shell layers written on the part: so many that the whole part is shell (solid) and keeps its own
 * filament. A part's sparse infill is merged with the infill of touching parts and printed with alternating
 * filaments even at 100% (docs/bambu-studio-notes.md), so 100% infill alone is not enough.
 */
export const SEE_THROUGH_SHELL_LAYERS = 999;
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

/** Filaments of the set that are clear or tinted and may be used in a model. */
export const seeThroughFilaments = (
  filaments: readonly SetFilament[],
): SetFilament[] =>
  filaments.filter((f) => !!f.transparency && !f.calibrationOnly);

/**
 * Slot (1-based) a see-through group prints in: the filament the user picked (`t.slot`) when it is still a
 * clear or tinted one of the set, else the first filament of the same kind (clear for clear, tinted for
 * tinted). Undefined when the set has none: the group then stays opaque.
 */
export function resolveSeeThroughSlot(
  t: Pick<Transparency, 'kind' | 'slot'>,
  filaments: readonly SetFilament[],
): number | undefined {
  const c = seeThroughFilaments(filaments);
  if (t.slot !== undefined && c.some((f) => f.slot === t.slot)) return t.slot;
  return c.find((f) => f.transparency!.kind === t.kind)?.slot;
}

export interface SeeThroughColor {
  lin: RGB;
  hex: string;
  thicknessMm: number;
}

const cache = new Map<string, SeeThroughColor>();

/** The filament of a see-through part: its colour, see-through kind and, with a model, its 1-based slot. */
export type SeeThroughFilament = Pick<SetFilament, 'hex' | 'transparency'> & {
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
 * model's index ratio) and the group's own tint and attenuation are not used (stage 3C G1: one representation).
 * Without them the group's tint prior (`transparentOptics`) and the generic index ratio of PLA.
 */
function materialOf(
  t: Transparency,
  filament: SeeThroughFilament | undefined,
  model: Model | undefined,
): { model?: ModelV2; slot?: number; optics: FilamentOpticsV2; ri: number } {
  const slot = filament?.slot;
  if (model && slot !== undefined && model.filaments[slot - 1]) {
    const m = engineOf(model);
    return { model: m, slot, optics: m.filaments[slot - 1], ri: m.ri };
  }
  return {
    optics: transparentOptics(
      {
        ...t,
        attenuationMm: t.attenuationMm ?? filament?.transparency?.attenuationMm,
      },
      filament?.hex,
    ),
    ri: genericShared().ri,
  };
}

const keyOf = (
  t: Transparency,
  mm: number,
  filament?: SeeThroughFilament,
  model?: Model,
): string => {
  const mat = materialOf(t, filament, model);
  return JSON.stringify([
    t.kind,
    t.background ?? 'white',
    mm,
    Array.from(mat.optics.mut),
    Array.from(mat.optics.alb),
    mat.optics.g ?? 0,
    mat.ri,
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
): SeeThroughColor | undefined => cache.get(keyOf(t, mm, filament, model));

/**
 * Predicted colour of a see-through part of the given thickness over the control's background (default white),
 * seen along its thickness. Deterministic (fixed seed) and cached. With `model` and the filament's slot the
 * part is made of that filament, as in the mixes (`predictPart` on the model); otherwise `filament` supplies the
 * tint of a tinted part without its own tint colour and its attenuation length when the control gives none.
 */
export function seeThroughColor(
  t: Transparency,
  thicknessMm: number,
  filament?: SeeThroughFilament,
  model?: Model,
): SeeThroughColor {
  const key = keyOf(t, thicknessMm, filament, model);
  const hit = cache.get(key);
  if (hit) return hit;
  const mat = materialOf(t, filament, model);
  const opts = {
    photons: previewPhotons(thicknessMm),
    thicknessMm,
    background: t.background ?? 'white',
  };
  const p = mat.model
    ? predictPart(mat.model, t, { ...opts, slot: mat.slot })
    : predictPart({ ri: mat.ri }, t, { ...opts, optics: mat.optics });
  const lin: RGB = [
    Math.min(1, Math.max(0, p.value[0])),
    Math.min(1, Math.max(0, p.value[1])),
    Math.min(1, Math.max(0, p.value[2])),
  ];
  const out = { lin, hex: linToHex(lin), thicknessMm };
  if (cache.size > 200) cache.clear();
  cache.set(key, out);
  return out;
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
