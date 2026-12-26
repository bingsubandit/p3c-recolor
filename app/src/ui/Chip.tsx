import type { ReactNode } from 'react';
import { Icon } from '../components/Icon';

export type ChipTone = 'plain' | 'ok' | 'warn' | 'bad';

/** A short state in a pill. Status tones come with a symbol or a word, never colour alone. */
export function Chip({
  tone = 'plain',
  title,
  onClose,
  closeLabel,
  children,
}: {
  tone?: ChipTone;
  title?: string;
  /** an x that takes the chip away; give `closeLabel` */
  onClose?: () => void;
  closeLabel?: string;
  children: ReactNode;
}) {
  return (
    <span className={`ui-chip ${tone}`} title={title}>
      {children}
      {onClose && (
        <button
          type="button"
          className="ui-chip-x"
          aria-label={closeLabel}
          onClick={onClose}
        >
          <Icon name="x" size={14} />
        </button>
      )}
    </span>
  );
}
