// Starts the recalculation of saved calibrations (lib/calibration/recalculate.ts) once the stored setup is in
// effect, and again when the set or printer changes. It runs in the background; its result waits until no
// calibration or export is open, and is announced once.
import { useEffect, useRef } from 'react';
import {
  recalculateDue,
  recalculationOn,
  setProgress,
  undoRecalculation,
} from '../lib/calibration/recalculate';
import { calPhotonsOverride } from '../lib/debug';

/** How often a finished result looks whether it may be shown, ms. */
const WAIT_MS = 500;

export function useRecalculation(
  /** undefined until the stored setup is restored; a new value for every change of it */
  setupVersion: number | undefined,
  busy: boolean,
  onDone: (undo: () => void) => void,
): void {
  const state = useRef({ busy, onDone, running: false, again: false });
  state.current.busy = busy;
  state.current.onDone = onDone;
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (setupVersion === undefined || !recalculationOn()) return;
    const s = state.current;
    if (s.running) {
      s.again = true;
      return;
    }
    s.running = true;
    const ac = new AbortController();
    abort.current = ac;
    void (async () => {
      try {
        do {
          s.again = false;
          const done = await recalculateDue({
            signal: ac.signal,
            photons: calPhotonsOverride(),
            onProgress: setProgress,
            ready: async () => {
              while (s.busy && !ac.signal.aborted)
                await new Promise((r) => setTimeout(r, WAIT_MS));
            },
          });
          setProgress(null);
          if (done && (done.cards.length || done.swatches.length))
            s.onDone(() => void undoRecalculation(done));
        } while (s.again && !ac.signal.aborted);
      } catch {
        // nothing was replaced: it is tried again at the next start
      } finally {
        setProgress(null);
        s.running = false;
      }
    })();
  }, [setupVersion]);
}
