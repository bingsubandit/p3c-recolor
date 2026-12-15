// Published hex and TD of the filaments in the shipped CMYKW set. Dependency-free so the benchmark
// scripts (scripts/benchLib.ts, which cannot import filaments.ts) read the same values.
//
// Sources (research/precalibration-prior.md, scripts data.py CK_FIL and ck_app.ts; HueForge filament
// library, the same TDs as the OpenPrintTag database):
//   Black  Overture PLA Black           hex #0d110e, TD 0.7
//   White  Bambu PLA Basic Jade White   hex #ffffff, TD 5
// Cyan, Magenta, Yellow (Snapmaker) publish neither hex nor TD. Their hexes are the app's typical
// process-colour hexes (NOMINAL_PROCESS_HEX below: the same values as the CMY preset in filaments.ts and the
// colours of the Bambu project template), not a measurement and not read from any fitted table; they get no TD.
// Product decision open: FOGRA39 process solids as stand-ins (project/test-prints/card-2026-12-13/predictions/README.md).
// Do not add a value here without a cited source.

/** Typical process-colour hexes of cyan, magenta and yellow (no published value exists for the Snapmaker filaments). */
export const NOMINAL_PROCESS_HEX = ['#0086D6', '#EC008C', '#F4EE2A'] as const;

export interface Published {
  hex?: string;
  td?: number;
}
/** By slot (0 = Cyan ... 4 = White); an absent field means no TD. */
export const BUILTIN_PUBLISHED: readonly Published[] = [
  { hex: NOMINAL_PROCESS_HEX[0] },
  { hex: NOMINAL_PROCESS_HEX[1] },
  { hex: NOMINAL_PROCESS_HEX[2] },
  { hex: '#0d110e', td: 0.7 },
  { hex: '#ffffff', td: 5 },
];

/** Hex and TD of the built-in filaments as shipped before the published values (old library keys). */
export const LEGACY_BUILTIN: readonly { hex?: string; td?: number }[] = [
  {},
  {},
  {},
  { hex: '#000000' },
  { hex: '#ffffff' },
];
