import type { ReactNode } from 'react';
import type { SymbolKind, Tone } from '../lib/setupStatus';
import { Icon } from '../components/Icon';
import { StatusSymbol } from './StatusSymbol';

const LOOK: Record<MessageKind, [SymbolKind, Tone | 'bad']> = {
  done: ['done', 'ok'],
  warn: ['warn', 'warn'],
  error: ['stop', 'bad'],
  working: ['working', 'mute'],
};

export type MessageKind = 'done' | 'warn' | 'error' | 'working';

/** One message: a symbol, one line, its actions. All of them appear in the one place above the facts line. */
export function Message({
  kind,
  children,
  actions,
  detail,
  onClose,
  closeLabel = 'Dismiss',
  testId,
}: {
  kind: MessageKind;
  children: ReactNode;
  actions?: ReactNode;
  /** the longer text, folded away */
  detail?: string;
  onClose?: () => void;
  closeLabel?: string;
  testId?: string;
}) {
  const [symbol, tone] = LOOK[kind];
  return (
    <div
      className={`message ${kind}`}
      role={kind === 'error' ? 'alert' : 'status'}
      data-testid={testId}
    >
      <StatusSymbol kind={symbol} tone={tone} size={20} />
      <span className="mtext">{children}</span>
      {actions}
      {onClose && (
        <button
          type="button"
          className="ui-btn ui-ibtn ghost mclose"
          aria-label={closeLabel}
          onClick={onClose}
        >
          <Icon name="x" />
        </button>
      )}
      {detail && (
        <details>
          <summary>Details</summary>
          <p>{detail}</p>
        </details>
      )}
    </div>
  );
}
