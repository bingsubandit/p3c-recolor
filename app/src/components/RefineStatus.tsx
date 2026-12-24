import { useSyncExternalStore } from 'react';
import { getRefine, subscribeRefine } from '../lib/calibration/refine';
import { Message } from '../ui/Message';

/**
 * Shown while the recipes the palette uses are re-baked at the finer noise target after a calibration
 * (lib/calibration/refine.ts). The preview is already usable; it updates when the numbers arrive.
 */
export function RefineStatus() {
  const p = useSyncExternalStore(subscribeRefine, getRefine);
  if (!p) return null;
  return (
    <Message kind="working" testId="refining">
      Refining colours {p.done}/{p.total}
    </Message>
  );
}
