/**
 * Linear level of white on the scale the light model predicts on: hex colours are white-normalised to it
 * (docs/generic-optics.md). A convention, plausible and not measured. A leaf module so that optimizer.ts and
 * filaments.ts can both read it without importing each other.
 */
export const WHITE_LEVEL = 0.85;

/**
 * The white level matching and preview divide predictions by. The one place it is chosen, so that a level computed
 * by the light model can replace the convention here (project/tracker.md, Parked).
 */
export const displayWhiteLevel = (): number => WHITE_LEVEL;
