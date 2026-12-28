// The job of the next card finder (cardDetectV2.ts), behind the switch `cardFinderV2` (stages.ts): the same message
// shapes and pixel convention as cardDetectJob.ts, which the registered evaluation pins with its detector.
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

/**
 * A refusal in one sentence: why, and what to do. The first that applies, most specific first. Reasons of the finder
 * (cardDetectV2.ts).
 */
export function finderRefusal(reasons: readonly string[]): string {
  const has = (re: RegExp) => reasons.some((r) => re.test(r));
  if (has(/second card/))
    return 'There is a second card in the picture: retake with only one card.';
  if (has(/reaches past the edge|go on beyond the end/))
    return 'The card is not completely visible: retake with all of it in the picture.';
  if (has(/photo too small/))
    return 'The photo is too small: use the full-size photo.';
  return 'The card was not found: retake with all of it clear and evenly lit.';
}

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
    return say('The photo is too dark: retake in more light.');
  if (issue.code === 'clipped-highlights')
    return say('The white is overexposed: retake with less brightness.');
  if (issue.code === 'cut-off')
    return say(
      'The card is not completely visible: retake with all of it in the picture.',
    );
  return issue;
}
