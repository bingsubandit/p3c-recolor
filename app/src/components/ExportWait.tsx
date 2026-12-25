import { useSyncExternalStore } from 'react';
import * as Sets from '../lib/sets';
import { getBakeProgress, subscribeBakeProgress } from '../lib/topRecipe';
import { Button, Dialog, StatusSymbol } from '../ui';

/** What an export shows while it waits for colours still being computed: progress and a cancel. */
export function ExportWait({
  name,
  stage,
  onCancel,
}: {
  name: string;
  /** the full colour estimate, or the colours of the sloped faces */
  stage: 'estimate' | 'slopes';
  onCancel: () => void;
}) {
  const p = useSyncExternalStore(Sets.subscribeRebake, Sets.getRebake);
  const slopes = useSyncExternalStore(subscribeBakeProgress, getBakeProgress);
  const estimate = stage === 'estimate';
  const frac = estimate ? (p?.frac ?? 0) : slopes;
  const label = estimate
    ? 'Finishing the colour estimate'
    : 'Colouring the sloped faces';
  return (
    <Dialog
      title={label}
      head={<h2>Export {name}</h2>}
      className="xp xp-wait"
      closeOnScrim={false}
      onClose={onCancel}
      footer={<Button onClick={onCancel}>Cancel export</Button>}
    >
      <p className="xp-line" role="status">
        <StatusSymbol kind="working" size={20} />
        {estimate ? 'Finishing your colours' : label}: {Math.round(frac * 100)}%
      </p>
      <progress value={frac} max={1} aria-label={label} />
      <p className="xp-small">
        {estimate
          ? 'A few minutes for new filaments, once.'
          : 'About a minute for new filaments, once.'}
      </p>
    </Dialog>
  );
}
