// D2 (stage 1 plan, section 7): reference photons of the scorecard are the 4-core box's 3 workers through
// `defaultPhotons`; the 2000 lower bound is also reported. Every manifest records them.
import { defaultPhotons } from '../lightmodel/bakeCore';

export const REFERENCE_WORKERS = 3;
export const REFERENCE_PHOTONS = defaultPhotons(REFERENCE_WORKERS);
export const LOWER_BOUND_PHOTONS = 2000;
