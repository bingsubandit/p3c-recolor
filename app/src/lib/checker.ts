// The checker a see-through print colour is drawn on. Its light squares are the print over white, its dark squares the
// print over the dark tone of the checker floor of the 3D view: both predicted, not a darkened copy.
import { hexToLin } from './color';
import { displayWhiteLevel } from './whiteLevel';

/** The dark tone of the 3D view's checker floor (components/Viewer.tsx). */
export const CHECKER_DARK = '#8f8d84';
const [r, g, b] = hexToLin(CHECKER_DARK);
/**
 * Reflectance of the dark backing on the predictions' scale: the tone's luminance. One number, as the kernel's
 * backings have; the tone is close to neutral.
 */
export const CHECKER_DARK_R =
  (0.2126 * r + 0.7152 * g + 0.0722 * b) * displayWhiteLevel();
