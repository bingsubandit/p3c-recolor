// The glue between the card detector (cardDetect.ts) and the app: the pixel convention, the message of the
// worker (cardDetect.worker.ts, started by cardDetectClient.ts) and plain-language reasons for a refusal.
// Pure TypeScript, no DOM: unit tested and shared by the worker and the main-thread fallback.
//
// Pixel convention. The detector puts the centre of pixel (i, j) at (i + 0.5, j + 0.5) (the corner of the
// photo is the origin). The measuring code (`samplePatch`, `cardHomography`, tests/helpers/cardPhoto.ts
// `renderCardPhoto`) puts that centre at (i, j). The detector's coordinates are therefore 0.5 px larger in x
// and y than the app's. Everything that crosses this boundary goes through `fromDetector` / `toDetector`.
import { cardHomography, type Corners } from './cardMeasure';
import {
  detectCard,
  type CardDetection,
  type CardLayout,
  type Pt,
  type Quad,
} from './cardDetect';

export const DETECTOR_PIXEL_OFFSET = 0.5;

/** A detector point to the app's pixel convention. */
export const fromDetector = (p: Pt): Pt => ({
  x: p.x - DETECTOR_PIXEL_OFFSET,
  y: p.y - DETECTOR_PIXEL_OFFSET,
});
/** An app point (a click, a dragged corner) to the detector's pixel convention. */
export const toDetector = (p: Pt): Pt => ({
  x: p.x + DETECTOR_PIXEL_OFFSET,
  y: p.y + DETECTOR_PIXEL_OFFSET,
});
const mapQuad = (q: Quad, f: (p: Pt) => Pt): Quad =>
  q.map(f) as unknown as Quad;

/** The photo as the worker needs it (the display pixels; colour management does not matter to the detector). */
export interface DetectPhoto {
  width: number;
  height: number;
  data: ArrayLike<number>;
}

/** A detection in the app's pixel convention: `homography` is what `cardHomography(w, h, corners)` gives. */
export type PhotoDetection = Omit<CardDetection, 'corners' | 'candidate'> & {
  corners?: Corners;
  candidate?: Corners;
};

/** What the main thread sends the worker. `from` is in the app's convention. */
export interface DetectRequest {
  id: number;
  photo: DetectPhoto;
  /** the part of a CardPlan the detector needs */
  layout: CardLayout;
  /** start the fine alignment from these corners (the user's) instead of searching */
  from?: Corners;
}
export type DetectResponse =
  | { id: number; ok: true; detection: PhotoDetection }
  | { id: number; ok: false; error: string };

/** The part of a CardPlan the detector reads (a plain object, cheap to send). */
export function layoutOf(plan: CardLayout): CardLayout {
  return {
    width: plan.width,
    height: plan.height,
    strips: plan.strips.map((s) => ({ kind: s.kind, u0: s.u0, u1: s.u1 })),
    rows: plan.rows,
  };
}

/** Detect the card; corners in and out in the app's pixel convention. */
export function detectInPhoto(
  photo: DetectPhoto,
  layout: CardLayout,
  from?: Corners,
): PhotoDetection {
  const d = detectCard(photo, layout, {
    from: from && mapQuad(from, toDetector),
  });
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

/** The worker's whole behaviour: one request in, one response out (never throws). */
export function handleDetectRequest(req: DetectRequest): DetectResponse {
  try {
    return {
      id: req.id,
      ok: true,
      detection: detectInPhoto(req.photo, req.layout, req.from),
    };
  } catch (e) {
    return { id: req.id, ok: false, error: (e as Error).message ?? String(e) };
  }
}

// ---- plain language -------------------------------------------------------------------------------------

const PLAIN: [RegExp, string][] = [
  [/photo too small/, 'the photo is too small'],
  [/no straight edges/, 'no clear straight edges in the photo'],
  [/no strip pattern/, "the card's black and white strips were not found"],
  [/alignment failed/, 'the card could not be lined up'],
  [/reaches past the edge/, 'part of it is outside the photo'],
  [/do not form a convex/, "the card's shape does not look right"],
  [/strip edges were found/, "the card's black and white strips are not clear"],
  [/top and bottom edge/, "the card's top and bottom edges are not clear"],
  [/strip edges fit to only/, 'the strips are blurred or bent'],
  [/plain colour/, 'the colour patches are not clear (glare, shadow or blur)'],
  [/strips change along/, 'part of the card is hidden or the light is uneven'],
  [/read black and white in order/, 'the black and white strips look wrong'],
  // only a card with an odd number of columns (strips that are not symmetric) gets this far: seen from behind
  [
    /foot is on the wrong side/,
    'this looks like its back, so photograph the front (the side with the small tab)',
  ],
];

/** One refusal reason in plain language (unknown reasons are passed on as the detector wrote them). */
export const plainReason = (r: string): string =>
  PLAIN.find(([re]) => re.test(r))?.[1] ?? r;

/** The message for a refused detection, for example "Couldn't find the card: part of it is outside the photo." */
export function refusalMessage(reasons: string[]): string {
  const why = [...new Set(reasons.map(plainReason))];
  return why.length
    ? `Couldn't find the card: ${why.join('; ')}.`
    : "Couldn't find the card.";
}
