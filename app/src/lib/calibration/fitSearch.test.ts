import { afterEach, expect, it, vi } from 'vitest';
import {
  calibratedArmDef,
  calibratedFitOptions,
  JOB1_FIT_SEEDS,
} from '../benchmark/calibratedArm';
import { liveSearch } from './fitSearch';

afterEach(() => vi.unstubAllGlobals());

it('is off by default: the app fits with the library default', () => {
  expect(liveSearch()).toEqual({});
});

it('?lmmap gives exactly the search settings of the scored arm', () => {
  vi.stubGlobal('location', { search: '?lmmap' });
  const base = { rounds: 2, free: [0] };
  expect({ ...base, ...liveSearch() }).toEqual(
    calibratedFitOptions(calibratedArmDef('lmmap'), base, JOB1_FIT_SEEDS[0]),
  );
});
