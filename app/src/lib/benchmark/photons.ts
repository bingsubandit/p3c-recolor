// D2 (stage 1 plan, section 7), changed for the estimate by stage 2 S1 (lead decision L8): the estimate does not depend
// on the device, so the reference photons of the estimate arm are the shipped slope photons of the estimate table
// (`ESTIMATE_SLOPE_PHOTONS`), not the 4-core box's `defaultPhotons`. The calibrated route's reference is its fixed
// `CALIBRATED_PHOTONS` (S8, Dec 21: device independent). The 2000 lower bound is also reported as an ablation. The 3
// reference workers label the header (the estimate's numbers do not depend on them). Every manifest records them.
import { ESTIMATE_SLOPE_PHOTONS } from '../filaments';
import { CALIBRATED_PHOTONS } from '../lightmodel/bakeCore';

export const REFERENCE_WORKERS = 3;
export const REFERENCE_PHOTONS = ESTIMATE_SLOPE_PHOTONS;
export const CALIBRATED_REFERENCE_PHOTONS = CALIBRATED_PHOTONS;
export const LOWER_BOUND_PHOTONS = 2000;
