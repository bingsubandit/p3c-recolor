// `lmmap` beside today's fit on synthetic cards, for sets and cards job 1 did not test: no filament that today's fit
// determines is lost, and the fit is finite and the same when run again. How accurate it is against today's fit is
// compared over noise seeds and truths in sims/lmmap_sets.sim.ts.
import { vi } from 'vitest';
import { SET_3A } from '../../../tests/helpers/set3a';
import { lmmapSetCase } from '../../../tests/helpers/lmmapSets';

vi.mock('../lightmodel/bake', async (orig) => ({
  ...(await orig<typeof import('../lightmodel/bake')>()),
  bakeTable: vi.fn(async (_m: unknown, o: { base: unknown }) => o.base),
}));

lmmapSetCase('Brown/Skin/Cyan', SET_3A, 0);
