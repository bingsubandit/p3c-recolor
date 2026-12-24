// Physical geometry of the calibration card (mm). Own module with no imports, so the photo measurement
// (cardMeasure.ts) reaches it without pulling in the card builder, the optimizer or the light model.

export const CARD = {
  /** colour cell face, mm */
  cellW: 10,
  cellH: 10,
  /** depth of the wall behind the face (cells and strips), mm */
  depth: 6,
  /** reference strips (full height of the card) */
  kStripW: 3,
  wStripW: 6,
  /** most colour cells: 2 rows of 8 */
  maxCells: 16,
  rows: 2,
  /** fewest columns planned: a one-column card cannot be told from its turned copy by the detector */
  minCols: 2,
  /** black foot: thickness, how far it sticks out in front of the face and behind the wall, extra width per side */
  footThickness: 1.5,
  footFront: 4,
  footBack: 4,
  footSide: 2,
  /** the front tab (cardFrontMark.ts) in the middle of the foot's front edge: width, how far out, corner radius */
  tabWide: 8,
  tabDeep: 4,
  tabRadius: 1.5,
  /** measured patch (square, centred in the cell), mm: 3.5 mm from the cell edge and so from any other colour */
  patch: 3,
  /** width of the sample window in a strip: the black one stays 0.9 mm off its edges, the white one 2 mm */
  kWindowW: 1.2,
  wWindowW: 2,
} as const;
