import { expect, it } from 'vitest';
import { requireSessionPhotos } from '../../sims/lib/freezeSessions';

const set = (n: number) => ({ id: 'session1', photos: Array(n).fill(0) });

it('takes 3 or more photos per capture set and refuses 2', () => {
  expect(() => requireSessionPhotos([set(5), set(3)])).not.toThrow();
  expect(() => requireSessionPhotos([set(5), set(2)])).toThrow(
    'session1: 2 photo(s), at least 3 are registered',
  );
});
