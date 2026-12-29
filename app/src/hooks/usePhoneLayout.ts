import { useMediaQuery } from './useMediaQuery';

/** A phone held sideways: a short touch screen. */
const SIDE =
  '(pointer: coarse) and (max-height: 500px) and (orientation: landscape)';

/** The phone layouts: the panel as a bottom sheet, or as a side column; null is the desktop's. */
export function usePhoneLayout(): 'sheet' | 'side' | null {
  const side = useMediaQuery(SIDE);
  const narrow = useMediaQuery('(max-width: 719px)');
  return side ? 'side' : narrow ? 'sheet' : null;
}
