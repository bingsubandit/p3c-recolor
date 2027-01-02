// The job of the app's card finder (cardDetectV2.ts): the same message shapes and pixel convention as
// cardDetectJob.ts, which the registered evaluation pins with its detector (cardDetect.ts).
import { cardHomography, type Corners } from './cardMeasure';
import type { QualityIssue } from './photoQuality';
import type { CardLayout, Quad } from './cardDetect';
import {
  detectCardSteps,
  runSeedJob,
  type CardStep,
  type Seeded,
  type SeedJob,
} from './cardDetectV2';
import type { CardDetection as Found } from './cardDetectV2';
import {
  fromDetector,
  toDetector,
  type DetectPhoto,
  type PhotoDetection,
} from './cardDetectJob';

const mapQuad = (q: Quad, f: typeof fromDetector): Quad =>
  q.map(f) as unknown as Quad;

/** A photo's detection, with the cells something covers (cardDetectV2.ts `covered`). */
export type FoundPhoto = PhotoDetection & Pick<Found, 'covered'>;

function inApp(d: Found, layout: CardLayout): FoundPhoto {
  const corners = d.corners && (mapQuad(d.corners, fromDetector) as Corners);
  return {
    confidence: d.confidence,
    reasons: d.reasons,
    stats: d.stats,
    cov: d.cov,
    covered: d.covered,
    corners,
    homography:
      corners &&
      (cardHomography(layout.width, layout.height, corners) ?? undefined),
    candidate: d.candidate && (mapQuad(d.candidate, fromDetector) as Corners),
  };
}

/** `detectCardSteps` with corners in and out in the app's pixel convention. */
export function* findSteps(
  photo: DetectPhoto,
  layout: CardLayout,
  from?: Corners,
  /** the photo's 35 mm focal length (raw/focal.ts); without it the finder assumes little about the lens */
  f35?: number,
): Generator<CardStep, FoundPhoto, Seeded[][] | undefined> {
  const d = yield* detectCardSteps(photo, layout, {
    from: from && mapQuad(from, toDetector),
    f35,
  });
  return inApp(d, layout);
}

/**
 * Run the steps here. `farm` takes the jobs of a step elsewhere: the run stops there and goes on when `resume` gets
 * their results.
 */
export function runFind(
  steps: ReturnType<typeof findSteps>,
  on: {
    progress: (fraction: number) => void;
    done: (d: FoundPhoto) => void;
    farm?: (step: CardStep) => void;
  },
): { resume: (seeds?: Seeded[][]) => void } {
  const resume = (seeds?: Seeded[][]) => {
    let r = steps.next(seeds);
    while (!r.done) {
      const step = r.value;
      on.progress(step.progress);
      if (step.jobs && on.farm) return on.farm(step);
      r = steps.next(step.jobs && runJobs(step, step.jobs, on.progress));
    }
    on.done(r.value);
  };
  return { resume };
}

const runJobs = (
  step: CardStep,
  jobs: SeedJob[],
  progress: (fraction: number) => void,
): Seeded[][] =>
  jobs.map((job, i) => {
    const seeds = runSeedJob(job);
    progress(
      step.progress + ((step.to - step.progress) * (i + 1)) / jobs.length,
    );
    return seeds;
  });

/**
 * A refused search in one short message: why, then the choice between another photo and clicking the corners. The
 * first that applies, most specific first. Reasons of the finder (cardDetectV2.ts).
 */
export function finderRefusal(reasons: readonly string[]): string {
  const has = (re: RegExp) => reasons.some((r) => re.test(r));
  if (has(/second card/))
    return 'Second card in the picture. Retake it with only one card, or click the corners of yours below.';
  if (has(/reaches past the edge/))
    return 'Card not completely visible. Retake it with all of it in the picture, or click its corners below.';
  if (has(/photo too small/))
    return 'Photo too small. Use the full-size photo, or click its corners below.';
  // only when nothing else is against it: another fault is the better thing to mend first
  if (reasons.length === 1 && has(/which way up/))
    return 'Not sure which way up the card is. Retake it from higher up, or click its corners below.';
  if (
    reasons.length &&
    reasons.every((r) => /(longer|shorter) card fits/.test(r))
  )
    return 'Not sure where the card ends. Retake it with both ends in sight, or click its corners below.';
  if (reasons.length === 1 && has(/corners not certain/))
    return 'Not sure of the corners. Retake it closer, with the whole card in sight, or click its corners below.';
  return 'Card not found. Retake it with the whole card clear and evenly lit, or click its corners below.';
}

/** A problem of a reading that only another photo solves: clicking the corners again does not help. */
export const needsRetake = (issue: QualityIssue | undefined): boolean =>
  issue !== undefined && RETAKE_ONLY.includes(issue.retake);

const TOO_DARK = 'The photo is too dark: retake in more light.';
const OVEREXPOSED = 'The white is overexposed: retake with less brightness.';
const RETAKE_ONLY = [TOO_DARK, OVEREXPOSED];

/**
 * A photo's blocking problem in one sentence, why and what to do, where the reader's own words are longer.
 * `reasons` are the reading's (measure.ts, `chooseNorm`): a white strip that is not clipped and still not clearly
 * brighter than the black one is a picture too dark.
 */
export function shortIssue(
  issue: QualityIssue,
  reasons: readonly string[],
): QualityIssue {
  if (issue.severity !== 'block') return issue;
  const say = (text: string) => ({ ...issue, message: text, retake: text });
  if (
    issue.code === 'no-reference' &&
    reasons.some((r) => /not clearly brighter than black/.test(r))
  )
    return say(TOO_DARK);
  if (issue.code === 'clipped-highlights') return say(OVEREXPOSED);
  if (issue.code === 'cut-off')
    return say(
      'The card is not completely visible: retake with all of it in the picture.',
    );
  return issue;
}
