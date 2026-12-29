// `lmmap` beside today's fit on synthetic cards, for sets and cards job 1 did not test: no filament that today's fit
// determines is lost, and the fit is finite and the same when run again. How accurate it is against today's fit is
// compared over noise seeds and truths in sims/lmmap_sets.sim.ts.
import { vi } from 'vitest';
import { BUILTIN_SET, type FilamentSet } from '../filaments';
import { lmmapSetCase } from '../../../tests/helpers/lmmapSets';

vi.mock('../lightmodel/bake', async (orig) => ({
  ...(await orig<typeof import('../lightmodel/bake')>()),
  bakeTable: vi.fn(async (_m: unknown, o: { base: unknown }) => o.base),
}));

const [, , , BLACK, WHITE] = BUILTIN_SET.filaments;
const CLEAR: FilamentSet = {
  id: 'clear',
  name: 'clear',
  filaments: [
    {
      brand: 'SUNLU',
      name: 'Clear Blue',
      hex: '#2a6fd0',
      td: 6,
      transparency: { kind: 'tinted' as const },
    },
    {
      brand: 'SUNLU',
      name: 'Clear Red',
      hex: '#d03a3a',
      td: 6,
      transparency: { kind: 'tinted' as const },
    },
    {
      brand: 'SUNLU',
      name: 'Clear Orange',
      hex: '#f08a20',
      td: 6,
      transparency: { kind: 'tinted' as const },
    },
    { ...BLACK, calibrationOnly: true },
    { ...WHITE, calibrationOnly: true },
  ].map((f, i) => ({ ...f, slot: i + 1 })),
};

lmmapSetCase('clear', CLEAR, 0);
