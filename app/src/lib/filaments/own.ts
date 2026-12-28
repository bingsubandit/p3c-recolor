import { isUntouchedDefault } from '../defaultSets';
import type { SetFilament } from '../filaments';
import * as Sets from '../sets';
import { filamentKey, identityOfLegacy } from '../userState/identity';

export interface OwnFilament {
  filament: SetFilament;
  calibrated: boolean;
  /** calibrated only as the reference of other filaments' calibrations */
  reference?: true;
}

/**
 * The filaments that are the user's: those of their own sets, and any that is calibrated. One entry per filament,
 * calibrated ones first.
 */
export function ownFilaments(): OwnFilament[] {
  const found = new Map<string, OwnFilament>();
  for (const set of Sets.allSets()) {
    const status = Sets.calibrationStatus(set);
    set.filaments.forEach((filament, i) => {
      const key = filamentKey(identityOfLegacy(filament));
      const calibrated = status[i]?.calibrated === true;
      const reference = status[i]?.reference;
      const had = found.get(key);
      if (
        (isUntouchedDefault(set) && !calibrated) ||
        (had?.calibrated && (!had.reference || reference || !calibrated))
      )
        return;
      found.set(key, {
        filament,
        calibrated,
        ...(reference ? { reference } : {}),
      });
    });
  }
  return [...found.values()].sort(
    (a, b) => Number(b.calibrated) - Number(a.calibrated),
  );
}
