import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useExclusive } from '../hooks/useExclusive';
import { Icon, type IconName } from '../components/Icon';
import { useFloating } from './useFloating';

/**
 * Icon button that opens a small panel under it. Escape closes and returns the focus to the button, a press
 * outside closes. The panel is only mounted while open. `children` may be a function that gets `close`.
 */
export function Popover({
  icon,
  label,
  tip,
  badge,
  pressed = false,
  align = 'end',
  className = '',
  face,
  children,
}: {
  /** the icon of the button; unused with a `face` */
  icon?: IconName;
  /** accessible name of the button (and of the panel) */
  label: string;
  /** tooltip text; defaults to the label */
  tip?: string;
  /** small marker on the button (a count or a dot) */
  badge?: string | boolean;
  /** the button shows a setting that is in use */
  pressed?: boolean;
  align?: 'start' | 'end';
  className?: string;
  /** what the button shows in place of the icon: the button is then a pill with words */
  face?: ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const [hide] = useState(() => () => setOpen(false));
  useFloating(panel, open, align, hide);
  useExclusive(open, () => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const close = () => {
    setOpen(false);
    btn.current?.focus();
  };
  return (
    <span
      ref={root}
      className={`popwrap ${className}`.trim()}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          close();
        }
      }}
    >
      <button
        ref={btn}
        type="button"
        className={
          face
            ? 'ui-btn pill popface'
            : `iconbtn ${pressed || open ? 'on' : ''}`
        }
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        data-tip={open ? undefined : (tip ?? label)}
        onClick={() => setOpen(!open)}
      >
        {face ?? (icon && <Icon name={icon} />)}
        {badge && (
          <span className="popbadge" aria-hidden="true">
            {badge === true ? '' : badge}
          </span>
        )}
      </button>
      {open && (
        <div
          ref={panel}
          id={id}
          className={`popmenu ${align}`}
          role="dialog"
          aria-label={label}
        >
          {typeof children === 'function' ? children(close) : children}
        </div>
      )}
    </span>
  );
}
