// The search of the app's card fit. With the switch on (stages.ts) it takes the settings of the scored arm from the
// arm's own definition (benchmark/calibratedArm.ts), so the two cannot drift apart. Off: the library default.
import { calibratedArmDef, JOB1_FIT_SEEDS } from '../benchmark/calibratedArm';
import type { FitOptions } from '../lightmodel/calibrate';
import { lmmapFit } from './stages';

export function liveSearch(): Pick<
  FitOptions,
  'search' | 'priorSigma' | 'seed'
> {
  if (!lmmapFit()) return {};
  const { search, priorSigma } = calibratedArmDef('lmmap');
  // the arm was scored as the mean over its five registered seeds; the app fits once, with the first of them
  return { search, priorSigma, seed: JOB1_FIT_SEEDS[0] };
}
