// Published hex and TD of the filaments in the shipped CMYKW set. Dependency-free so the benchmark
// scripts (scripts/benchLib.ts, which cannot import filaments.ts) read the same values.
//
// Sources (research/precalibration-prior.md, scripts data.py CK_FIL and ck_app.ts; HueForge filament
// library, the same TDs as the OpenPrintTag database):
//   Black  Overture PLA Black           hex #0d110e, TD 0.7
//   White  Bambu PLA Basic Jade White   hex #ffffff, TD 5
// Cyan, Magenta, Yellow (Snapmaker) keep their nominal process-colour hexes from the baked table and have
// no published TD, so they get none. Do not add a value here without a cited source.

export interface Published {
  hex?: string;
  td?: number;
}
/** By slot (0 = Cyan ... 4 = White); an absent field keeps the baked-table hex / no TD. */
export const BUILTIN_PUBLISHED: readonly Published[] = [
  {},
  {},
  {},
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
