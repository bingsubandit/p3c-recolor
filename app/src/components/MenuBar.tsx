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
      /** set for toggles (menuitemcheckbox) and radio choices (menuitemradio, with `radio`) */
      checked?: boolean;
      radio?: boolean;
      /** shortcut shown at the right of the item (display only; the app binds the keys) */
      shortcut?: string;
      /** one-line explanation shown as the tooltip */
      hint?: string;
      onSelect: () => void;
    }
  | { kind: 'sep'; id: string };

export interface MenuDef {
  id: string;
  label: string;
  items: MenuEntry[];
}

/**
 * Menu bar after the WAI-ARIA menubar pattern: Left/Right move between menus, Down/Up between items,
 * Home/End jump, Enter or Space activate, Escape closes and returns focus, Tab closes.
 */
export function MenuBar({
  menus,
  trailing,
}: {
  menus: MenuDef[];
  /** right-hand content (file name and its actions) */
  trailing?: ReactNode;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [narrow, setNarrow] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const tops = useRef<Record<string, HTMLButtonElement | null>>({});
  const items = useRef<Record<string, HTMLButtonElement | null>>({});
  /** item index to focus once the menu that is opening has rendered (-1 = last) */
  const pending = useRef<number | null>(null);

  const entries = (m: MenuDef) => m.items.filter((i) => i.kind !== 'sep');

  useEffect(() => {
    if (open === null || pending.current === null) return;
    const m = menus.find((x) => x.id === open);
    if (!m) return;
    const list = entries(m);
    const i = pending.current < 0 ? list.length - 1 : pending.current;
    pending.current = null;
    items.current[`${open}/${list[i]?.id}`]?.focus();
  }, [open, menus]);

  useEffect(() => {
    if (open === null) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(null);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  const openMenu = (id: string, focusItem: number | null) => {
    if (open === id && focusItem !== null) {
      // already open: the effect below would not run again, so focus directly
      const list = entries(menus.find((x) => x.id === id)!);
      const i = focusItem < 0 ? list.length - 1 : focusItem;
      items.current[`${id}/${list[i]?.id}`]?.focus();
      return;
    }
    pending.current = focusItem;
    setOpen(id);
  };
  const move = (from: string, dir: 1 | -1, keepOpen: boolean) => {
    const i = menus.findIndex((m) => m.id === from);
    const next = menus[(i + dir + menus.length) % menus.length];
    if (keepOpen) openMenu(next.id, 0);
    else tops.current[next.id]?.focus();
  };

  const topKey = (e: KeyboardEvent, m: MenuDef) => {
    if (e.key === 'ArrowRight') move(m.id, 1, open !== null);
    else if (e.key === 'ArrowLeft') move(m.id, -1, open !== null);
    else if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')
      openMenu(m.id, 0);
    else if (e.key === 'ArrowUp') openMenu(m.id, -1);
    else if (e.key === 'Escape') setOpen(null);
    else {
      if (e.key === 'Tab') setOpen(null);
      return;
    }
    e.preventDefault();
  };
  const itemKey = (e: KeyboardEvent, m: MenuDef, idx: number) => {
    const n = entries(m).length;
    const focus = (i: number) =>
      items.current[`${m.id}/${entries(m)[(i + n) % n].id}`]?.focus();
    if (e.key === 'ArrowDown') focus(idx + 1);
    else if (e.key === 'ArrowUp') focus(idx - 1);
    else if (e.key === 'Home') focus(0);
    else if (e.key === 'End') focus(n - 1);
    else if (e.key === 'ArrowRight') move(m.id, 1, true);
    else if (e.key === 'ArrowLeft') move(m.id, -1, true);
    else if (e.key === 'Escape') {
      setOpen(null);
      tops.current[m.id]?.focus();
    } else if (e.key === 'Tab') {
      setOpen(null); // focus moves on as usual
      return;
    } else return;
    e.preventDefault();
  };

  return (
    <div
      ref={root}
      className={`ui-menubar${narrow ? ' open' : ''}`}
      role="menubar"
      aria-label="Menu"
    >
      <h1 className="ui-brand">
        <i aria-hidden="true" />
        P3C Recolor
      </h1>
      {menus.map((m, mi) => (
        <div className="ui-menu" key={m.id}>
          <button
            type="button"
            role="menuitem"
            className="top"
            ref={(el) => {
              tops.current[m.id] = el;
            }}
            tabIndex={mi === 0 ? 0 : -1}
            aria-haspopup="menu"
            aria-expanded={open === m.id}
            onClick={() =>
              open === m.id ? setOpen(null) : openMenu(m.id, null)
            }
            onPointerEnter={() =>
              open !== null && open !== m.id && setOpen(m.id)
            }
            onKeyDown={(e) => topKey(e, m)}
          >
            {m.label}
          </button>
          {open === m.id && (
            <div className="ui-dd" role="menu" aria-label={m.label}>
              {m.items.map((it) => {
                if (it.kind === 'sep')
                  return <hr key={it.id} role="separator" />;
                const idx = entries(m).findIndex((x) => x.id === it.id);
                const role =
                  it.checked === undefined
                    ? 'menuitem'
                    : it.radio
                      ? 'menuitemradio'
                      : 'menuitemcheckbox';
                return (
                  <button
                    type="button"
                    key={it.id}
                    role={role}
                    ref={(el) => {
                      items.current[`${m.id}/${it.id}`] = el;
                    }}
                    tabIndex={-1}
                    title={it.hint}
                    aria-checked={it.checked}
                    aria-disabled={it.disabled || undefined}
                    onKeyDown={(e) => itemKey(e, m, idx)}
                    onClick={() => {
                      if (it.disabled) return;
                      setOpen(null);
                      setNarrow(false);
                      it.onSelect();
                    }}
                  >
                    {it.checked !== undefined ? (
                      <span className="chk">
                        {it.checked && <Icon name="check" />}
                      </span>
                    ) : (
                      it.icon && <Icon name={it.icon} />
                    )}
                    {it.label}
                    {it.shortcut && <kbd className="kbd">{it.shortcut}</kbd>}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ))}
      {trailing}
      <button
        type="button"
        className="ui-btn ui-ibtn ghost ui-hamburger"
        aria-label="Menu"
        aria-expanded={narrow}
        onClick={() => setNarrow(!narrow)}
      >
        <Icon name="menu" size={20} />
      </button>
    </div>
  );
}
