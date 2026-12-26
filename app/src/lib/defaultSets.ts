// The set a user starts with, and what a browser that used the earlier built-in set keeps. The app used to ship one
// locked set of particular spools (BUILTIN_SET); now everyone starts with the unbranded GENERIC_SET, and whoever
// used the old one keeps it as an ordinary set, with its calibration, under the same id.
import {
  BUILTIN_SET,
  DEFAULT_SET_ID,
  GENERIC_SET,
  LEGACY_SET_ID,
  type FilamentSet,
} from './filaments';
import { KEYS } from './state/storage';
import { deepEqual } from './undo/equal';
import { filamentKey, identityOfLegacy } from './userState/identity';

/** Version of the stored setup that already lists its sets itself (nothing is built in). */
export const SETUP_VERSION = 2;

const copyOf = (s: FilamentSet, id: string, name: string): FilamentSet => ({
  id,
  name,
  filaments: s.filaments.map((f) => ({ ...f })),
});
export const genericSet = (id = DEFAULT_SET_ID): FilamentSet =>
  copyOf(GENERIC_SET, id, GENERIC_SET.name);
/** The old built-in spools as an ordinary set. */
export const legacySet = (): FilamentSet =>
  copyOf(BUILTIN_SET, LEGACY_SET_ID, GENERIC_SET.name);

/** The default set as it came: there is nothing of the user's in it. */
export const isUntouchedDefault = (s: FilamentSet): boolean =>
  s.id === DEFAULT_SET_ID && deepEqual(s, genericSet());

/** A list of sets is never empty. */
export const withDefault = (sets: FilamentSet[]): FilamentSet[] =>
  sets.length ? sets : [genericSet()];

export const LEGACY_KEYS_OF_SPOOLS: readonly string[] = BUILTIN_SET.filaments.map(
  (f) => filamentKey(identityOfLegacy(f)),
);
const spools = new Set(LEGACY_KEYS_OF_SPOOLS);
const isSpool = (x: unknown): boolean => {
  const f = x as { brand?: unknown; name?: unknown; material?: unknown } | null;
  return (
    typeof f?.name === 'string' &&
    spools.has(
      filamentKey(
        identityOfLegacy({
          name: f.name,
          ...(typeof f.brand === 'string' ? { brand: f.brand } : {}),
          ...(typeof f.material === 'string' ? { material: f.material } : {}),
        }),
      ),
    )
  );
};
const namesSpool = (text: string | undefined): boolean => {
  const t = text?.toLowerCase();
  return !!t && LEGACY_KEYS_OF_SPOOLS.some((k) => t.includes(k));
};

const parse = (text: string | undefined): unknown => {
  try {
    return JSON.parse(text ?? 'null') as unknown;
  } catch {
    return null;
  }
};
type Entries = { entries?: Record<string, unknown> } | undefined;

/**
 * Whether the stored records (texts by storage key) show use of the old built-in spools. Their calibration slot, fits
 * of them, and corrections or prints that name them can only come from that set or from the same spools, at any time.
 * A browser that has not been through this file yet (no `KEYS.defaults`) has only ever had that set, so there a loaded
 * model, a correction or a printed card or swatch counts too.
 */
export function usedOldSet(
  texts: Readonly<Record<string, string | undefined>>,
): boolean {
  if (texts[KEYS.calibration]) return true;
  const lib = parse(texts[KEYS.library]) as
    | (Entries & {
        sets?: Record<string, Entries>;
        quarantine?: Entries;
        history?: Entries;
      })
    | null;
  if (Object.keys(lib?.sets?.[LEGACY_SET_ID]?.entries ?? {}).length)
    return true;
  const holders = [
    lib ?? undefined,
    lib?.quarantine,
    lib?.history,
    ...Object.values(lib?.sets ?? {}),
  ];
  if (holders.some((h) => Object.values(h?.entries ?? {}).some(isSpool)))
    return true;
  const records = [
    KEYS.correctionsBySet,
    KEYS.printedCards,
    KEYS.printedSwatches,
  ];
  if (records.some((k) => namesSpool(texts[k]))) return true;
  if (texts[KEYS.defaults]) return false;
  const session = parse(texts[KEYS.session]) as { project?: unknown } | null;
  if (session?.project) return true;
  return [...records, KEYS.corrections, KEYS.correctionsQuarantine].some(
    (k) => {
      const j = parse(texts[k]) as {
        sets?: object;
        observed?: object;
        length?: number;
      } | null;
      return !!Object.keys(
        (Array.isArray(j) ? j : (j?.sets ?? j?.observed)) ?? {},
      ).length;
    },
  );
}

interface StoredSetup {
  printers?: unknown[];
  sets?: unknown[];
  printerId?: unknown;
  setId?: unknown;
  v?: unknown;
}

/**
 * The stored setup with its sets listed: one of an earlier version gets the old spools' set when the browser used them
 * (the setup names that set as the active one, holds those spools, or `used`), else the unbranded set in the place the
 * built-in one had. Null: nothing stored and nothing used.
 */
export function upgradeSetup<T extends StoredSetup>(
  stored: T | null,
  used: boolean,
): (T & { v: number }) | StoredSetup | null {
  if (stored?.v === SETUP_VERSION) return stored;
  if (!stored)
    return used
      ? {
          printers: [],
          sets: [legacySet()],
          setId: LEGACY_SET_ID,
          v: SETUP_VERSION,
        }
      : null;
  const sets = Array.isArray(stored.sets) ? stored.sets : [];
  const printers = Array.isArray(stored.printers) ? stored.printers : [];
  const setId = stored.setId ?? LEGACY_SET_ID;
  // what "Clear my setup" wrote: nothing of the user's
  const empty = !sets.length && !printers.length;
  const legacy =
    used ||
    (setId === LEGACY_SET_ID && !empty) ||
    sets.some((s) => {
      const fs = (s as { filaments?: unknown } | null)?.filaments;
      return Array.isArray(fs) && fs.some(isSpool);
    });
  const has = sets.some((s) => (s as { id?: unknown })?.id === LEGACY_SET_ID);
  return {
    ...stored,
    sets: has ? sets : [legacy ? legacySet() : genericSet(), ...sets],
    setId: !legacy && setId === LEGACY_SET_ID ? DEFAULT_SET_ID : setId,
    v: SETUP_VERSION,
  };
}
