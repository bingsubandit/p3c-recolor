import { useEffect, useState, type ReactNode } from 'react';
import { syncFromOtherTab } from '../lib/corrections';
import { joinTabs } from '../lib/state/tabs';
import { recover, type Repair } from '../lib/userState/clear';
import { Panel } from '../ui';
import '../styles/startup.css';

/** How long a start may wait for another tab before it says so. */
const SAY_WAITING_MS = 3000;

const Notice = ({ title, text }: { title: string; text?: string }) => (
  <main className="startup" role="alert">
    <Panel card title={title}>
      {text && <p>{text}</p>}
    </Panel>
  </main>
);

/**
 * Everything before the app: wait for a tab that is clearing or restoring the setup, then take back a change that
 * a closed tab left half done. While that cannot be done the app does not start, so nothing writes over it.
 */
export function Startup({
  children,
}: {
  children: (repaired: Repair) => ReactNode;
}) {
  const [state, setState] = useState<Repair | 'joining' | 'slow'>('joining');
  useEffect(() => {
    let live = true;
    const slow = setTimeout(
      () => setState((s) => (s === 'joining' ? 'slow' : s)),
      SAY_WAITING_MS,
    );
    void joinTabs()
      .then(recover)
      .catch(() => 'stuck' as const)
      .then((r) => {
        // read at import, before this tab or another one put a half-done change back
        syncFromOtherTab(null);
        if (live) setState(r);
      });
    return () => {
      live = false;
      clearTimeout(slow);
    };
  }, []);
  if (state === 'joining') return null;
  if (state === 'slow') return <Notice title="Waiting for another tab" />;
  if (state === 'waiting' || state === 'stuck')
    return (
      <Notice
        title="Your setup is not lost"
        text="Close the other tabs and reload."
      />
    );
  return children(state);
}
