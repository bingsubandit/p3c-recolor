// Stored data of an older version of the site is not read. What the app would write over is copied beside its key
// first, so nothing is lost; everything else stays where it is.
import { emptyStore } from '../calibration/records';
import { SETUP_VERSION } from '../defaultSets';
import {
  keepDamaged,
  KEYS,
  lsMem,
  lsRemove,
  lsWriteJSON,
} from '../state/storage';
import { SESSION_VERSION } from '../state/session';
import { isOlderState, parseUserState } from './schema';

const read = (key: string): Record<string, unknown> | null => {
  try {
    return JSON.parse(lsMem()?.getItem(key) ?? 'null') as Record<
      string,
      unknown
    > | null;
  } catch {
    return null;
  }
};

/** Copy a key's text aside and clear the key; it stays where the browser does not take the copy. */
function setAside(key: string): void {
  const text = lsMem()?.getItem(key);
  if (text && keepDamaged(key, text)) lsRemove(key);
}

/**
 * Call once at the start, before anything is written. Returns whether stored data of an older version was found.
 */
export function setAsideOlderStorage(): boolean {
  let found = false;
  // fits of before the one store: a library with some in it, and no store yet
  if (
    !lsMem()?.getItem(KEYS.calibrations) &&
    lsMem()?.getItem(KEYS.library)?.includes('"fittedAt"')
  ) {
    found = true;
    setAside(KEYS.setup);
    lsWriteJSON(KEYS.calibrations, emptyStore());
  }
  const setup = read(KEYS.setup);
  if (setup && setup.v !== SETUP_VERSION) {
    found = true;
    setAside(KEYS.setup);
  }
  const session = read(KEYS.session);
  if (session && session.v !== SESSION_VERSION) {
    found = true;
    setAside(KEYS.session);
  }
  const { state } = parseUserState(read(KEYS.userState));
  if (state && isOlderState(state)) {
    found = true;
    setAside(KEYS.userState);
  }
  return found;
}
