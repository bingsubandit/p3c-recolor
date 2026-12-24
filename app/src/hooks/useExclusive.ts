import { createContext, useContext, useEffect, useRef } from 'react';

const openPanels = new Set<() => void>();

/** Set inside a panel: what opens in there lies within it, so it must not close it. */
export const Nested = createContext(false);

/** One floating panel at a time: opening this one closes the others, which it would cover. */
export function useExclusive(open: boolean, close: () => void) {
  const nested = useContext(Nested);
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (!open || nested) return;
    for (const other of openPanels) other();
    const mine = () => latest.current();
    openPanels.add(mine);
    return () => {
      openPanels.delete(mine);
    };
  }, [open, nested]);
}
