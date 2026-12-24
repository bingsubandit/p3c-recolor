import type { SetupStatus } from '../lib/setupStatus';
import { Icon } from './Icon';
import { Button } from '../ui/Button';
import { Spool } from '../ui/Spool';
import { StatusSymbol } from '../ui/StatusSymbol';

/** What is loaded: the filaments in order, the set's name and its state. It opens Setup. */
export function SetupChip({
  status,
  hexes,
  open,
  onToggle,
}: {
  status: SetupStatus;
  /** colour of each slot */
  hexes: ReadonlyMap<number, string>;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <Button
      variant="pill"
      className="setupchip"
      data-testid="setup-chip"
      data-state={status.kind}
      aria-label={`Setup: ${status.setName}, ${status.words}`}
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={onToggle}
    >
      <span className="spools">
        {status.spools.map((s) => (
          <Spool
            key={s.slot}
            hex={hexes.get(s.slot) ?? '#888888'}
            ring={s.ring}
          />
        ))}
      </span>
      <span className="who">
        <b>{status.setName}</b>
        <span className={`state ${status.tone}`} data-testid="setup-state">
          <StatusSymbol kind={status.symbol} size={14} />
          {status.words}
        </span>
      </span>
      <Icon name="chevron-down" className="flip" />
    </Button>
  );
}
