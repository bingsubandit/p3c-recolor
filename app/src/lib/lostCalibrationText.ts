import type { LostCalibration } from './sets';

/** What to tell after an edit dropped a calibration: how to get it back. */
export function lostCalibrationText({
  name,
  changed,
}: LostCalibration): string {
  const [one, more] = changed;
  const back =
    !one || more
      ? 'Undo the edit'
      : one.field === 'name'
        ? `Rename it back to ${one.was}`
        : one.was
          ? `Set the ${one.field} back to ${one.was}`
          : `Remove the ${one.field}`;
  return `${name} is not calibrated. ${back} to restore it.`;
}
