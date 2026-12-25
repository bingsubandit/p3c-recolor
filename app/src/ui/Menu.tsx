import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { Icon, type IconName } from '../components/Icon';
import { useExclusive } from '../hooks/useExclusive';
import { useFloating } from './useFloating';

export type MenuEntry =
  | {
      kind?: 'item';
      id: string;
      label: string;
      icon?: IconName;
      disabled?: boolean;
      /** removes or discards something */
      danger?: boolean;
      /** set for toggles; with `radio`, one choice among its neighbours */
      checked?: boolean;
      radio?: boolean;
      /** shortcut shown at the right of the item (display only; the app binds the keys) */
      shortcut?: string;
      /** one-line explanation shown as the tooltip */
      hint?: string;
      onSelect: () => void;
    }
  | { kind: 'sep'; id: string }
  | { kind: 'heading'; id: string; label: string };

export interface MenuDef {
  id: string;
  label: string;
  items: MenuEntry[];
}

type Item = Extract<MenuEntry, { onSelect: () => void }>;
const isItem = (e: MenuEntry): e is Item => 'onSelect' in e;

function useCloseOnOutside(
  open: boolean,
  root: RefObject<HTMLElement | null>,
  close: () => void,
) {
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open, root, close]);
}

/**
 * The items of an open menu. Down/Up move, Home/End jump; other keys go to `onKey`. `focus` is the item to
 * focus when it opens (-1 = last).
 */
function MenuList({
  label,
  items,
  focus,
  onChoose,
  onKey,
  align = 'start',
  onHidden,
}: {
  align?: 'start' | 'end';
  /** the button was scrolled out of sight */
  onHidden: () => void;
  label: string;
  items: MenuEntry[];
  focus: number | null;
  onChoose: (item: Item) => void;
  onKey: (e: KeyboardEvent) => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  // before the effect that focuses an item: a closed popover takes no focus
  const panel = useRef<HTMLDivElement>(null);
  useFloating(panel, true, align, onHidden);
  const entries = items.filter(isItem);
  const n = entries.length;
  const go = (i: number) => refs.current[(i + n) % n]?.focus();
  const first = useRef(focus);
  useEffect(() => {
    const at = first.current;
    if (at !== null)
      refs.current[at < 0 ? refs.current.length + at : at]?.focus();
  }, []);
  const itemKey = (e: KeyboardEvent, i: number) => {
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(n - 1);
    else {
      onKey(e);
      return;
    }
    e.preventDefault();
  };
  const marks = entries.some((x) => x.checked !== undefined);
  return (
    <div
      ref={panel}
      className="ui-dd"
      role="menu"
      aria-label={label}
    >
      {items.map((it) => {
        if (it.kind === 'sep') return <hr key={it.id} role="separator" />;
        if (it.kind === 'heading')
          return (
            <span key={it.id} className="ui-dd-head" role="presentation">
              {it.label}
            </span>
          );
        const i = entries.indexOf(it);
        return (
          <button
            type="button"
            key={it.id}
            role={
              it.checked === undefined
                ? 'menuitem'
                : it.radio
                  ? 'menuitemradio'
                  : 'menuitemcheckbox'
            }
            ref={(el) => {
              refs.current[i] = el;
            }}
            tabIndex={-1}
            title={it.hint}
            className={it.danger ? 'danger' : undefined}
            aria-checked={it.checked}
            aria-disabled={it.disabled || undefined}
            onKeyDown={(e) => itemKey(e, i)}
            onClick={() => onChoose(it)}
          >
            {it.icon ? (
              <Icon name={it.icon} />
            ) : (
              marks && (
                <span className="tick">
                  {it.checked && <Icon name="check" />}
                </span>
              )
            )}
            {it.label}
            {it.shortcut && <kbd className="kbd">{it.shortcut}</kbd>}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Menu button after the WAI-ARIA pattern: Down/Up between items, Home/End jump, Enter or Space activate, Escape
 * closes and returns focus, Tab closes.
 */
export function Menu({
  label,
  items,
  className = '',
  tip,
  align,
  children,
}: {
  /** which edge of the button the menu lines up with */
  align?: 'start' | 'end';
  /** accessible name of the button and of the menu */
  label: string;
  items: MenuEntry[];
  className?: string;
  tip?: string;
  /** content of the button */
  children: ReactNode;
}) {
  const [open, setOpen] = useState<{ focus: number | null } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [close] = useState(() => () => setOpen(null));
  useExclusive(open !== null, close);
  useCloseOnOutside(open !== null, root, close);
  const back = () => {
    close();
    button.current?.focus();
  };
  return (
    <div ref={root} className={`menu ${className}`.trim()}>
      <button
        ref={button}
        type="button"
        className="ui-btn ghost"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open !== null}
        data-tip={open ? undefined : tip}
        onClick={() => setOpen(open ? null : { focus: null })}
        onKeyDown={(e) => {
          if (['ArrowDown', 'Enter', ' '].includes(e.key))
            setOpen({ focus: 0 });
          else if (e.key === 'ArrowUp') setOpen({ focus: -1 });
          else if (e.key === 'Escape' && open) {
            e.stopPropagation();
            close();
          } else return;
          e.preventDefault();
        }}
      >
        {children}
      </button>
      {open && (
        <MenuList
          label={label}
          items={items}
          align={align}
          onHidden={close}
          focus={open.focus}
          onChoose={(it) => {
            if (it.disabled) return;
            back();
            it.onSelect();
          }}
          onKey={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              e.preventDefault();
              back();
            } else if (e.key === 'Tab') close();
          }}
        />
      )}
    </div>
  );
}

/**
 * Menu bar after the WAI-ARIA menubar pattern: Left/Right move between menus, Down/Up open one and move in it,
 * Enter or Space activate, Escape closes and returns focus, Tab closes. With a menu open, hovering or moving to a
 * neighbour opens that one.
 */
export function MenuBar({ menus }: { menus: MenuDef[] }) {
  const [open, setOpen] = useState<{
    id: string;
    focus: number | null;
  } | null>(null);
  const [current, setCurrent] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const tops = useRef<(HTMLButtonElement | null)[]>([]);
  /** the menu that opened under the pointer: the click that follows must not close it */
  const hovered = useRef<string | null>(null);
  const [close] = useState(() => () => setOpen(null));
  useExclusive(open !== null, close);
  useCloseOnOutside(open !== null, root, close);
  const move = (from: number, dir: 1 | -1) => {
    const i = (from + dir + menus.length) % menus.length;
    setCurrent(i);
    tops.current[i]?.focus();
    if (open) setOpen({ id: menus[i].id, focus: 0 });
  };
  const back = (i: number) => {
    close();
    tops.current[i]?.focus();
  };
  return (
    <div ref={root} className="menubar" role="menubar" aria-label="Menu">
      {menus.map((m, i) => (
        <div className="menu" key={m.id} role="none">
          <button
            type="button"
            role="menuitem"
            className="ui-btn ghost"
            ref={(el) => {
              tops.current[i] = el;
            }}
            tabIndex={i === current ? 0 : -1}
            aria-haspopup="menu"
            aria-expanded={open?.id === m.id}
            onFocus={() => setCurrent(i)}
            onClick={() => {
              const keep = hovered.current === m.id;
              hovered.current = null;
              setOpen(
                open?.id === m.id && !keep ? null : { id: m.id, focus: null },
              );
            }}
            onPointerEnter={() => {
              if (!open || open.id === m.id) return;
              hovered.current = m.id;
              setOpen({ id: m.id, focus: null });
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') move(i, 1);
              else if (e.key === 'ArrowLeft') move(i, -1);
              else if (['ArrowDown', 'Enter', ' '].includes(e.key))
                setOpen({ id: m.id, focus: 0 });
              else if (e.key === 'ArrowUp') setOpen({ id: m.id, focus: -1 });
              else if (e.key === 'Escape' && open) {
                e.stopPropagation();
                close();
              } else return;
              e.preventDefault();
            }}
          >
            {m.label}
          </button>
          {open?.id === m.id && (
            <MenuList
              key={`${m.id}-${open.focus}`}
              label={m.label}
              items={m.items}
              onHidden={close}
              focus={open.focus}
              onChoose={(it) => {
                if (it.disabled) return;
                back(i);
                it.onSelect();
              }}
              onKey={(e) => {
                if (e.key === 'ArrowRight') move(i, 1);
                else if (e.key === 'ArrowLeft') move(i, -1);
                else if (e.key === 'Escape') {
                  e.stopPropagation();
                  back(i);
                } else {
                  if (e.key === 'Tab') close();
                  return;
                }
                e.preventDefault();
              }}
            />
          )}
        </div>
      ))}
    </div>
  );
}
