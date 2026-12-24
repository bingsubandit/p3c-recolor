// The six spools of the 3C see-through test, by physical slot: the published colours and TDs the app has (no colour value
// is written here; the Transparent entries come from the bundled OpenPrintTag snapshot through the provenance file).
import { readFileSync } from 'node:fs';
import { BUILTIN_SET, type SetFilament } from '../../src/lib/filaments';

const PROV = '../project/test-prints/s3c-job1/filament-provenance.json';

/** Published colour of the SUNLU PLA Transparent entry ('', ' Blue', ' Orange'), assumed to match the owner's spools. */
export function transparentHex(suffix: '' | ' Blue' | ' Orange'): string {
  const prov = JSON.parse(readFileSync(PROV, 'utf8')) as {
    filaments: { openprinttag?: { entries: Record<string, string> } }[];
  };
  const entries = prov.filaments.find((x) => x.openprinttag)!.openprinttag!
    .entries;
  return entries[`SUNLU / PLA / PLA Transparent${suffix}`];
}

export function spools(): SetFilament[] {
  const by = (name: string) =>
    BUILTIN_SET.filaments.find((x) => x.name === name)!;
  const see = (
    slot: number,
    name: string,
    suffix: '' | ' Blue' | ' Orange',
    kind: 'clear' | 'tinted',
  ): SetFilament => ({
    slot,
    name,
    hex: transparentHex(suffix),
    material: 'PLA',
    transparency: { kind },
  });
  return [
    { ...by('Cyan'), slot: 1 },
    see(2, 'SUNLU Clear Orange', ' Orange', 'tinted'),
    see(3, 'SUNLU Clear Blue', ' Blue', 'tinted'),
    { ...by('Black'), slot: 4 },
    { ...by('White'), slot: 5 },
    see(6, 'SUNLU Clear', '', 'clear'),
  ];
}
