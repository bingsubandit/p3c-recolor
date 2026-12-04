// Shared wording of the calibration photo protocol (docs/standing-rules.md, "Calibration photo protocol")
// and the black-slot reminder, used by the dialog and by the legend files so they cannot drift apart.
import { hexToLab } from '../color';
import { DARK_L_MAX, filamentRoles, type FilamentSet } from '../filaments';

/** Photo protocol: what every calibration or swatch photo must follow. */
export const PHOTO_PROTOCOL =
  'Photo protocol: turn Live Photo and every phone filter or beauty / HDR mode off; use even light and avoid direct sun glare on the nubs, and keep the light above the camera. A sheet of white paper must be in the frame (it anchors the white level), also in the overhead photo. RAW (ProRAW or DNG) is preferred when your phone offers it: RAW support in the app is coming, so for now use the unprocessed JPEG; phone processing crushes shadows and makes dark nubs read too light.';

export interface BlackSlotReminder {
  /** 1-based slot of the black / darkest filament; absent for a set without a dark filament */
  slot?: number;
  /** the darkest filament is translucent (a SUNLU Mist Black type): an opaque black must replace it */
  translucent: boolean;
  /** empty when the set has no black */
  text: string;
}

/**
 * Which slot must hold an OPAQUE black for a calibration or swatch print, written from the filament set:
 * the darkest filament's slot, with the user's own slot numbering. When that filament is translucent
 * (no dark role) the reminder says to swap an opaque black in.
 */
export function blackSlotReminder(set: FilamentSet): BlackSlotReminder {
  const fs = set.filaments;
  if (fs.length < 2) return { translucent: false, text: '' };
  const roles = filamentRoles(fs);
  let di = 0;
  fs.forEach((f, i) => {
    if (hexToLab(f.hex)[0] < hexToLab(fs[di].hex)[0]) di = i;
  });
  const d = fs[di];
  if (hexToLab(d.hex)[0] >= DARK_L_MAX && !roles[di].dark)
    return { translucent: false, text: '' };
  const slots = fs.map((f) => `${f.slot} ${f.name}`).join(', ');
  const text = roles[di].dark
    ? `Your slots: ${slots}. Put an opaque black in slot ${d.slot} (${d.name}) for this print: the black references and bands read it.`
    : `Your slots: ${slots}. Slot ${d.slot} holds ${d.name}, which is translucent. Put an opaque black in slot ${d.slot} for this print: a translucent black in the references and bands reads as the wrong color.`;
  return { slot: d.slot, translucent: !roles[di].dark, text };
}
