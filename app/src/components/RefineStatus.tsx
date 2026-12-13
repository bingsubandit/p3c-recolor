import { useSyncExternalStore } from 'react';
import { getRefine, subscribeRefine } from '../lib/calibration/refine';

/**
 * Subtle note in the status bar while the recipes the palette uses are re-baked at the finer noise target after a
 * calibration (lib/calibration/refine.ts). The preview is already usable; it updates when the numbers arrive.
 */
export function RefineStatus() {
  const p = useSyncExternalStore(subscribeRefine, getRefine);
  if (!p) return null;
  return (
    <span
      className="refining"
      role="status"
      data-testid="refining"
      title="The colours in use are being predicted more precisely. The preview updates when this is done."
    >
      <span className="refdot" aria-hidden="true" />
      Refining colours {p.done}/{p.total}
    </span>
  );
}
