// One recipe's row of the peeled view, as the worker computes it.
import type { RGB } from '../../color';
import type { LightRow } from '../../peelLight';
import { adDiffuseTransmittance, adValue } from './ad';
import { computeContactTable } from './contactTable';
import { computeSlabTable, slabInput, type SlabOptics } from './slabTable';
import type { KernelInput } from './types';

/**
 * A recipe's row of the peeled view: its wall table, and the diffuse transmittance and reflectance of one wall
 * `wall` mm deep, which light the inside of a walled part (lib/peelLight.ts), and the recipe on an opaque ground (contactTable.ts).
 */
export function lightRow(o: SlabOptics, wall: number): LightRow {
  const each = (f: (input: KernelInput) => number) =>
    [0, 1, 2].map((c) => f(slabInput(o, wall, c, 't'))) as RGB;
  return {
    ...o,
    table: computeSlabTable(o),
    contact: computeContactTable(o),
    td: each((i) =>
      adDiffuseTransmittance({
        ...i,
        geometry: { ...i.geometry, backing: { kind: 'escape' } },
      }),
    ),
    rd: each((i) => adValue(i).diffuser!.rs),
  };
}
