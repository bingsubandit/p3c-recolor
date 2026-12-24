// The job-1 capture set `cloth1` (project/calibration/photo-session-2026-12/preregistration.md, Amendment 3, Dec 24
// 2026): the five photos of the Dec 13 card with a black cloth behind it, as ONE capture. Decoder, detector and card
// measurement of the frozen intake, with the one registered addition: a card returned turned by half a turn is turned
// back, by geometry alone (in the upright photo its first corner lies above its last). A cell counts only when it was
// normalised by its own black and white strips; the set counts only when the combined photos read all 16 cells.
// No model and no comparison with any other reading enters here.
import { planCard } from '../calibration/card';
import { detectInPhoto } from '../calibration/cardDetectJob';
import type { PhotoDetection } from '../calibration/cardDetectJob';
import { cardHomography } from '../calibration/cardMeasure';
import type { CardLayout } from '../calibration/cardDetect';
import type { ImageLike } from '../calibration/measure';
import {
  DECODER_VERSION,
  DETECTOR_VERSION,
  MEASURE_VERSION,
  intakePhoto,
  type Decoder,
  type PhotoReading,
} from './intake';
import { sha256Hex } from './registrationCache';
import { loadRegistry } from './registry';
import { buildTargetTable } from './targets';

export const CLOTH1_ID = 'cloth1';
export const CLOTH1_SCHEMA = 'card-cloth1-v1';
export const CLOTH1_PIECE_ID = 'card-2026-12-13';
export const CLOTH1_PHOTOS: readonly string[] = [
  'APC_0061.dng',
  'APC_0062.dng',
  'APC_0063.dng',
  'APC_0064.dng',
  'APC_0065.dng',
];
export const CLOTH1_DETECTOR_VERSION = `${DETECTOR_VERSION}+upright-2026-12-24`;
export const CARD_CELLS = 16;

/** The registered half-turn correction: corners, covariance and homography in the order of the upright card. */
export function turnUpright(
  d: PhotoDetection,
  layout: CardLayout,
): PhotoDetection {
  const q = d.corners;
  if (!q || q[0].y < q[3].y) return d;
  const perm = [2, 3, 0, 1];
  const corners = perm.map((i) => q[i]) as unknown as NonNullable<
    PhotoDetection['corners']
  >;
  const at = (i: number) => 2 * perm[i >> 1] + (i & 1);
  return {
    ...d,
    corners,
    cov:
      d.cov && d.cov.map((_, r) => d.cov!.map((__, c) => d.cov![at(r)][at(c)])),
    homography:
      cardHomography(layout.width, layout.height, corners) ?? undefined,
  };
}

export const clothDetect = (
  image: ImageLike,
  layout: CardLayout,
): PhotoDetection => turnUpright(detectInPhoto(image, layout), layout);

export interface Cloth1 {
  schema: typeof CLOTH1_SCHEMA;
  pieceId: string;
  decoderVersion: string;
  detectorVersion: string;
  measureVersion: string;
  photos: {
    name: string;
    sha256: string;
    status: 'accepted' | 'refused';
    reasons: string[];
    /** cells rejected for this photo, with the reason */
    rejected: { regionId: string; reason: string }[];
  }[];
  cells: { regionId: string; rel: number[]; relSe: number[]; n: number }[];
  /** all cells read, so the set enters job 1 */
  counts: boolean;
}

export interface Cloth1Options {
  registryText: string;
  decode?: Decoder;
  /** photos whose outline does not lie on the card in the grey preview (the second registered ground) */
  offCard?: readonly string[];
  /** called with each reading (the grey preview of the run) */
  onReading?: (name: string, r: PhotoReading) => void;
}

/** Reads the photos (name and bytes, of the registered five only) and combines the valid ones by the frozen rule. */
export function buildCloth1(
  photos: readonly { name: string; bytes: Uint8Array }[],
  o: Cloth1Options,
): Cloth1 {
  for (const p of photos)
    if (!CLOTH1_PHOTOS.includes(p.name))
      throw new Error(`${p.name} is not one of the registered photos`);
  if (new Set(photos.map((p) => p.name)).size !== photos.length)
    throw new Error('a photo is listed twice');
  const piece = loadRegistry(o.registryText).pieces.find(
    (p) => p.pieceId === CLOTH1_PIECE_ID,
  )!;
  const plan = planCard();
  const readings: PhotoReading[] = [];
  const rows: Cloth1['photos'] = [];
  for (const p of photos) {
    const storedSha256 = sha256Hex(p.bytes);
    const r = intakePhoto(piece, { name: p.name, storedSha256 }, p.bytes, {
      plan,
      decode: o.decode,
      detect: clothDetect,
      detectorVersion: CLOTH1_DETECTOR_VERSION,
    });
    o.onReading?.(p.name, r);
    const off = o.offCard?.includes(p.name);
    const own = r.cells.filter((c) => c.norm === 'kw');
    const refused = off || r.status === 'refused';
    if (!refused) readings.push({ ...r, cells: own });
    rows.push({
      name: p.name,
      sha256: storedSha256,
      status: refused ? 'refused' : 'accepted',
      reasons: off ? ['outline not on the card', ...r.reasons] : r.reasons,
      rejected: refused
        ? []
        : [
            ...r.unreadable.map((u) => ({
              regionId: u.regionId,
              reason: u.reason,
            })),
            ...r.cells
              .filter((c) => c.norm !== 'kw')
              .map((c) => ({
                regionId: c.regionId,
                reason: `not normalised by its own strips (${c.norm})`,
              })),
          ],
    });
  }
  const table = buildTargetTable(piece, readings);
  const cells = table.regions.flatMap((r) =>
    r.combined
      ? [
          {
            regionId: r.regionId,
            rel: [...r.combined.rel],
            relSe: [...r.combined.se],
            n: r.perPhoto.length,
          },
        ]
      : [],
  );
  return {
    schema: CLOTH1_SCHEMA,
    pieceId: CLOTH1_PIECE_ID,
    decoderVersion: DECODER_VERSION,
    detectorVersion: CLOTH1_DETECTOR_VERSION,
    measureVersion: MEASURE_VERSION,
    photos: rows,
    cells,
    counts: cells.length === CARD_CELLS,
  };
}
