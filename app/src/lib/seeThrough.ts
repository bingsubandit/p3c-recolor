// See-through (transparent) solid parts: which filament slot a see-through group prints in, the preview colour
// of the part (docs/transparency-model.md, predictPart, UNCALIBRATED) and the print setting the export writes.
// Scope: closed-mesh solid parts through their volume only, never surface alpha.
import { linToHex, type RGB } from './color';
import { predictPart } from './lightmodel/v2/transparent';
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
/** Index ratio of the existing fit, used when no calibrated model gives one (model_cone.json: 0.6). */
export const SEE_THROUGH_RI = 0.6;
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

/** Filaments of the set that are clear or tinted. */
export const seeThroughFilaments = (
  filaments: readonly SetFilament[],
): SetFilament[] => filaments.filter((f) => !!f.transparency);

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

const keyOf = (
  t: Transparency,
  mm: number,
  filament?: Pick<SetFilament, 'hex' | 'transparency'>,
  ri: number = SEE_THROUGH_RI,
): string =>
  JSON.stringify([
    {
      ...t,
      attenuationMm: t.attenuationMm ?? filament?.transparency?.attenuationMm,
    },
    mm,
    filament?.hex,
    ri,
  ]);

/** Key of one colour request: the optics, thickness and background that decide it. */
export const seeKey = keyOf;

/** The colour when it is already computed (no work), else undefined. */
export const cachedSeeThroughColor = (
  t: Transparency,
  mm: number,
  filament?: Pick<SetFilament, 'hex' | 'transparency'>,
  ri?: number,
): SeeThroughColor | undefined => cache.get(keyOf(t, mm, filament, ri));

/**
 * Predicted colour of a see-through part of the given thickness over the control's background (default white),
 * seen along its thickness. Deterministic (fixed seed) and cached. `filament` supplies the tint of a tinted part
 * without its own tint colour and its attenuation length when the control gives none.
 */
export function seeThroughColor(
  t: Transparency,
  thicknessMm: number,
  filament?: Pick<SetFilament, 'hex' | 'transparency'>,
  ri: number = SEE_THROUGH_RI,
): SeeThroughColor {
  const tt: Transparency = {
    ...t,
    attenuationMm: t.attenuationMm ?? filament?.transparency?.attenuationMm,
  };
  const key = keyOf(t, thicknessMm, filament, ri);
  const hit = cache.get(key);
  if (hit) return hit;
  const p = predictPart({ ri }, tt, {
    photons: previewPhotons(thicknessMm),
    thicknessMm,
    background: t.background ?? 'white',
    fallbackHex: filament?.hex,
  });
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
