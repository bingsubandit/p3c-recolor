// The print settings the export writes on a see-through part.

/** Infill the export writes on a see-through part (per part in model_settings.config). */
export const SEE_THROUGH_INFILL_PCT = 100;
/** Infill pattern of the part: gyroid is invalid at 100% in Bambu Studio (docs/bambu-studio-notes.md). */
export const SEE_THROUGH_INFILL_PATTERN = 'zig-zag';
/**
 * Top and bottom shell layers written on the part: so many that the whole part is shell (solid) and keeps its own
 * filament. A part's sparse infill is merged with the infill of touching parts and printed with alternating
 * filaments even at 100% (docs/bambu-studio-notes.md), so 100% infill alone is not enough.
 */
export const SEE_THROUGH_SHELL_LAYERS = 999;
