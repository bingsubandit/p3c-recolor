import { useRef } from 'react';

/** The same array for as long as its items are the same: a dependency for what follows the items, not the list. */
export function useShallow<T>(items: readonly T[]): readonly T[] {
  const last = useRef(items);
  const same =
    last.current.length === items.length &&
    items.every((x, i) => Object.is(x, last.current[i]));
  if (!same) last.current = items;
  return last.current;
}
