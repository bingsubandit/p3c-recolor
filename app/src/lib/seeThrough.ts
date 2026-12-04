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
const PHOTONS = 3000;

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
  const key = JSON.stringify([tt, thicknessMm, filament?.hex, ri]);
  const hit = cache.get(key);
  if (hit) return hit;
  const p = predictPart({ ri }, tt, {
    photons: PHOTONS,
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
