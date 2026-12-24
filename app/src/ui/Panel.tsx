import type { HTMLAttributes, ReactNode, Ref } from 'react';
import { IconButton } from './Button';

/**
 * A surface with an optional head. With `floating` it lies over the page and is a non-modal dialog named by
 * `title`; give `onClose` for its cross.
 */
export function Panel({
  title,
  aside,
  floating,
  card,
  onClose,
  closeLabel = 'Close',
  footer,
  className = '',
  children,
  ...rest
}: Omit<HTMLAttributes<HTMLElement>, 'title'> & {
  ref?: Ref<HTMLElement>;
  title?: string;
  aside?: ReactNode;
  floating?: boolean;
  /** a bordered surface that stands by itself in a page */
  card?: boolean;
  onClose?: () => void;
  closeLabel?: string;
  footer?: ReactNode;
}) {
  return (
    <section
      className={`ui-panel${floating ? ' floating' : ''}${card ? ' card' : ''} ${className}`.trim()}
      role={floating ? 'dialog' : undefined}
      aria-label={title}
      {...rest}
    >
      {(title || aside || onClose) && (
        <header className="ui-panel-head">
          {title && <h2>{title}</h2>}
          {aside && <span className="ui-panel-aside">{aside}</span>}
          {onClose && (
            <IconButton icon="x" label={closeLabel} onClick={onClose} />
          )}
        </header>
      )}
      {children}
      {footer && <footer className="ui-panel-foot">{footer}</footer>}
    </section>
  );
}
