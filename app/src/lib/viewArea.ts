/** How much of a view's right and bottom edge lies under the things over it, px. */
export interface Covered {
  right: number;
  bottom: number;
  /** absent = nothing over the top */
  top?: number;
}

type Box = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom' | 'width'>;

/** `rail` covers the right edge, `bar` the bottom one and `head` the top; an absent or hidden one covers nothing. */
export function coveredArea(
  view: Box,
  rail?: Box,
  bar?: Box,
  head?: Box,
): Covered {
  return {
    right: rail?.width ? Math.max(0, view.right - rail.left) : 0,
    bottom: bar?.width ? Math.max(0, view.bottom - bar.top) : 0,
    ...(head?.width ? { top: Math.max(0, head.bottom - view.top) } : {}),
  };
}
