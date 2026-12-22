// Whether this browser has been used before: any key the app stores for its user, other than the project of the last
// session (which is device-local and says nothing about a setup). The user state is written a moment after the first
// start, so a visit that began on the landing is not a first visit the next time.
import { KEYS, ls } from '../state/storage';

const PREFIX = 'p3c-recolor.';

export function isFirstVisit(): boolean {
  const s = ls();
  if (!s) return false;
  try {
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k?.startsWith(PREFIX) && k !== KEYS.session) return false;
    }
  } catch {
    return false;
  }
  return true;
}
