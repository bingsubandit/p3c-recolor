// Published hex and TD of the filaments in the shipped CMYKW set. Dependency-free so the benchmark
// scripts (scripts/benchLib.ts, which cannot import filaments.ts) read the same values.
//
// Sources (research/precalibration-prior.md, scripts data.py CK_FIL and ck_app.ts; HueForge filament
// library, the same TDs as the OpenPrintTag database):
//   Black  Overture PLA Black           hex #0d110e, TD 0.7
//   White  Bambu PLA Basic Jade White   hex #ffffff, TD 5
// Cyan, Magenta, Yellow (Snapmaker) publish neither hex nor TD. Their hexes are the FOGRA39 (ISO 12647-2)
// process solid primaries below: printing-ink stand-ins from a published standard, not measured Snapmaker PLA;
// they get no TD. Source and disclosure: docs/generic-optics.md ("C, M, Y stand-ins"). Do not add a value here
// without a cited source.

/**
 * FOGRA39 process solid primaries as sRGB hexes (cyan, magenta, yellow): D50 Lab C 55/-37/-50, M 48/74/-3,
 * Y 89/-5/93, Bradford to D65, linear sRGB clamped to [0,1], sRGB encoded (the E2c arm of
 * project/test-prints/card-2026-12-13/predictions/predictions-clean.json, `fogra39ProcessSolids`).
 * The CMY preset in filaments.ts and the Bambu project template keep their own nominal hexes.
 */
export const FOGRA39_PROCESS_HEX = ['#0097DA', '#D80B7B', '#F7E000'] as const;

/**
 * The cyan, magenta and yellow hexes of the built-in set before the FOGRA39 stand-ins (typical nominal process colours,
 * no published source). Kept only to recognise what was stored under them: library entries keyed by hex
 * (LEGACY_BUILTIN) and calibration files whose identity names them (sets.ts calibrationCompatibility).
 */
export const NOMINAL_PROCESS_HEX = ['#0086D6', '#EC008C', '#F4EE2A'] as const;

export interface Published {
  hex?: string;
  td?: number;
}
/** By slot (0 = Cyan ... 4 = White); an absent field means no TD. */
export const BUILTIN_PUBLISHED: readonly Published[] = [
  { hex: FOGRA39_PROCESS_HEX[0] },
  { hex: FOGRA39_PROCESS_HEX[1] },
  { hex: FOGRA39_PROCESS_HEX[2] },
  { hex: '#0d110e', td: 0.7 },
  { hex: '#ffffff', td: 5 },
];

/** Hex and TD of the built-in filaments as shipped before the published values (old library keys). */
export const LEGACY_BUILTIN: readonly { hex?: string; td?: number }[] = [
  { hex: NOMINAL_PROCESS_HEX[0] },
  { hex: NOMINAL_PROCESS_HEX[1] },
  { hex: NOMINAL_PROCESS_HEX[2] },
  { hex: '#000000' },
  { hex: '#ffffff' },
];
