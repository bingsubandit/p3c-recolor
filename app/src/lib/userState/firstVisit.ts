// The first-time guide of the landing page stays until it is answered. A browser that has stored nothing yet is
// marked `open` at its first start; the guide then shows on every start until the user completes or dismisses it,
// opens a model or has a setup (`endGuide`). A browser that already stored something before the guide existed has no
// mark and is not a first visit, so it never gets the guide. The mark is a key of its own, device-local: it is not part
// of the user state, so it is neither an undo step, nor part of an identity, nor exported, nor an import conflict.
import { KEYS, ls } from '../state/storage';

const PREFIX = 'p3c-recolor.';

/** Any key the app stores for its user, other than the project of the last session (device-local, says nothing about a setup). */
function hasStoredAnything(s: Storage): boolean {
  try {
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k?.startsWith(PREFIX) && k !== KEYS.session) return true;
    }
  } catch {
    return true;
  }
  return false;
}

/** Whether the guide is still to be shown; marks a browser with nothing stored as `open` on the way. */
export function guideOpen(): boolean {
  const s = ls();
  if (!s) return false;
  try {
    const mark = s.getItem(KEYS.guide);
    if (mark !== null) return mark === 'open';
    if (hasStoredAnything(s)) return false;
    s.setItem(KEYS.guide, 'open');
    return true;
  } catch {
    return false;
  }
}

/** The guide is finished: answered, dismissed, or made unnecessary by a model or a setup. */
export function endGuide(): void {
  try {
    ls()?.setItem(KEYS.guide, 'done');
  } catch {
    /* blocked: the guide then shows again, which is harmless */
  }
}
