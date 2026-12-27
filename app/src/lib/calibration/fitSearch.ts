// The search of the app's card fit. With the switch on (stages.ts) it takes the settings of the scored arm from the
// arm's own definition (benchmark/calibratedArm.ts), so the two cannot drift apart. Off: the library default.
import { calibratedArmDef } from '../benchmark/calibratedArm';
import type { FitOptions } from '../lightmodel/calibrate';
import { lmmapFit } from './stages';

export function liveSearch(): Pick<FitOptions, 'search' | 'priorSigma'> {
  if (!lmmapFit()) return {};
  const { search, priorSigma } = calibratedArmDef('lmmap');
  return { search, priorSigma };
}
