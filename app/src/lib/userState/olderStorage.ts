// Stored data of another version of the site is not read. What the app would write over is copied beside its key
// first; where the browser does not take the copy, the original stays and is not written over.
import { emptyStore } from '../calibration/records';
import { SETUP_VERSION } from '../defaultSets';
import {
  keepDamaged,
  keepOriginal,
  KEYS,
  lsMem,
  lsRemove,
  lsWriteJSON,
  releaseOriginals,
} from '../state/storage';
import { SESSION_VERSION } from '../state/session';
import { isOlderState, parseUserState } from './schema';

type Get = (key: string) => string | null | undefined;

const json = (text: string | null | undefined) => {
  try {
    return JSON.parse(text ?? 'null') as Record<string, unknown> | null;
  } catch {
    return null;
  }
};
const otherVersion = (text: string | null | undefined, v: number): boolean => {
  const j = json(text);
  return !!j && j.v !== v;
};
/** Fits of before the one calibration store: a library with some in it, and no store. */
const libraryFits = (get: Get): boolean =>
  !get(KEYS.calibrations) && !!get(KEYS.library)?.includes('"fittedAt"');

/** Whether a Clear backup is of another version: its setup, or fits of before the one store with no setup. */
export const holdsOtherVersion = (get: Get): boolean =>
  otherVersion(get(KEYS.setup), SETUP_VERSION) ||
  (!get(KEYS.setup) && libraryFits(get));

function setAside(key: string): void {
  const text = lsMem()?.getItem(key);
  if (!text) return;
  if (keepDamaged(key, text)) lsRemove(key);
  else keepOriginal(key);
}

/**
 * Call once at the start, before anything is written. Returns what was found of another version: `setup` when it is
 * the setup alone, which the stored user state may still give back.
 */
export function setAsideOlderStorage(): 'setup' | 'other' | undefined {
  releaseOriginals();
  let other = false;
  const get: Get = (key) => lsMem()?.getItem(key);
  if (libraryFits(get)) {
    other = true;
    lsWriteJSON(KEYS.calibrations, emptyStore());
  }
  const setup = otherVersion(get(KEYS.setup), SETUP_VERSION);
  if (setup) setAside(KEYS.setup);
  if (otherVersion(get(KEYS.session), SESSION_VERSION)) {
    other = true;
    setAside(KEYS.session);
  }
  const { state } = parseUserState(json(get(KEYS.userState)));
  if (state && isOlderState(state)) {
    other = true;
    setAside(KEYS.userState);
  }
  // corrections an older version held until their filaments were named
  for (const key of [KEYS.corrections, KEYS.correctionsQuarantine])
    if (get(key)) {
      other = true;
      setAside(key);
    }
  return other ? 'other' : setup ? 'setup' : undefined;
}
