// The card finder of plan step 3A.3: the one the app's dialog runs (cardFinder.ts over cardDetectV2.ts), in the shape
// the intake takes. The intake's own default is job 1's finder (cardDetectJob.ts), which stays job 1's. No worker: the
// finder gives the same result either way.
import { layoutOf } from '../calibration/cardDetectJob';
import type { PhotoDetection } from '../calibration/cardDetectJob';
import { findSteps, runFind } from '../calibration/cardFinder';
import type { IntakeOptions } from './intake';

export const LIVE_DETECTOR_VERSION = 'card-finder-v2';

const detect: NonNullable<IntakeOptions['detect']> = (image, layout) => {
  let out: PhotoDetection | undefined;
  runFind(
    findSteps(
      { width: image.width, height: image.height, data: image.data },
      layoutOf(layout),
    ),
    { progress: () => {}, done: (d) => (out = d) },
  ).resume();
  return out!;
};

/** Spread into the options of `intakePhoto`. */
export const LIVE_FINDER = {
  detect,
  detectorVersion: LIVE_DETECTOR_VERSION,
};
