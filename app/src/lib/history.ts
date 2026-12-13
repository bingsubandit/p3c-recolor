// Undo / redo for palette edits: a pure, immutable stack of earlier states. The app keeps one History next to
// the PaletteState and restores a stored state as it was (recipes, locks, targets), so a hand-set mix that an
// unlock replaced comes back exactly. Nothing here knows the solver.

/** Longest undo trail kept. */
export const HISTORY_LIMIT = 100;
/** Pushes with the same key closer together than this are one undo step (a slider drag, typing a colour). */
export const COALESCE_MS = 800;

export interface History<T> {
  /** earlier states, oldest first */
  past: T[];
  /** states undone and not yet replaced by a new edit, next redo last */
  future: T[];
  /** key and time of the last push, for coalescing */
  lastKey?: string;
  lastAt?: number;
}

export const emptyHistory = <T>(): History<T> => ({ past: [], future: [] });

export const canUndo = (h: History<unknown>): boolean => h.past.length > 0;
export const canRedo = (h: History<unknown>): boolean => h.future.length > 0;

/**
 * Record `before` (the state an edit is about to replace). A push with the same `key` as the previous one
 * within COALESCE_MS adds no step: the first `before` of a drag is the state to return to. An edit clears the
 * redo trail.
 */
export function pushHistory<T>(
  h: History<T>,
  before: T,
  key?: string,
  now: number = Date.now(),
): History<T> {
  const merge =
    key !== undefined &&
    h.lastKey === key &&
    h.lastAt !== undefined &&
    now - h.lastAt < COALESCE_MS &&
    h.past.length > 0;
  const base = { lastKey: key, lastAt: now, future: [] as T[] };
  if (merge) return { ...h, ...base };
  return { ...base, past: [...h.past, before].slice(-HISTORY_LIMIT) };
}

/** Step back from `present`; null when there is nothing to undo. */
export function undoHistory<T>(
  h: History<T>,
  present: T,
): { history: History<T>; state: T } | null {
  if (!h.past.length) return null;
  const state = h.past[h.past.length - 1];
  return {
    state,
    history: { past: h.past.slice(0, -1), future: [...h.future, present] },
  };
}

/** Step forward from `present`; null when there is nothing to redo. */
export function redoHistory<T>(
  h: History<T>,
  present: T,
): { history: History<T>; state: T } | null {
  if (!h.future.length) return null;
  const state = h.future[h.future.length - 1];
  return {
    state,
    history: { past: [...h.past, present], future: h.future.slice(0, -1) },
  };
}
