import { useSyncExternalStore } from 'react';
import * as Sets from '../lib/sets';
import { Message } from '../ui/Message';

/** Progress of the background re-bake after a filament change, with a stop button. */
export function RebakeBanner() {
  const p = useSyncExternalStore(Sets.subscribeRebake, Sets.getRebake);
  if (!p) return null;
  const pct = Math.round(p.frac * 100);
  return (
    <Message
      kind="working"
      testId="rebake-progress"
      actions={
        <button
          type="button"
          className="linkbtn"
          onClick={() => Sets.cancelRebake()}
        >
          Stop
        </button>
      }
    >
      Updating colours {pct}%
      <progress
        className="vh"
        value={p.frac}
        max={1}
        aria-label="Updating colours"
      />
    </Message>
  );
}
