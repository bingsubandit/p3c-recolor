import type { SetFilament } from './filaments';

/** A name in running text: first letter lower-case unless the name starts with an acronym or a proper capital run. */
const lowerFirst = (s: string): string =>
  /^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s;

/**
 * The filaments of a set as one plain line, grouped by brand in the order they first appear: "Snapmaker cyan,
 * magenta, yellow · Overture black · Bambu white". A filament without a brand stands in a group of its own names;
 * a name that already starts with its brand is not given the brand twice.
 */
export function filamentLine(
  filaments: readonly Pick<SetFilament, 'brand' | 'name'>[],
): string {
  const groups = new Map<string, string[]>();
  for (const f of filaments) {
    const brand = f.brand?.trim() ?? '';
    const name = f.name.trim();
    const bare =
      brand && name.toLowerCase().startsWith(brand.toLowerCase() + ' ')
        ? name.slice(brand.length).trim()
        : name;
    groups.set(brand, [...(groups.get(brand) ?? []), lowerFirst(bare)]);
  }
  return [...groups]
    .map(([brand, names]) =>
      [brand, names.join(', ')].filter(Boolean).join(' '),
    )
    .join(' · ');
}
