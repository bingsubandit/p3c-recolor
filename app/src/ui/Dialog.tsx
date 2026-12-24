import { useEffect, useRef, type ReactNode } from 'react';
import { IconButton } from './Button';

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
  className?: string;
  testId?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => before?.focus();
  }, []);
  return (
    <div className="overlay" onClick={closeOnScrim ? onClose : undefined}>
      <div
        ref={ref}
        className={`ui-dialog ${className}`.trim()}
        role={alert ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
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
    </div>
  );
}
