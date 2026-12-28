// The search of the app's card fit, and the settings of the `lmmap` arm of job 1. The arm's definition
// (benchmark/calibratedArm.ts) takes them from here, so the two cannot drift apart. No import of benchmark code: it
// reaches Node modules. With the switch off (stages.ts) the fit keeps the library defaults.
import type { FitOptions } from '../lightmodel/calibrate';
import { lmmapFit } from './stages';

/** The five fit seeds, the same in every capture set and arm (common random numbers): 20261217 + 101 s. */
export const JOB1_FIT_SEEDS: readonly number[] = [0, 1, 2, 3, 4].map(
  (s) => 20261217 + 101 * s,
);
/** lmmap's prior sd on ln mu_t (the pre-declared factor-2 spread), passed explicitly. */
export const JOB1_PRIOR_SIGMA = Math.LN2;

export function liveSearch(): Pick<
  FitOptions,
  'search' | 'priorSigma' | 'seed'
> {
  if (!lmmapFit()) return {};
  // the arm was scored as the mean over its five seeds; the app fits once, with the first of them
  return {
    search: 'lmmap',
    priorSigma: JOB1_PRIOR_SIGMA,
    seed: JOB1_FIT_SEEDS[0],
  };
}
