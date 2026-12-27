// The angles from horizontal of the engine knots between a flat face (0) and a wall (90).
export const SLOPE_ANGLES = [30, 60] as const;
/**
 * A further knot of the preview between the flat face and 30 degrees: there the colour is far from linear in the
 * angle (p90 of the interpolation against a direct run 2.0 to 3.8 dE00 at 10 and 15 degrees).
 */
export const LOW_SLOPE_ANGLE = 15;
