// The seed and prior of the app's card fit: the settings job 1 scored (project/research/job1-results-2026-12-27.md).
// No import of benchmark code: it reaches Node modules.
import type { FitOptions } from '../lightmodel/calibrate';

/** The five fit seeds of job 1, the same in every capture set (common random numbers): 20261217 + 101 s. */
export const JOB1_FIT_SEEDS: readonly number[] = [0, 1, 2, 3, 4].map(
  (s) => 20261217 + 101 * s,
);
/** The fit's prior sd on ln mu_t (the pre-declared factor-2 spread), passed explicitly. */
export const JOB1_PRIOR_SIGMA = Math.LN2;

export function liveSearch(): Pick<FitOptions, 'priorSigma' | 'seed'> {
  // job 1 scored the mean over its five seeds; the app fits once, with the first of them
  return { priorSigma: JOB1_PRIOR_SIGMA, seed: JOB1_FIT_SEEDS[0] };
}
