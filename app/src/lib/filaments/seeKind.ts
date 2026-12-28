import { hexToLab } from '../color';

/**
 * Whether a see-through plastic of this colour is clear or tinted. Coloured: CIELAB chroma over 20 or lightness
 * under 80. In the OpenPrintTag database's transparent entries the colourless and "natural" ones have chroma up
 * to 14 and lightness from 87; the dyed ones chroma from 38, the grey and smoke ones lightness up to 67.
 */
export function seeThroughKind(hex: string): 'clear' | 'tinted' {
  const [l, a, b] = hexToLab(hex);
  return Math.hypot(a, b) > 20 || l < 80 ? 'tinted' : 'clear';
}
