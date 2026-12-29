import {
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './Button';

const FOCUSABLE =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

/** Tab from the last control goes to the first and back: the page behind a modal is out of reach. */
function keepFocusIn(e: KeyboardEvent, box: HTMLElement) {
  const all = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const first = all[0];
  const last = all.at(-1);
  if (!first || !last) return;
  const at = document.activeElement;
  if (e.shiftKey && (at === first || at === box)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && at === last) {
    e.preventDefault();
    first.focus();
  }
}

/**
 * The one modal shell: title (or steps) at the left, cross at the right, footer with the main button at the
 * right. Focus moves in on opening and back on closing; Escape and the cross close it.
 */
export function Dialog({
  title,
  head,
  footer,
  onClose,
  closeOnScrim = true,
  alert,
  question,
  className = '',
  testId,
  children,
}: {
  title: string;
  /** shown instead of the title (the title stays the dialog's name) */
  head?: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  closeOnScrim?: boolean;
  /** a question that interrupts (`alertdialog`) */
  alert?: boolean;
  /** a short question: stays a compact dialog on a phone, where the others are full pages */
  question?: boolean;
  className?: string;
  testId?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // with the dialog's appearance, not after it: a key pressed on the visible dialog must reach it
  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => before?.focus();
  }, []);
  // Outside the caller's place in the page: a positioned ancestor (the setup panel) would otherwise keep the
  // overlay in its own stacking context, under the messages. Inside #root, whose styles the dialog shares.
  return createPortal(
    <div className="overlay" onClick={closeOnScrim ? onClose : undefined}>
      <div
        ref={ref}
        className={`ui-dialog${question ? ' question' : ''} ${className}`.trim()}
        role={alert ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Tab') keepFocusIn(e, e.currentTarget);
          if (e.key !== 'Escape') return;
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }}
      >
        <header className="ui-dialog-head">
          {head ?? <h2>{title}</h2>}
          <IconButton icon="x" label="Close" onClick={onClose} />
        </header>
        <div className="ui-dialog-body">{children}</div>
        {footer && <footer className="ui-dialog-foot">{footer}</footer>}
      </div>
    </div>,
    document.getElementById('root') ?? document.body,
  );
}
