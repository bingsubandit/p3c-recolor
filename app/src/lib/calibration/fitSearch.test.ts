import { expect, it } from 'vitest';
import {
  calibratedArmDef,
  calibratedFitOptions,
  JOB1_FIT_SEEDS,
} from '../benchmark/calibratedArm';
import { liveSearch } from './fitSearch';

it('the app fits with exactly the search settings of the scored arm', () => {
  const base = { rounds: 2, free: [0] };
  expect({ ...base, ...liveSearch() }).toEqual(
    calibratedFitOptions(calibratedArmDef('lmmap'), base, JOB1_FIT_SEEDS[0]),
  );
});
