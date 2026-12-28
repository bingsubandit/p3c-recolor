// The warnings of lib/warnings.ts as they are shown: the chip beside the setup chip, and the list (in the chip's
// panel and on the export page).
import { useMediaQuery } from '../hooks/useMediaQuery';
import type { AppWarning, WarningAction } from '../lib/warnings';
import { Button, Popover, StatusSymbol } from '../ui';

/** Each warning with its mark and the one thing that solves it. */
export function WarningList({
  warnings,
  onAction,
}: {
  warnings: readonly AppWarning[];
  onAction: (action: WarningAction) => void;
}) {
  if (!warnings.length) return null;
  return (
    <ul className="warnlist" aria-label="Warnings">
      {warnings.map((w) => (
        <li key={w.id} data-testid={`warning-${w.id}`}>
          <StatusSymbol kind="warn" tone={w.severity} />
          {/* a warning that is its own remedy is said once, on the button */}
          {w.text !== w.action?.label && <span>{w.text}</span>}
          {w.action && (
            <Button size="sm" onClick={() => onAction(w.action!)}>
              {w.action.label}
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * The warning chip: there only while there is a warning. One warning is said in the chip itself where there is room,
 * more are counted; it opens the list. Screen readers hear the warnings once, when they change.
 */
export function WarningChip({
  warnings,
  onAction,
}: {
  warnings: readonly AppWarning[];
  onAction: (action: WarningAction) => void;
}) {
  const narrow = useMediaQuery('(max-width: 1099px)');
  const n = warnings.length;
  const count = `${n} warning${n === 1 ? '' : 's'}`;
  const one = n === 1 ? warnings[0].text : null;
  return (
    <>
      {/* always there: a live region has to exist before its text changes */}
      <span className="vh" role="status" data-testid="warning-news">
        {warnings.map((w) => w.text).join(' ')}
      </span>
      {n > 0 && (
        <Popover
          className="warnchip"
          label={one ? `Warning: ${one}` : count}
          tip={one ?? count}
          face={
            <>
              <StatusSymbol kind="warn" tone="warn" />
              <span className="words">{narrow ? n : (one ?? count)}</span>
            </>
          }
        >
          {(close) => (
            <WarningList
              warnings={warnings}
              onAction={(a) => {
                close();
                onAction(a);
              }}
            />
          )}
        </Popover>
      )}
    </>
  );
}
