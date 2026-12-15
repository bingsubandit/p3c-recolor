// Physical geometry of the calibration strip and plate (mm). Own module with no imports, so the photo
// measurement (calibration/measure.ts) reaches it without pulling in the strip builder or the exporter.

export const STRIP = {
  /** Round nubs: vertical cylinder wall topped with a 45 degree cone. */
  nubDiameter: 12,
  wallHeight: 10,
  coneHeight: 6,
  segments: 64,
  pitch: 14,
  /** y distance between rows (stadium seating: each row further back stands on a taller plinth). */
  rowPitch: 14.5,
  perRow: 13,
  baseThickness: 1.5,
  /** Wall bottom of a row sits this much above the tip of the cone of the row in front (at 0 deg view). */
  tierClearance: 1,
  /** plinth top in front of / behind the nubs of its row */
  ledge: 1.5,
  plinthGap: 1,
  cornerRadius: 3,
  margin: 4,
  /** left-end marker post (black), distinguishes the first nub of every row */
  postWidth: 3,
  postGap: 2,
  /** black backdrop behind the back row so every row has the same dark surroundings */
  backdropThickness: 2,
  backdropGap: 1,
  /**
   * Banded nubs (calibration plate): a black band at the bottom (K), a white band above it (W), then the
   * colour wall and the cone. The wall is bandedWallHeight tall in total, bands included.
   */
  refBandK: 3,
  refBandW: 7,
  bandedWallHeight: 18,
  /** Light trap of a K reference nub (diameter of the openings, mm). */
  trapDiameter: 2.5,
} as const;
