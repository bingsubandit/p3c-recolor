import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { History, Snapshot } from './history';

/** The history's current snapshot; re-renders when it changes. */
export function useHistory<S>(history: History<S>): Snapshot<S> {
  return useSyncExternalStore(history.subscribe, history.snapshot);
}

export interface Gesture<S> {
  /**
   * Apply `next` live. The first call of a gesture (or one with a different `key`) opens a transaction labelled
   * `label`; later calls with the same key only update it.
   */
  change(key: string, label: string, next: S): void;
}

const GESTURE_END_EVENTS = ['pointerup', 'pointercancel', 'keyup', 'focusout'];

/**
 * One undo step per gesture of a continuous input (range drag, held key, colour picker, typed field). A
 * transaction opened with `change` closes when the pointer is released or cancelled, a key is released or focus
 * leaves, whichever comes first; any other history operation closes it too.
 */
export function useGesture<S>(
  history: History<S>,
  doc: Document = document,
): Gesture<S> {
  const openKey = useRef<string | null>(null);
  useEffect(() => {
    const end = () => {
      openKey.current = null;
      history.commit();
    };
    for (const t of GESTURE_END_EVENTS) doc.addEventListener(t, end);
    return () => {
      for (const t of GESTURE_END_EVENTS) doc.removeEventListener(t, end);
    };
  }, [history, doc]);
  return useMemo(
    () => ({
      change(key, label, next) {
        if (!history.inTransaction || openKey.current !== key) {
          history.begin(label);
          openKey.current = key;
        }
        history.update(next);
      },
    }),
    [history],
  );
}
