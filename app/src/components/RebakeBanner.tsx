import { LinkButton } from '../ui/Button';
import { useSyncExternalStore } from 'react';
import * as Sets from '../lib/sets';
import {
  getEstimateProgress,
  subscribeEstimateProgress,
} from '../lib/userState/estimates';
import {
  getBakeProgress,
  getBakeRunning,
  subscribeBakeProgress,
} from '../lib/topRecipe';
import { Message } from '../ui/Message';
import {
  getProgress,
  subscribeProgress,
} from '../lib/calibration/recalculate';

/** The same indicator while a setup file that is being loaded is checked, and nothing to stop. */
function LoadBanner() {
  const frac = useSyncExternalStore(
    subscribeEstimateProgress,
    getEstimateProgress,
  );
  if (frac === null) return <SlopeBanner />;
  return (
    <Message kind="working" testId="load-progress">
      Loading file {Math.round(frac * 100)}%
      <progress
        className="vh"
        value={frac}
        max={1}
        aria-label="Loading file"
      />
    </Message>
  );
}

/** The same indicator while the sloped faces' colours are computed. */
function SlopeBanner() {
  const running = useSyncExternalStore(subscribeBakeProgress, getBakeRunning);
  const frac = useSyncExternalStore(subscribeBakeProgress, getBakeProgress);
  if (!running) return null;
  return (
    <Message kind="working" testId="slope-progress">
      Updating colours {Math.round(frac * 100)}%
      <progress
        className="vh"
        value={frac}
        max={1}
        aria-label="Updating colours"
      />
    </Message>
  );
}

/** The same indicator while a saved calibration is brought up to date. */
function RecalculationBanner() {
  const frac = useSyncExternalStore(subscribeProgress, getProgress);
  if (frac === null) return <LoadBanner />;
  return (
    <Message kind="working" testId="recalculation-progress">
      Updating colours {Math.round(frac * 100)}%
      <progress
        className="vh"
        value={frac}
        max={1}
        aria-label="Updating colours"
      />
    </Message>
  );
}

/** Progress of the background re-bake after a filament change, with a stop button. */
export function RebakeBanner() {
  const p = useSyncExternalStore(Sets.subscribeRebake, Sets.getRebake);
  if (!p) return <RecalculationBanner />;
  const pct = Math.round(p.frac * 100);
  return (
    <Message
      kind="working"
      testId="rebake-progress"
      actions={<LinkButton onClick={() => Sets.stopRebake()}>Stop</LinkButton>}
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
