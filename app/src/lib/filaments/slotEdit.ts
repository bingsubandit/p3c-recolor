// Pure helpers behind the filament picker and the custom editor (UI stage 3): turn a database entry or the
// editor form into a SetFilament for a slot, and say what a slot's identity keeps.
import { isHex, type SetFilament } from '../filaments';
import { toFilamentDraft, type OpenPrintTagEntry } from './openprinttag';
import { seeThroughKind } from './seeKind';

export const MATERIALS = [
  'PLA',
  'PETG',
  'ABS',
  'ASA',
  'TPU',
  'PC',
  'PA',
  'PVA',
  'Other',
] as const;

/** Form state of the custom filament editor (strings, as typed). */
export interface FilamentForm {
  name: string;
  brand: string;
  material: string;
  hex: string;
  /** typed TD in mm; empty = unknown (estimated) */
  td: string;
  see: boolean;
  /** attenuation length in mm, typed */
  attenuation: string;
}

export const formOf = (f: SetFilament): FilamentForm => ({
  name: f.name,
  brand: f.brand ?? '',
  material: f.material ?? '',
  hex: f.hex,
  td: f.td === undefined ? '' : String(f.td),
  see: !!f.transparency,
  attenuation:
    f.transparency?.attenuationMm === undefined
      ? ''
      : String(f.transparency.attenuationMm),
});

export const blankForm = (): FilamentForm => ({
  name: '',
  brand: '',
  material: 'PLA',
  hex: '#808080',
  td: '',
  see: false,
  attenuation: '',
});

/** Problems of the form in words (empty = can be saved). */
export function formProblems(f: FilamentForm): string[] {
  const out: string[] = [];
  if (!f.name.trim()) out.push('Give the filament a name.');
  if (!isHex(f.hex)) out.push('The colour must look like #aabbcc.');
  if (f.td.trim() !== '' && !(+f.td > 0))
    out.push('TD must be a number above 0, or empty if unknown.');
  if (f.see && f.attenuation.trim() !== '' && !(+f.attenuation > 0))
    out.push('Light reaches must be a number above 0 mm, or empty.');
  return out;
}

/** A database entry as the filament of `slot`. A new filament: no stored identity, optics or role override. */
export function fromEntry(slot: number, e: OpenPrintTagEntry): SetFilament {
  const d = toFilamentDraft(e);
  return {
    slot,
    brand: d.brand,
    name: d.name,
    hex: d.hex ?? '#808080',
    ...(d.td !== undefined ? { td: d.td } : {}),
    ...(d.td !== undefined && d.tdSource ? { tdSource: d.tdSource } : {}),
    ...(d.td !== undefined && d.tdAtLeast ? { tdAtLeast: true } : {}),
    ...(d.material ? { material: d.material } : {}),
    ...(d.seeThrough ? { transparency: { kind: d.seeThrough } } : {}),
  };
}

/**
 * The editor form as the filament of `slot`. `prev` is the filament being edited (absent for a new one):
 * its stored id, fitted optics and role override stay only while colour and TD are unchanged, so a changed
 * filament is never taken for the measured one. A see-through filament's kind stays while its colour does, else
 * it follows from the colour.
 */
export function fromForm(
  slot: number,
  f: FilamentForm,
  prev?: SetFilament,
): SetFilament {
  const hex = f.hex.toLowerCase();
  const td = f.td.trim() === '' ? undefined : +f.td;
  const same = !!prev && prev.hex.toLowerCase() === hex && prev.td === td;
  return {
    slot,
    ...(f.brand.trim() ? { brand: f.brand.trim() } : {}),
    name: f.name.trim(),
    hex: f.hex,
    ...(td !== undefined ? { td } : {}),
    ...(f.material ? { material: f.material } : {}),
    ...(f.see
      ? {
          transparency: {
            kind:
              prev?.transparency && prev.hex.toLowerCase() === hex
                ? prev.transparency.kind
                : seeThroughKind(hex),
            ...(f.attenuation.trim() !== ''
              ? { attenuationMm: +f.attenuation }
              : {}),
          },
        }
      : {}),
    ...(td !== undefined && prev?.td === td && prev.tdSource
      ? { tdSource: prev.tdSource }
      : {}),
    ...(td !== undefined && prev?.td === td && prev.tdAtLeast
      ? { tdAtLeast: true }
      : {}),
    ...(prev?.calibrationOnly ? { calibrationOnly: true } : {}),
    ...(same && prev?.id ? { id: prev.id } : {}),
    ...(same && prev?.abbr ? { abbr: prev.abbr } : {}),
    ...(same && prev?.optics ? { optics: prev.optics } : {}),
  };
}
