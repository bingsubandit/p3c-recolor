import { useEffect, useRef, type ReactNode } from 'react';
import type { PrintEstimate } from '../lib/printEstimate';
import { totalGramsText, timeText } from '../lib/printSummary';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Panel';
import { Icon } from './Icon';

/** Time, weight and filament changes of the print; it opens the print summary. */
export function FactsLine({
  estimate,
  open,
  onToggle,
  children,
}: {
  estimate: PrintEstimate | null;
  open: boolean;
  onToggle: () => void;
  /** the print summary */
  children: ReactNode;
}) {
  const time = estimate ? timeText(estimate.seconds) : '–';
  const grams = estimate ? totalGramsText(estimate.grams) : '–';
  const changes = estimate?.switches?.total.toLocaleString('en') ?? '–';
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      // Escape inside a modal dialog belongs to that dialog
      const at = e.target instanceof Element ? e.target : null;
      if (e.key !== 'Escape' || at?.closest('.overlay, [aria-modal="true"]'))
        return;
      e.preventDefault();
      onToggle();
      button.current?.focus();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [open, onToggle]);
  return (
    <>
      <Button
        ref={button}
        variant="float"
        className="factsline"
        aria-label={`Print summary: ${time}, ${grams}, ${changes} filament changes`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={onToggle}
      >
        {/* a symbol and its value stay on one line when the pill wraps */}
        <span className="fact">
          <Icon name="clock" />
          <b>{time}</b>
        </span>
        <span className="fact">
          <Icon name="weight" />
          <b>{grams}</b>
        </span>
        <span className="fact">
          <Icon name="repeat-2" />
          <b>{changes}</b>
        </span>
        <Icon name="chevron-down" className="flip up" />
      </Button>
      {open && (
        <Panel floating aria-label="Print summary" className="factspanel">
          {children}
        </Panel>
      )}
    </>
  );
}
