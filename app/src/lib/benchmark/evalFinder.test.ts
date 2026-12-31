// Which finder reads a photo: plan step 3A.3 takes the dialog's (cardDetectV2.ts), job 1 keeps its own.
import { describe, expect, it, vi } from 'vitest';
import { renderCardPhoto } from '../../../tests/helpers/cardPhoto';
import { decodePng } from '../../../tests/helpers/platePhoto';
import { planCard, serializeCardPlan } from '../calibration/card';
import * as jobFinder from '../calibration/cardDetectJob';
import * as liveFinder from '../calibration/cardFinder';
import { LIVE_DETECTOR_VERSION, LIVE_FINDER } from './evalFinder';
import { captureCard, cardPiece } from './evalSet';
import { DETECTOR_VERSION, intakePhoto } from './intake';
import { sha256Hex } from './registrationCache';

vi.mock('../calibration/cardDetectJob', { spy: true });
vi.mock('../calibration/cardFinder', { spy: true });

const card = planCard();
const png = new Uint8Array(renderCardPhoto(card, { gradientX: 0.08 }).png);
const piece = cardPiece(
  'card-t',
  card,
  sha256Hex(serializeCardPlan(card)),
  'fit',
);
const photo = { name: 't.png', storedSha256: sha256Hex(png) };

describe('the finder of each route', () => {
  it('3A.3 reads a calibration photo with the live finder', () => {
    vi.clearAllMocks();
    captureCard('t', card, [{ name: 't.png', bytes: png }], {}, decodePng);
    expect(liveFinder.findSteps).toHaveBeenCalledTimes(1);
    expect(jobFinder.detectInPhoto).not.toHaveBeenCalled();
  });

  it('the intake keeps job 1 finder unless told otherwise', () => {
    vi.clearAllMocks();
    const job = intakePhoto(piece, photo, png, {
      plan: card,
      decode: decodePng,
    });
    expect(job.detectorVersion).toBe(DETECTOR_VERSION);
    expect(jobFinder.detectInPhoto).toHaveBeenCalledTimes(1);
    expect(liveFinder.findSteps).not.toHaveBeenCalled();
    const live = intakePhoto(piece, photo, png, {
      plan: card,
      decode: decodePng,
      ...LIVE_FINDER,
    });
    expect(live.detectorVersion).toBe(LIVE_DETECTOR_VERSION);
    expect(live.status).toBe('accepted');
    expect(liveFinder.findSteps).toHaveBeenCalledTimes(1);
  });
});
