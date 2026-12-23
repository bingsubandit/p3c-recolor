import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Icon, type IconName } from './Icon';

export type MenuEntry =
  | {
      kind?: 'item';
      id: string;
      label: string;
      icon?: IconName;
      disabled?: boolean;
      /** shortcut shown at the right of the item (display only; the app binds the keys) */
      shortcut?: string;
      /** one-line explanation shown as the tooltip */
      hint?: string;
      onSelect: () => void;
    }
  | { kind: 'sep'; id: string };

/**
 * Menu button after the WAI-ARIA pattern: Down/Up between items, Home/End jump, Enter or Space activate, Escape
 * closes and returns focus, Tab closes.
 */
export function Menu({
  label,
  items,
  className = '',
  tip,
  children,
}: {
  /** accessible name of the button and of the menu */
  label: string;
  items: MenuEntry[];
  className?: string;
  tip?: string;
  /** content of the button */
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  /** item index to focus once the menu has rendered (-1 = last) */
  const pending = useRef<number | null>(null);
  const entries = items.filter((i) => i.kind !== 'sep');

  useEffect(() => {
    if (!open || pending.current === null) return;
    const i = pending.current < 0 ? entries.length - 1 : pending.current;
    pending.current = null;
    refs.current[i]?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  const show = (focus: number) => {
    pending.current = focus;
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const buttonKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') show(0);
    else if (e.key === 'ArrowUp') show(-1);
    else if (e.key === 'Escape' && open) {
      e.stopPropagation();
      setOpen(false);
    } else return;
    e.preventDefault();
  };
  const itemKey = (e: KeyboardEvent, i: number) => {
    const n = entries.length;
    const focus = (k: number) => refs.current[(k + n) % n]?.focus();
    if (e.key === 'ArrowDown') focus(i + 1);
    else if (e.key === 'ArrowUp') focus(i - 1);
    else if (e.key === 'Home') focus(0);
    else if (e.key === 'End') focus(n - 1);
    else if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    } else {
      if (e.key === 'Tab') setOpen(false);
      return;
    }
    e.preventDefault();
  };

  return (
    <div ref={root} className={`menu ${className}`.trim()}>
      <button
        ref={button}
        type="button"
        className="ui-btn ghost"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        data-tip={open ? undefined : tip}
        onClick={() => setOpen(!open)}
        onKeyDown={buttonKey}
      >
        {children}
      </button>
      {open && (
        <div className="ui-dd" role="menu" aria-label={label}>
          {items.map((it) => {
            if (it.kind === 'sep')
              return <hr key={it.id} role="separator" />;
            const i = entries.findIndex((x) => x.id === it.id);
            return (
              <button
                type="button"
                key={it.id}
                role="menuitem"
                ref={(el) => {
                  refs.current[i] = el;
                }}
                tabIndex={-1}
                title={it.hint}
                aria-disabled={it.disabled || undefined}
                onKeyDown={(e) => itemKey(e, i)}
                onClick={() => {
                  if (it.disabled) return;
                  close();
                  it.onSelect();
                }}
              >
                {it.icon && <Icon name={it.icon} />}
                {it.label}
                {it.shortcut && <kbd className="kbd">{it.shortcut}</kbd>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
