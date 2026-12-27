// What the spool menus of the active set can do, for all its filaments at once.
import { calibrations } from '../../src/lib/calibration/recordStore';
import * as Sets from '../../src/lib/sets';

/** "Forget calibration" on every filament; returns the other sets that had one of those calibrations. */
export async function forgetSet(): Promise<string[]> {
  const set = Sets.activeSet();
  const keys = new Set(Sets.calibratedKeys(set));
  const others = Sets.allSets()
    .filter(
      (s) => s.id !== set.id && Sets.calibratedKeys(s).some((k) => keys.has(k)),
    )
    .map((s) => s.name);
  await Sets.forgetCalibration(...set.filaments);
  return others;
}

/** Calibrations that are set aside until the user takes them into use. */
export const heldCount = (): number =>
  calibrations().retired.filter((r) => r.held).length;

/** "Use" on every set-aside calibration of the active set's filaments. */
export async function useHeld(): Promise<void> {
  for (const f of Sets.activeSet().filaments) {
    const key = Sets.filamentKeyOf(f);
    for (const r of calibrations().retired)
      if (r.held && r.key === key) await Sets.useCalibration(f, r.record);
  }
}
