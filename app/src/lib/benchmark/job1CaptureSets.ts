// The capture sets of job 1 (project/calibration/photo-session-2026-12/preregistration.md, Amendment 3, Dec 24 2026):
// the two existing valid photo pairs of the Dec 13 card (pairA, pairB; readings from the frozen targets-v2, opened
// development data used as calibration input, never as the test) and `cloth1` (the five photos with a dark cloth,
// benchmark/cloth1.ts) when it reads all 16 cells; else the two pairs alone. Nothing else is accepted: another targets
// file, another piece, detector or photo name throws. Pure (text in, object out). Opens no photo.
import type { RGB } from '../color';
import { CAPTURE_SETS, readingsOf, type CardReading } from './calibratedArm';
import {
  CARD_CELLS,
  CLOTH1_DETECTOR_VERSION,
  CLOTH1_ID,
  CLOTH1_PHOTOS,
  CLOTH1_PIECE_ID,
  CLOTH1_SCHEMA,
  type Cloth1,
} from './cloth1';
import { sha256Hex } from './registrationCache';
import type { TargetTable } from './targets';

export interface CapturePhoto {
  name: string;
  sha256: string;
}
export interface Job1CaptureSet {
  id: string;
  photos: CapturePhoto[];
  /** the reference-relative readings of the set, plan nub index = cell number - 1 */
  readings: CardReading[];
}

/** data/benchmark/production/targets/dec13/targets-v2.json, as pinned in targets/HASHES.md */
export const TARGETS_V2_SHA256 =
  'c540bba67fc298fb8cd6fd864775b311fc3a818639d2ac81f39bfa92b4196272';
/** targets-v3 (Amendment 5: the same four photos read by card-rel-v2), as pinned in targets/HASHES.md */
export const TARGETS_V3_SHA256 =
  'd4bd7303fe5924c0feed454b77b3606c72842cd03135e82bb425e51ed1cc3c99';
/** targets-v4 (Amendment 7: the same four photos read by card-rel-v3), as pinned in targets/HASHES.md */
export const TARGETS_V4_SHA256 =
  '86c1ab94772d6f14e986ef0456707918113c7a7946647a40db662abd1c2d093b';
export const EXISTING_SET_IDS = ['pairA', 'pairB'] as const;

function existingSets(targetsText: string): Job1CaptureSet[] {
  // v2 and v3 stay accepted: the earlier freezes' inputs, for their control refits
  const frozen = [TARGETS_V2_SHA256, TARGETS_V3_SHA256, TARGETS_V4_SHA256];
  if (!frozen.includes(sha256Hex(targetsText)))
    throw new Error('not the frozen targets-v2, -v3 or -v4 of the Dec 13 card');
  const targets = JSON.parse(targetsText) as TargetTable;
  return EXISTING_SET_IDS.map((id) => {
    const { photos } = CAPTURE_SETS.find((s) => s.id === id)!;
    const readings = readingsOf(targets, photos);
    if (readings.length !== CARD_CELLS)
      throw new Error(`${id}: ${readings.length} of ${CARD_CELLS} cells`);
    return {
      id,
      photos: photos.map((name) => ({
        name,
        sha256: targets.header.photos.find((p) => p.name === name)!
          .storedSha256,
      })),
      readings,
    };
  });
}

/** pairA, pairB and, when it counts, cloth1: from `cloth1.json` and a frozen targets text (v2, v3 or v4). */
export function job1CaptureSets(
  cloth1Text: string,
  targetsText: string,
): Job1CaptureSet[] {
  const c = JSON.parse(cloth1Text) as Cloth1;
  if (c.schema !== CLOTH1_SCHEMA || c.pieceId !== CLOTH1_PIECE_ID)
    throw new Error(`not a ${CLOTH1_SCHEMA} of ${CLOTH1_PIECE_ID}`);
  if (c.detectorVersion !== CLOTH1_DETECTOR_VERSION)
    throw new Error(
      `cloth1 was read by another detector: ${c.detectorVersion}`,
    );
  for (const p of c.photos)
    if (!CLOTH1_PHOTOS.includes(p.name) || !/^[0-9a-f]{64}$/.test(p.sha256))
      throw new Error(`cloth1: unregistered photo ${p.name}`);
  const photos = c.photos
    .filter((p) => p.status === 'accepted')
    .map((p) => ({ name: p.name, sha256: p.sha256 }));
  const readings = c.cells.map((x) => {
    const n = /^cell([1-9]\d*)$/.exec(x.regionId);
    if (!n || Number(n[1]) > CARD_CELLS)
      throw new Error(`cloth1: unknown region ${x.regionId}`);
    return {
      index: Number(n[1]) - 1,
      rel: x.rel as unknown as RGB,
      relSe: x.relSe as unknown as RGB,
      photos: photos.map((p) => p.name),
    };
  });
  readings.sort((a, b) => a.index - b.index);
  const full =
    photos.length > 0 &&
    new Set(readings.map((r) => r.index)).size === CARD_CELLS &&
    readings.length === CARD_CELLS;
  return [
    ...existingSets(targetsText),
    ...(full ? [{ id: CLOTH1_ID, photos, readings }] : []),
  ];
}
