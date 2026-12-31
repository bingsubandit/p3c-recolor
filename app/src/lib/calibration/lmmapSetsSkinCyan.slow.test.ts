// The app's card fit on synthetic cards, for sets and cards job 1 did not test: it fits every filament the coverage rule
// determines, and is finite and the same when run again.
import { vi } from 'vitest';
import { SET_3A } from '../../../tests/helpers/set3a';
import { lmmapSetCase } from '../../../tests/helpers/lmmapSets';

vi.mock('../lightmodel/bake', async (orig) => ({
  ...(await orig<typeof import('../lightmodel/bake')>()),
  bakeTable: vi.fn(async (_m: unknown, o: { base: unknown }) => o.base),
}));

lmmapSetCase('Brown/Skin/Cyan', SET_3A, 0);
