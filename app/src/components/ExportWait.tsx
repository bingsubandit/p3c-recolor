import { useSyncExternalStore } from 'react';
import * as Sets from '../lib/sets';
import { Button, Dialog, StatusSymbol } from '../ui';

/** What an export shows while it waits for the full colour estimate: progress and a cancel. */
export function ExportWait({
  name,
  onCancel,
}: {
  name: string;
  onCancel: () => void;
}) {
  const p = useSyncExternalStore(Sets.subscribeRebake, Sets.getRebake);
  const frac = p?.frac ?? 0;
  return (
    <Dialog
      title="Finishing the colour estimate"
      head={<h2>Export {name}</h2>}
      className="xp xp-wait"
      closeOnScrim={false}
      onClose={onCancel}
      footer={<Button onClick={onCancel}>Cancel export</Button>}
    >
      <p className="xp-line" role="status">
        <StatusSymbol kind="working" size={20} />
        Finishing your colours: {Math.round(frac * 100)}%
      </p>
      <progress
        value={frac}
        max={1}
        aria-label="Finishing the colour estimate"
      />
      <p className="xp-small">A few minutes for new filaments, once.</p>
    </Dialog>
  );
}
