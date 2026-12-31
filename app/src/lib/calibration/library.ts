// How a calibration is filed: the key of a filament and the shared terms a fit goes with. The light model's optics
// are per filament (mut, albedo per channel) plus shared terms (surface reflection, depth, layer).
import type { SetFilament } from '../filaments';
import { filamentKey, identityOfLegacy } from '../userState/identity';
import type { Model } from '../lightmodel/model';
import type {
  BlackModel,
  BlackParams,
  InteriorModel,
  ModelV2,
} from '../lightmodel/v2/types';

export type OpticsSource = 'calibration' | 'migrated' | 'builtin' | 'import';
/**
 * Optics family (plan 2.6). v1 = legacy kernel with the mirror rback; v2 = reciprocal kernel with
 * physical interior. Optics of different families are never combined in one model.
 */
export type Family = 'v1' | 'v2';

export interface SharedTerms {
  rback: number;
  ri: number;
  layer: number;
  depth: number;
  fittedAt: string;
  /** roof weight of the last calibration that had one */
  roofWeight?: number;
}
/** Shared terms of a v2 fit (kept apart from the v1 ones: different optics, different meaning). */
export interface SharedTermsV2 {
  ri: number;
  interior: InteriorModel;
  blackModel: BlackModel;
  black?: BlackParams;
  layer: number;
  depth: number;
  fittedAt: string;
  /** the calibration plate the fit read: the v3 plate, or the banded nub plate (calibration/bandedV2.ts) */
  plate: 'v3' | 'banded';
  photos: { raw: boolean }[];
  roofWeight?: number;
  /** mm per head visit; absent (older records) loads as DEFAULT_DEPOSIT */
  deposit?: number | number[];
}
const norm = (s: string | undefined) => (s ?? '').trim().toLowerCase();

/**
 * Key a fit is stored under: brand, line, colour and material of the filament (userState/identity.ts). Hex and TD are
 * attributes, so correcting a published hex never orphans a fit.
 */
export const fitKey = (f: SetFilament): string =>
  filamentKey(identityOfLegacy(f));

/** Identity of a filament as the card plans keep it: its explicit id, else brand + name + hex + TD. */
export function filamentId(f: SetFilament): string {
  if (f.id) return `id:${f.id}`;
  return `${norm(f.brand)}|${norm(f.name)}|${norm(f.hex)}|${f.td ?? ''}`;
}

export const sharedOf = (
  m: Model,
  fittedAt: string,
  roofWeight?: number,
): SharedTerms => ({
  rback: m.rback,
  ri: m.ri,
  layer: m.layer,
  depth: m.depth,
  fittedAt,
  ...(roofWeight ? { roofWeight } : {}),
});

/** Shared terms of a ModelV2 fit. */
export const sharedV2Of = (
  m: ModelV2,
  fittedAt: string,
  photos: { raw: boolean }[] = [],
  roofWeight?: number,
  plate: SharedTermsV2['plate'] = 'v3',
): SharedTermsV2 => ({
  ri: m.ri,
  interior: { ...m.interior },
  blackModel: m.blackModel,
  ...(m.black ? { black: { ...m.black } } : {}),
  layer: m.layer,
  depth: m.depth,
  fittedAt,
  plate,
  photos: photos.map((x) => ({ raw: x.raw })),
  ...(m.deposit !== undefined
    ? { deposit: Array.isArray(m.deposit) ? [...m.deposit] : m.deposit }
    : {}),
  ...(roofWeight ? { roofWeight } : {}),
});
