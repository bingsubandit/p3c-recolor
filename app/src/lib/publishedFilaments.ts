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

// ---- provenance (stage 2 S0, lead addition) --------------------------------------------------------------------
// Where each input value of the built-in set really comes from, recorded in the prediction-config manifest. Traced
// from git history and docs on Dec 16 2026; the maker pages were read the same day. Nothing here changes an input:
// replacing one with a maker value is a separate factual-correction decision of the lead, never picked by a score.

export type InputSource =
  | 'fogra39-process-solid'
  | 'hueforge-library-per-code-header'
  | 'none-published-in-use';

export interface FieldProvenance {
  /** the origin of the value in use (not a guess: see `evidence`) */
  source: InputSource;
  /** what the origin is, in words */
  what: string;
  /** repository paths and commits that show it */
  evidence: string[];
  /** what a cross-check on Dec 16 found */
  checked: string;
}
export interface MakerPublished {
  /** where the maker publishes it */
  page: string;
  /** what the maker's table lists; not an input of the model */
  hex?: string;
  td?: number;
  note: string;
}
export interface FilamentProvenance {
  slot: number;
  name: string;
  hex: FieldProvenance;
  td: FieldProvenance;
  /** maker values that differ from (or exist beside) the input in use; reported, never applied here */
  makerPublished?: MakerPublished;
}

const SNAPMAKER_TABLE =
  'https://s3.us-west-2.amazonaws.com/snapmaker.com/download/manual/SnapSpeed+PLA+CMYK+Lithophane+Filament+Bundle+Hex+Code+Table.pdf';
const CMY_HEX_EVIDENCE = [
  'docs/generic-optics.md ("C, M, Y stand-ins (FOGRA39)")',
  'app/src/lib/publishedFilaments.ts (FOGRA39_PROCESS_HEX)',
  'project/test-prints/card-2026-12-13/predictions/predictions-clean.json (fogra39ProcessSolids)',
  'git e01b2c4 (Dec 15, built-in set switched to the process solids; before it: NOMINAL_PROCESS_HEX, no cited source)',
];
const CMY_TD: FieldProvenance = {
  source: 'none-published-in-use',
  what: 'no TD is in use for C, M, Y: the model uses DEFAULT_TD',
  evidence: [
    'docs/generic-optics.md ("Snapmaker publishes no hex or TD")',
    'project/research/precalibration-prior.md (CMY "with no TD")',
  ],
  checked:
    'the only maker table found (see makerPublished) is for the Lithophane bundle, which the owner confirmed (Dec 16 2026) is not her product; no table for her Snapmaker CMYK PLA bundle was found, so the claim that none is published stands',
};

export const BUILTIN_PROVENANCE: readonly FilamentProvenance[] = [
  {
    slot: 1,
    name: 'Snapmaker Cyan',
    hex: {
      source: 'fogra39-process-solid',
      what: 'ISO 12647-2 (FOGRA39) process solid, D50 Lab to sRGB; a printing-ink stand-in, not a Snapmaker value',
      evidence: CMY_HEX_EVIDENCE,
      checked:
        'confirmed: the in-use hex is the FOGRA39 solid. The maker value differs.',
    },
    td: CMY_TD,
    makerPublished: {
      page: SNAPMAKER_TABLE,
      hex: '#0086D6',
      td: 1.6,
      note: 'SnapSpeed PLA CMYK Lithophane Filament Bundle (4kg, RFID), "Hex Code & TD Value Table" (linked from shop.snapmaker.com/products/snapspeed-pla-cmyk-lithophane-filament-bundle-4kg). The owner confirmed on Dec 16 2026 that her spools are the Snapmaker CMYK PLA bundle, NOT this one: this is a different product and not a source for her filaments. No published hex/TD table for the regular CMYK PLA bundle was found (shop.snapmaker.com products.json and search list only this lithophane bundle). The hex equals NOMINAL_PROCESS_HEX (the pre-Dec 15 value, which docs had called unsourced).',
    },
  },
  {
    slot: 2,
    name: 'Snapmaker Magenta',
    hex: {
      source: 'fogra39-process-solid',
      what: 'ISO 12647-2 (FOGRA39) process solid; a printing-ink stand-in, not a Snapmaker value',
      evidence: CMY_HEX_EVIDENCE,
      checked:
        'confirmed: the in-use hex is the FOGRA39 solid. The maker value differs.',
    },
    td: CMY_TD,
    makerPublished: {
      page: SNAPMAKER_TABLE,
      hex: '#EC008C',
      td: 2.4,
      note: 'Same table ("Vivid Magenta"). The hex equals NOMINAL_PROCESS_HEX.',
    },
  },
  {
    slot: 3,
    name: 'Snapmaker Yellow',
    hex: {
      source: 'fogra39-process-solid',
      what: 'ISO 12647-2 (FOGRA39) process solid; a printing-ink stand-in, not a Snapmaker value',
      evidence: CMY_HEX_EVIDENCE,
      checked:
        'confirmed: the in-use hex is the FOGRA39 solid. The maker value differs, and also differs from NOMINAL_PROCESS_HEX.',
    },
    td: CMY_TD,
    makerPublished: {
      page: SNAPMAKER_TABLE,
      hex: '#FCE300',
      td: 4.9,
      note: 'Same table ("Lemon Yellow").',
    },
  },
  {
    slot: 4,
    name: 'Overture PLA Black',
    hex: {
      source: 'hueforge-library-per-code-header',
      what: 'the hex written in the code header of publishedFilaments.ts, attributed there to the HueForge filament library; the library itself was not reachable on Dec 16, so the attribution is unverified',
      evidence: [
        'app/src/lib/publishedFilaments.ts (header, "Sources")',
        'project/research/precalibration-prior.md:23',
        'project/research/precalibration-prior-scripts/data.py (CK_FIL)',
        'git c8b1f0d (Dec 3, first appearance in app/src)',
      ],
      checked:
        'not reproduced: the bundled OpenPrintTag snapshot (commit 040fd69b) lists Overture PLA Black with another hex, and the maker page lists black with that other hex too',
    },
    td: {
      source: 'hueforge-library-per-code-header',
      what: 'TD from the HueForge filament library per the code header (unverified here)',
      evidence: [
        'app/src/lib/publishedFilaments.ts (header)',
        'git c8b1f0d',
        'docs/openprinttag.md ("Known gaps": the Overture and Bambu TDs are not in the OpenPrintTag data)',
      ],
      checked:
        'the header says "the same TDs as the OpenPrintTag database", which holds for the Prusament rows only; docs/openprinttag.md says the Overture TD is not in that data. Overture publishes no TD.',
    },
    makerPublished: {
      page: 'https://overture3d.com/products/overture-pla-filament-1-75mm',
      hex: '#000000',
      note: 'The maker page lists "Black (HEX Code ...)" for the PLA line; no TD. Which Overture line the owner uses (slot 4 is "Overture opaque black") is not recorded.',
    },
  },
  {
    slot: 5,
    name: 'Bambu PLA Basic Jade White',
    hex: {
      source: 'hueforge-library-per-code-header',
      what: 'the hex written in the code header, attributed to the HueForge library (unverified)',
      evidence: [
        'app/src/lib/publishedFilaments.ts (header)',
        'git c8b1f0d',
        'app/src/assets/openprinttag.json (BambuLab PLA Basic Jade White)',
      ],
      checked:
        'agrees with the bundled OpenPrintTag snapshot entry for BambuLab PLA Basic Jade White (same hex, no TD there). The Bambu store page links a "Hex Code" page that was not read.',
    },
    td: {
      source: 'hueforge-library-per-code-header',
      what: 'TD from the HueForge filament library per the code header (unverified here)',
      evidence: [
        'app/src/lib/publishedFilaments.ts (header)',
        'git c8b1f0d',
        'docs/openprinttag.md ("Known gaps")',
      ],
      checked:
        'not in the OpenPrintTag data (docs/openprinttag.md); Bambu publishes no TD that was found',
    },
  },
];
