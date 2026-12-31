// A filament set as the stored setup holds it.
import {
  parseTdSource,
  type FilamentSet,
  type SetFilament,
} from '../filaments';

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

export function setOf(s: unknown): FilamentSet | undefined {
  if (!isObj(s) || typeof s.name !== 'string' || !Array.isArray(s.filaments))
    return undefined;
  const filaments: SetFilament[] = [];
  for (const [i, f] of s.filaments.entries()) {
    if (!isObj(f) || typeof f.name !== 'string' || typeof f.hex !== 'string')
      return undefined;
    filaments.push({
      slot: typeof f.slot === 'number' ? f.slot : i + 1,
      ...(typeof f.id === 'string' ? { id: f.id } : {}),
      ...(typeof f.brand === 'string' ? { brand: f.brand } : {}),
      name: f.name,
      hex: f.hex,
      ...(typeof f.td === 'number' ? { td: f.td } : {}),
      ...(typeof f.td === 'number' && parseTdSource(f.tdSource)
        ? { tdSource: parseTdSource(f.tdSource) }
        : {}),
      ...(typeof f.td === 'number' && f.tdAtLeast === true
        ? { tdAtLeast: true }
        : {}),
      ...(typeof f.material === 'string' ? { material: f.material } : {}),
      ...(isObj(f.transparency)
        ? { transparency: f.transparency as never }
        : {}),
      ...(f.calibrationOnly === true ? { calibrationOnly: true } : {}),
    });
  }
  return {
    id:
      typeof s.id === 'string' && s.id
        ? s.id
        : `set-${filaments.length}-${s.name}`,
    name: s.name,
    filaments,
  };
}
