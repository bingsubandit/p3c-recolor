// The job of the app's card finder (cardDetectV2.ts): the same message shapes and pixel convention as
// cardDetectJob.ts, which the registered evaluation pins with its detector (cardDetect.ts).
import { cardHomography, type Corners } from './cardMeasure';
import type { QualityIssue } from './photoQuality';
import type { CardDetection, CardLayout, Quad } from './cardDetect';
import {
  detectCardSteps,
  runSeedJob,
  type CardStep,
  type Seeded,
  type SeedJob,
} from './cardDetectV2';
import {
  fromDetector,
  toDetector,
  type DetectPhoto,
  type PhotoDetection,
} from './cardDetectJob';

const mapQuad = (q: Quad, f: typeof fromDetector): Quad =>
  q.map(f) as unknown as Quad;

function inApp(d: CardDetection, layout: CardLayout): PhotoDetection {
  const corners = d.corners && (mapQuad(d.corners, fromDetector) as Corners);
  return {
    confidence: d.confidence,
    reasons: d.reasons,
    stats: d.stats,
    cov: d.cov,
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
): Generator<CardStep, PhotoDetection, Seeded[][] | undefined> {
  const d = yield* detectCardSteps(photo, layout, {
    from: from && mapQuad(from, toDetector),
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
    done: (d: PhotoDetection) => void;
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

/** What is wrong with a refused photo, from the finder's reasons (cardDetectV2.ts): the first that applies. */
const CAUSES: [RegExp, string][] = [
  [/second card/, 'Second card in the picture'],
  [/reaches past the edge|go on beyond the end/, 'Card not completely visible'],
  [/photo too small/, 'Photo too small'],
];
const causeOf = (reasons: readonly string[]): string | undefined =>
  CAUSES.find(([re]) => reasons.some((r) => re.test(r)))?.[1];

/** A refused search in one short message: why, then the choice between another photo and clicking the corners. */
export function finderRefusal(reasons: readonly string[]): string {
  const why = causeOf(reasons);
  if (why === 'Second card in the picture')
    return `${why}. Retake it with only one card, or click the corners of yours below.`;
  if (why === 'Card not completely visible')
    return `${why}. Retake it with all of it in the picture, or click its corners below.`;
  if (why === 'Photo too small')
    return `${why}. Use the full-size photo, or click its corners below.`;
  return 'Card not found. Retake it with the whole card clear and evenly lit, or click its corners below.';
}

/** The alignment from the user's own corners was refused: they stay as they are. */
export const snapRefusal = (reasons: readonly string[]): string =>
  `Kept your corners: ${causeOf(reasons)?.toLowerCase() ?? 'card edges not found'}.`;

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
