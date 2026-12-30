// What identifies a set, its filaments and a configuration, and which slots a calibration file matches.
import type * as Cal from './calibration/store';
import type { FilamentSet } from './filaments';
import type { PrinterProfile } from './printers';
import { filamentKey, identityOfLegacy } from './userState/identity';

/**
 * Material identities of a set in slot order (brand, name, hex, TD, material). Written into a calibration's meta;
 * read back only through `identityKeys`, which ignores hex and TD.
 */
export function identityOfSet(s: FilamentSet): string {
  return JSON.stringify(
    s.filaments.map((f) => [
      f.brand ?? null,
      f.name,
      f.hex.toLowerCase(),
      f.td ?? null,
      f.material ?? null,
    ]),
  );
}

/** Filament key of each slot of a recorded identity, in slot order; null when it is absent or unreadable. */
export function identityKeys(identity: string | undefined): string[] | null {
  if (!identity) return null;
  try {
    const tuples = JSON.parse(identity) as unknown;
    if (
      !Array.isArray(tuples) ||
      !tuples.every((t) => Array.isArray(t) && typeof t[1] === 'string')
    )
      return null;
    return tuples.map((t: unknown[]) =>
      filamentKey(
        identityOfLegacy({
          ...(typeof t[0] === 'string' ? { brand: t[0] } : {}),
          name: t[1] as string,
          ...(typeof t[4] === 'string' ? { material: t[4] } : {}),
        }),
      ),
    );
  } catch {
    return null;
  }
}

export const setKeys = (s: FilamentSet): string[] =>
  s.filaments.map((f) => filamentKey(identityOfLegacy(f)));

/** Whether a calibration's table was made for the filaments of a set, slot by slot (hex and TD are not identity). */
export function identityMatches(c: Cal.Calibration, set: FilamentSet): boolean {
  const have = identityKeys(c.meta.identity);
  const want = setKeys(set);
  return (
    !!have && have.length === want.length && have.every((k, i) => k === want[i])
  );
}

/** Which slots of a calibration file calibrate which slots of a set: the filaments match one by one by identity. */
export function matchSlots(
  c: Cal.Calibration,
  set: FilamentSet,
):
  | { ok: true; pairs: { file: number; slot: number }[]; full: boolean }
  | { ok: false; reason: string } {
  const have = identityKeys(c.meta.identity);
  if (!have)
    return {
      ok: false,
      reason:
        'The file does not say which filaments it was made for, so it cannot be matched to this set',
    };
  if (have.length !== c.model.filaments.length)
    return {
      ok: false,
      reason: 'The file lists a different number of filaments than it holds',
    };
  const want = setKeys(set);
  const full = identityMatches(c, set);
  const pairs = want.flatMap((k, slot) => {
    // a filament in two slots: each its own where the order is the file's, else the last, which a calibration records
    const file = full ? slot : have.lastIndexOf(k);
    return file < 0 ? [] : [{ file, slot }];
  });
  if (!pairs.length)
    return {
      ok: false,
      reason: 'None of the filaments in the file is in the active filament set',
    };
  return { ok: true, pairs, full };
}

/**
 * Digest of everything that decides what a baked table or fit means: material identities and recipe
 * inputs of the set (hex, TD, transparency, stored optics) and the printer/process settings.
 */
export function digestOf(s: FilamentSet, p: PrinterProfile): string {
  const text = JSON.stringify({
    set: {
      id: s.id,
      builtin: !!s.builtin,
      f: s.filaments.map((f) => [
        f.slot,
        f.id ?? null,
        f.brand ?? null,
        f.name,
        f.hex,
        f.td ?? null,
        f.material ?? null,
        f.transparency ?? null,
        f.optics ?? null,
      ]),
    },
    printer: {
      id: p.id,
      slots: p.physicalSlots,
      mix: p.maxMixComponents,
      model: p.modelId ?? null,
      info: p.info ?? null,
    },
  });
  return hashText(text);
}
export function hashText(text: string): string {
  let h = 0x811c9dc5; // FNV-1a
  for (let i = 0; i < text.length; i++)
    h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return `${text.length.toString(36)}-${h.toString(36)}`;
}
