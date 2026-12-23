// Printers and filament sets are shared by every open tab; which of them is active is each tab's own. A change is
// therefore applied item by item (by id) to the newest lists instead of writing one tab's whole copy over them.
import { DEFAULT_SET_ID } from './filaments';
import { legacyHeadsProfile, P3C_ID, type PrinterProfile } from './printers';
import type { SetupState } from './sets';

/**
 * The change from `from` to `to`, applied to `base`. Items are immutable, so an item that is another object has
 * changed. An item that `base` no longer holds is brought back only with `revive`. Returns `base` when nothing differs.
 */
function applyList<T extends { id: string }>(
  from: readonly T[],
  to: readonly T[],
  base: T[],
  revive: boolean,
): T[] {
  const old = new Map(from.map((x) => [x.id, x]));
  const kept = new Set(to.map((x) => x.id));
  let out = base.filter((x) => kept.has(x.id) || !old.has(x.id));
  if (out.length === base.length) out = base;
  to.forEach((x, i) => {
    const was = old.get(x.id);
    if (was === x) return;
    const at = out.findIndex((y) => y.id === x.id);
    if (at >= 0) {
      if (out[at] !== x) out = out.map((y, k) => (k === at ? x : y));
    } else if (!was || revive) {
      // behind the item it followed, so that bringing a deleted one back keeps the order
      const before = to.slice(0, i).map((y) => y.id);
      const prev = out.findLastIndex((y) => before.includes(y.id));
      const pos = i === 0 ? 0 : prev < 0 ? out.length : prev + 1;
      out = [...out.slice(0, pos), x, ...out.slice(pos)];
    }
  });
  return out;
}

/** The change from `from` to `to` (the items and the active choice it touched) applied to `base`. */
export function applySetup(
  from: SetupState,
  to: SetupState,
  base: SetupState,
  revive: boolean,
): SetupState {
  const printers: PrinterProfile[] = applyList(
    from.printers,
    to.printers,
    base.printers,
    revive,
  );
  const sets = applyList(from.sets, to.sets, base.sets, revive);
  let printerId =
    from.printerId === to.printerId ? base.printerId : to.printerId;
  let setId = from.setId === to.setId ? base.setId : to.setId;
  // the active item may have been deleted meanwhile
  if (
    printerId !== P3C_ID &&
    !printers.some((p) => p.id === printerId) &&
    !legacyHeadsProfile(printerId)
  )
    printerId = P3C_ID;
  if (setId !== DEFAULT_SET_ID && !sets.some((s) => s.id === setId))
    setId = DEFAULT_SET_ID;
  return printers === base.printers &&
    sets === base.sets &&
    printerId === base.printerId &&
    setId === base.setId
    ? base
    : { printers, sets, printerId, setId };
}
