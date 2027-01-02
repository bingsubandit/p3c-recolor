// One photo of the finder's rendered test set (render_pilot.sim.ts): the search, the corners judged against the truth,
// and the colour reading of an accepted outline. The reading's refusal is a result of its own beside the finder's
// outcome; any other error fails the job.
import { findSteps, runFind } from '../../src/lib/calibration/cardFinder';
import {
  measureCard,
  type Corners,
} from '../../src/lib/calibration/cardMeasure';
import type { CardPlan } from '../../src/lib/calibration/card';
import type { CardLayout } from '../../src/lib/calibration/cardDetect';
import type {
  DetectPhoto,
  PhotoDetection,
} from '../../src/lib/calibration/cardDetectJob';

export type Point = { x: number; y: number };

// the errors measureCard throws on purpose (cardMeasure.ts, pinned by the evaluation, so they have no class of their own)
const REFUSAL = /^(No usable reference\b|The four corners do not form a card)/;

export function find(photo: DetectPhoto, layout: CardLayout): PhotoDetection {
  let found: PhotoDetection | undefined;
  runFind(findSteps(photo, layout), {
    progress: () => {},
    done: (d) => {
      found = d;
    },
  }).resume();
  return found!;
}

// how far corners are from the truth, in mm, and by how many quarter turns of the card they fit best
export function judgeCorners(
  corners: Point[],
  truth: [number, number][],
  pxPerMm: number,
) {
  const off = (turn: number) =>
    corners.map(
      (c, i) =>
        Math.hypot(
          c.x - truth[(i + turn) % 4][0],
          c.y - truth[(i + turn) % 4][1],
        ) / pxPerMm,
    );
  const turn = [0, 1, 2, 3].reduce((a, b) =>
    Math.max(...off(b)) < Math.max(...off(a)) ? b : a,
  );
  return { turn, mm: Math.max(...off(0)), mmTurned: Math.max(...off(turn)) };
}

// which of the cards the corners lie nearest to
export function nearer(
  corners: Point[],
  cards: [number, number][][],
  pxPerMm: number,
) {
  const off = cards.map((c) => judgeCorners(corners, c, pxPerMm).mmTurned);
  return off.indexOf(Math.min(...off));
}

export function judgeRow(
  det: PhotoDetection,
  ms: number,
  image: DetectPhoto,
  plan: CardPlan,
  cards: [number, number][][],
  pxPerMm: number,
  bases?: Parameters<typeof measureCard>[2],
) {
  const row: Record<string, unknown> = {
    found: !!det.corners,
    reasons: det.reasons,
    corners: det.corners,
    candidate: det.corners ? undefined : det.candidate,
    ms,
  };
  const seen = det.corners ?? det.candidate;
  const at = seen ? nearer(seen, cards, pxPerMm) : 0;
  if (seen) {
    row.card = at;
    row.fit = judgeCorners(seen, cards[at], pxPerMm);
  }
  if (!det.corners) return row;
  row.error = det.corners.map((c, i) =>
    Math.hypot(c.x - cards[at][i][0], c.y - cards[at][i][1]),
  );
  try {
    const meas = measureCard(
      { image, corners: det.corners as Corners, cornerCov: det.cov },
      plan,
      bases,
    );
    row.refusal = meas.refusal ?? null;
    row.measureReasons = meas.reasons;
    row.readable = meas.nubs.length;
  } catch (e) {
    if (!(e instanceof Error && REFUSAL.test(e.message))) throw e;
    row.colourRefused = e.message;
  }
  return row;
}
