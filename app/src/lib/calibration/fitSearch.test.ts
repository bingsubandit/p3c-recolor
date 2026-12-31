import { expect, it } from 'vitest';
import { liveSearch } from './fitSearch';

it('the app fits with the prior and first seed job 1 scored', () => {
  expect(liveSearch()).toEqual({ priorSigma: Math.LN2, seed: 20261217 });
});
