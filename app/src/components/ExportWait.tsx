import { useEffect, useSyncExternalStore } from 'react';
import * as Sets from '../lib/sets';

/** What an export shows while it waits for the full colour estimate: plain-language progress and a cancel. */
export function ExportWait({ onCancel }: { onCancel: () => void }) {
  const p = useSyncExternalStore(Sets.subscribeRebake, Sets.getRebake);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onCancel]);
  const frac = p?.frac ?? 0;
  const pct = Math.round(frac * 100);
  return (
    <div className="overlay xd-overlay">
      <div
        className="dialog xd"
        role="dialog"
        aria-modal="true"
        aria-label="Finishing the colour estimate"
        data-testid="export-wait"
      >
        <header className="xd-head">
          <h2>Export 3MF</h2>
        </header>
        <div className="xd-body">
          <p role="status">
            Finishing the colour estimate for your filaments: {pct} %
          </p>
          <progress
            value={frac}
            max={1}
            aria-label="Finishing the colour estimate"
          />
          <p>
            The export uses the finished estimate, so the colours you export are
            the ones it predicts. This takes a few minutes the first time for a
            new set of filaments.
          </p>
          <button className="ui-btn" onClick={onCancel}>
            Cancel export
          </button>
        </div>
      </div>
    </div>
  );
}
