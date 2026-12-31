// The set a user starts with is the unbranded GENERIC_SET. The set of the particular spools (BUILTIN_SET) is one a
// stored setup may hold, under its own id.
import {
  BUILTIN_SET,
  DEFAULT_SET_ID,
  GENERIC_SET,
  LEGACY_SET_ID,
  type FilamentSet,
} from './filaments';
import { deepEqual } from './undo/equal';
import { filamentKey, identityOfLegacy } from './userState/identity';

/** Version of the stored setup; another version's is not read. */
export const SETUP_VERSION = 2;

const copyOf = (s: FilamentSet, id: string, name: string): FilamentSet => ({
  id,
  name,
  filaments: s.filaments.map((f) => ({ ...f })),
});
export const genericSet = (id = DEFAULT_SET_ID): FilamentSet =>
  copyOf(GENERIC_SET, id, GENERIC_SET.name);
/** The set of the particular spools. */
export const legacySet = (): FilamentSet =>
  copyOf(BUILTIN_SET, LEGACY_SET_ID, GENERIC_SET.name);

/** The default set as it came: there is nothing of the user's in it. */
export const isUntouchedDefault = (s: FilamentSet): boolean =>
  s.id === DEFAULT_SET_ID && deepEqual(s, genericSet());

/** A list of sets is never empty. */
export const withDefault = (sets: FilamentSet[]): FilamentSet[] =>
  sets.length ? sets : [genericSet()];

export const SPOOL_KEYS: readonly string[] = BUILTIN_SET.filaments.map((f) =>
  filamentKey(identityOfLegacy(f)),
);
