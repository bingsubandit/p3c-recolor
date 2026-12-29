// The filament set of plan step 3A.3 as a user of the app gets it: the two model colours from the OpenPrintTag
// database (no TD published), cyan, black and white from the built-in set. Black and white are calibration only.
import { BUILTIN_SET, type FilamentSet } from '../filaments';
import { loadOpenPrintTag, OPENPRINTTAG_META } from '../filaments/openprinttag';
import type { PublishedHex } from './evalRivals';

function entry(brand: string, name: string) {
  const hit = loadOpenPrintTag().filter(
    (e) => e.brand === brand && e.name === name,
  );
  if (hit.length !== 1 || !hit[0].hex)
    throw new Error(`${brand} ${name}: not one database entry with a colour`);
  const { material, hex, td } = hit[0];
  return { brand, name, hex: hex!, material, ...(td ? { td } : {}) };
}

export function set3a(): FilamentSet {
  const [cyan, , , black, white] = BUILTIN_SET.filaments;
  return {
    id: 'main3a',
    name: 'main3a',
    filaments: [
      entry('eSUN', 'PLA+ Brown'),
      entry('Overture', 'Matte PLA Skin'),
      { ...cyan },
      { ...black, calibrationOnly: true },
      { ...white, calibrationOnly: true },
    ].map((f, i) => ({ ...f, slot: i + 1 })),
  };
}

/** What a user of the other methods types in (registration: the maker's, else the database's). */
export function published3a(): Record<number, PublishedHex> {
  const database = `OpenPrintTag database ${OPENPRINTTAG_META.commit.slice(0, 8)}`;
  const source = [
    `${database}, eSUN PLA+ Brown`,
    `${database}, Overture Matte PLA Skin`,
    'none published: FOGRA39 stand-in (publishedFilaments.ts)',
    'publishedFilaments.ts, Overture PLA Black',
    'publishedFilaments.ts, Bambu PLA Basic Jade White',
  ];
  return Object.fromEntries(
    set3a().filaments.map((f, i) => [
      f.slot,
      { hex: f.hex, source: source[i], standIn: i === 2 },
    ]),
  );
}
