import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './Icon';

/** The dialog shell: title at the left, cross at the right, the actions in the footer with the main one last. */
export function Dialog({
  title,
  onClose,
  children,
  footer,
  testId,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
  testId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => before?.focus();
  }, []);
  const trap = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      return onClose();
    }
    if (e.key !== 'Tab') return;
    const all = [
      ...ref.current!.querySelectorAll<HTMLElement>(
        'button:not(:disabled), [href], input, summary',
      ),
    ];
    const at = all.indexOf(document.activeElement as HTMLElement);
    const next = e.shiftKey ? at - 1 : at + 1;
    if (next < 0 || next >= all.length) {
      e.preventDefault();
      all.at(e.shiftKey ? -1 : 0)?.focus();
    }
  };
  return (
    <div className="overlay sheet">
      <div
        ref={ref}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
        tabIndex={-1}
        onKeyDown={trap}
      >
        <header>
          <h2>{title}</h2>
          <button
            type="button"
            className="ui-btn ui-ibtn ghost"
            aria-label="Close"
            onClick={onClose}
          >
            <Icon name="x" size={20} />
          </button>
        </header>
        <div className="mbody">{children}</div>
        <footer>{footer}</footer>
      </div>
    </div>
  );
}
