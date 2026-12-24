// Filament identity of the unified user state: brand, product line, colour and material, normalised. Hex and TD are
// attributes of a filament, never part of its identity, so correcting a published hex never orphans a calibration.
export interface FilamentIdentity {
  brand: string;
  line?: string;
  colour: string;
  material: string;
}

/** Trim, lower case, collapse inner spaces. */
export const norm = (s: string | null | undefined): string =>
  (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

export const filamentKey = (i: FilamentIdentity): string =>
  [i.brand, i.line, i.colour, i.material].map(norm).join('|');

/** Material of a legacy filament that recorded none: every legacy owner fit was a PLA print. */
export const LEGACY_MATERIAL = 'PLA';

/** The shipped CMYKW filaments (owner's spool list), by the brand and name the legacy sets carry. */
export const BUILTIN_IDENTITIES: readonly (FilamentIdentity & {
  legacyName: string;
})[] = [
  {
    brand: 'Snapmaker',
    line: 'Translucent',
    colour: 'Cyan',
    material: 'PLA',
    legacyName: 'Cyan',
  },
  {
    brand: 'Snapmaker',
    line: 'Translucent',
    colour: 'Magenta',
    material: 'PLA',
    legacyName: 'Magenta',
  },
  {
    brand: 'Snapmaker',
    line: 'Translucent',
    colour: 'Yellow',
    material: 'PLA',
    legacyName: 'Yellow',
  },
  {
    brand: 'Overture',
    line: 'Basic',
    colour: 'Black',
    material: 'PLA',
    legacyName: 'Black',
  },
  {
    brand: 'Bambu',
    line: 'Basic',
    colour: 'Jade White',
    material: 'PLA',
    legacyName: 'White',
  },
];

/** Identity of a legacy set filament (brand, name, material; hex and TD ignored). */
export function identityOfLegacy(f: {
  brand?: string;
  name: string;
  material?: string;
}): FilamentIdentity {
  const material = f.material?.trim() ? f.material.trim() : LEGACY_MATERIAL;
  const built = BUILTIN_IDENTITIES.find(
    (b) =>
      norm(b.brand) === norm(f.brand) &&
      norm(b.legacyName) === norm(f.name) &&
      norm(b.material) === norm(material),
  );
  if (built) {
    const { legacyName: _name, ...identity } = built;
    return identity;
  }
  return { brand: f.brand?.trim() ?? '', colour: f.name.trim(), material };
}
