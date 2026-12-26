// The set of plan step 3A (decisions Dec 24) for tests and rehearsals. Black, white and cyan are the built-in set's
// values; the other two colours are synthetic stand-ins, not spool data.
import { BUILTIN_SET, type FilamentSet } from '../../src/lib/filaments';

const [CYAN, , , BLACK, WHITE] = BUILTIN_SET.filaments;

export const SET_3A: FilamentSet = {
  id: 'main3a',
  name: 'main3a',
  filaments: [
    { brand: 'eSUN', name: 'Brown', hex: '#7a4a30', td: 3 },
    { brand: 'Overture', name: 'Matte Skin', hex: '#e8b898', td: 3 },
    { ...CYAN },
    { ...BLACK, calibrationOnly: true },
    { ...WHITE, calibrationOnly: true },
  ].map((f, i) => ({ ...f, slot: i + 1 })),
};
