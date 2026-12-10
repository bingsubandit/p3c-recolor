import { useSyncExternalStore } from 'react';
import * as Sets from '../lib/sets';

/** Progress of the background re-bake after a filament change, with a cancel button. */
export function RebakeBanner() {
  const p = useSyncExternalStore(Sets.subscribeRebake, Sets.getRebake);
  if (!p) return null;
  const pct = Math.round(p.frac * 100);
  return (
    <div className="rebake" role="status" data-testid="rebake-progress">
      <span>Updating colour predictions… {pct}%</span>
      <progress
        value={p.frac}
        max={1}
        aria-label="Updating colour predictions"
      />
      <button className="ghost small" onClick={() => Sets.cancelRebake()}>
        Cancel
      </button>
    </div>
  );
}
