import { useEffect, useSyncExternalStore } from 'react';
import * as Sets from '../lib/sets';
import { StatusSymbol } from './StatusSymbol';

/** What an export shows while it waits for the full colour estimate: progress and a cancel. */
export function ExportWait({
  name,
  onCancel,
}: {
  name: string;
  onCancel: () => void;
}) {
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
        className="dialog xd xp xp-wait"
        role="dialog"
        aria-modal="true"
        aria-label="Finishing the colour estimate"
        data-testid="export-wait"
      >
        <header className="xp-head">
          <h2>Export {name}</h2>
        </header>
        <div className="xp-body">
          <p className="xp-working" role="status">
            <StatusSymbol kind="working" size={20} />
            Finishing your colours: {pct}%
          </p>
          <progress
            value={frac}
            max={1}
            aria-label="Finishing the colour estimate"
          />
          <p className="xp-small">A few minutes for new filaments, once.</p>
        </div>
        <footer className="xp-foot">
          <span className="grow" />
          <button type="button" className="ui-btn" onClick={onCancel}>
            Cancel export
          </button>
        </footer>
      </div>
    </div>
  );
}
