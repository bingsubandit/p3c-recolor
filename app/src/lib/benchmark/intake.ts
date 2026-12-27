// Intake of the production scorecard: the production decoder, detector and card measurement run on the stored
// photos of a registered piece (project/research/stage1-plan-2026-12-15.md, section 3 and step 3). Predictor-free:
// no light model, filament, set or optimizer code is reachable from this file (importGraph.test.ts), and the
// readings it returns for scoring (`cells`) are reference-relative: they do not depend on any base. The only
// base-dependent output is `fitInput`, the customer-scale `lin` for the calibration fit; targets.ts never reads it.
import type { ImageLike } from '../calibration/measure';
import type { RGB } from '../color';
import type { CardPlan } from '../calibration/card';
import { decodeDng } from '../calibration/raw/dng';
import { applyOrientation } from '../calibration/raw/orient';
import {
  detectInPhoto,
  layoutOf,
  type PhotoDetection,
} from '../calibration/cardDetectJob';
import type { CardLayout } from '../calibration/cardDetect';
import { measureCard, type Corners } from '../calibration/cardMeasure';
import type { Photo, Piece } from './registry';
import {
  REGISTRATION_SCHEMA,
  registrationKey,
  sha256Hex,
  type Registration,
  type RegistrationCache,
} from './registrationCache';

/** Largest photo side after the downscale the app applies to a photo (calibration/photoLoad.ts MAX_PX). */
export const MAX_PX = 2400;
/** Bump when the decoder, detector or measurement changes in a way that can move a reading (invalidates cache and targets). */
export const DECODER_VERSION = 'dng-orient-maxpx2400';
/** The back-lit detector with the converged Gauss-Newton fit (c8d0bf1 and later). */
export const DETECTOR_VERSION = 'back-lit-dll-2026-12-15-gn-converged';
/** Version id of the frozen test-only copy of the detector at c8d0bf1^ (tests/fixtures/frozenDetector). */
export const DETECTOR_VERSION_PRE_C8D0BF1 =
  'back-lit-dll-2026-12-15-pre-c8d0bf1';
export const MEASURE_VERSION = 'card-rel-v3';

export interface Decoded {
  image: ImageLike;
  warnings: string[];
}
export type Decoder = (bytes: Uint8Array) => Decoded;

/** The production DNG route: decodeDng at the app's size, rotated upright (the route of app/sims/card_intake.sim.ts). */
export const decodeDngPhoto: Decoder = (bytes) => {
  const buf = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
  const r = decodeDng(buf, { maxDim: MAX_PX });
  return {
    image: applyOrientation(r.image, r.orientation),
    warnings: r.warnings ?? [],
  };
};

/** One colour cell of one accepted photo, relative to its own assigned reference strips. */
export interface CellReading {
  regionId: string;
  planIndex: number;
  rel: RGB;
  relSe: RGB;
  refK: RGB;
  refW: RGB;
  stripK: number | null;
  stripW: number | null;
  norm: string;
  perNub: boolean;
}

export interface PhotoReading {
  photo: string;
  storedSha256: string;
  /** accepted: the detector found the card and the photo has no photo-level refusal */
  status: 'accepted' | 'refused';
  /** why a refused photo was refused, or the detector's warnings */
  reasons: string[];
  cacheHit: boolean;
  registrationKey: string;
  detectorVersion: string;
  registration: Registration;
  /** only set when a custom measurement made the reading (else MEASURE_VERSION) */
  measureVersion?: string;
  decodeWarnings: string[];
  method: string | null;
  guards: unknown;
  /** cells that could not be read from this photo, with the measurement's reason */
  unreadable: { regionId: string; planIndex: number; reason: string }[];
  cells: CellReading[];
  /** base-dependent output for the calibration fit (customer scale); NOT a target, never read by targets.ts */
  fitInput: {
    bases: { whiteBase?: RGB; blackBase?: RGB };
    lin: { regionId: string; lin: RGB }[];
  };
}

export interface IntakeOptions {
  plan: CardPlan;
  cache?: RegistrationCache;
  /** the customer's bases for `fitInput` only */
  bases?: { whiteBase?: RGB; blackBase?: RGB };
  decode?: Decoder;
  /** a detector other than the production one (a frozen copy, for continuity tests), with its own version id */
  detect?: (image: ImageLike, layout: CardLayout) => PhotoDetection;
  detectorVersion?: string;
  /** a measurement other than the production one (job 1's pinned old reader, for its sensitivity), with its version */
  measure?: typeof measureCard;
  measureVersion?: string;
}

export type IntakePiece = Pick<Piece, 'pieceId' | 'design' | 'regions'>;
export type IntakePhoto = Pick<Photo, 'storedSha256'> & { name?: string };

/** The region id of plan cell i (colour cells come first in the plan, 1-based names as in pieces.json). */
export const cellRegionId = (planIndex: number): string =>
  `cell${planIndex + 1}`;

/**
 * Decode one stored photo, register the card (from the cache when the key is known) and measure every readable
 * cell. Throws when the bytes are not the stored photo (sha256) or the plan does not match the piece.
 */
export function intakePhoto(
  piece: IntakePiece,
  photo: IntakePhoto,
  bytes: Uint8Array,
  opts: IntakeOptions,
): PhotoReading {
  const { plan } = opts;
  if (!piece.design) throw new Error(`${piece.pieceId}: no design`);
  const stored = photo.storedSha256;
  if (!stored) throw new Error(`${piece.pieceId}: photo has no stored sha256`);
  const got = sha256Hex(bytes);
  if (got !== stored)
    throw new Error(
      `${photo.name ?? 'photo'}: bytes hash to ${got}, the registry says ${stored}`,
    );
  const cellRegions = (piece.regions ?? []).filter((r) => r.kind === 'cell');
  if (cellRegions.length !== plan.cells)
    throw new Error(
      `${piece.pieceId}: plan has ${plan.cells} cells, the registry ${cellRegions.length}`,
    );
  for (let i = 0; i < plan.cells; i++)
    if (!cellRegions.some((r) => r.regionId === cellRegionId(i)))
      throw new Error(`${piece.pieceId}: no region ${cellRegionId(i)}`);

  const detectorVersion = opts.detectorVersion ?? DETECTOR_VERSION;
  if (opts.detect && !opts.detectorVersion)
    throw new Error('a custom detector needs its own detectorVersion');
  if (opts.measure && !opts.measureVersion)
    throw new Error('a custom measurement needs its own measureVersion');
  const { image, warnings } = (opts.decode ?? decodeDngPhoto)(bytes);
  const key = registrationKey(stored, piece.design.sha256, detectorVersion);
  const hit = opts.cache?.get(key);
  let registration: Registration;
  if (hit) registration = hit.registration;
  else {
    const det = (opts.detect ?? detectInPhoto)(image, layoutOf(plan));
    registration = {
      size: [image.width, image.height],
      confidence: det.confidence,
      reasons: det.reasons,
      corners: det.corners ?? null,
      cov: det.cov ?? null,
      stats: det.stats
        ? { found: det.stats.found, residualMm: det.stats.residualMm }
        : null,
    };
    opts.cache?.set({
      schema: REGISTRATION_SCHEMA,
      key,
      photoSha256: stored,
      designSha256: piece.design.sha256,
      detectorVersion,
      registration,
    });
  }
  const base = {
    photo: photo.name ?? stored.slice(0, 12),
    storedSha256: stored,
    cacheHit: !!hit,
    detectorVersion,
    registrationKey: key,
    registration,
    decodeWarnings: warnings,
    ...(opts.measure ? { measureVersion: opts.measureVersion } : {}),
    unreadable: [],
    cells: [],
    fitInput: { bases: opts.bases ?? {}, lin: [] },
  };
  if (!registration.corners)
    return {
      ...base,
      status: 'refused',
      reasons: registration.reasons.length
        ? registration.reasons
        : ['no card found'],
      method: null,
      guards: null,
    };
  const meas = (opts.measure ?? measureCard)(
    {
      image,
      corners: registration.corners as Corners,
      cornerCov: registration.cov ?? undefined,
    },
    plan,
    opts.bases,
  );
  if (meas.refusal)
    return {
      ...base,
      status: 'refused',
      reasons: [String(meas.refusal)],
      method: meas.method ?? null,
      guards: meas.guards,
    };
  // a card that fell back to a one-point scale has no cell relative to both of its own strips: the photo is invalid
  // and is listed with the reason (preregistration Amendment 4)
  if (
    meas.nubs.some(
      (n) => n.index < plan.cells && !(n.rel && n.relSe && n.refK && n.refW),
    )
  )
    return {
      ...base,
      status: 'refused',
      reasons: [
        `no usable white reference (${meas.reasons.join('; ') || meas.method})`,
      ],
      method: meas.method ?? null,
      guards: meas.guards,
    };
  const cells: CellReading[] = [];
  const lin: { regionId: string; lin: RGB }[] = [];
  for (const n of meas.nubs) {
    if (n.index >= plan.cells) continue; // the card's own K and W reference nubs are not targets
    const regionId = cellRegionId(n.index);
    cells.push({
      regionId,
      planIndex: n.index,
      rel: n.rel!,
      relSe: n.relSe!,
      refK: n.refK!,
      refW: n.refW!,
      stripK: n.stripK ?? null,
      stripW: n.stripW ?? null,
      norm: n.norm ?? meas.method ?? 'unknown',
      perNub: n.perNub ?? false,
    });
    lin.push({ regionId, lin: n.lin });
  }
  const unreadable = [...meas.unreadable.entries()]
    .filter(([i]) => i < plan.cells)
    .map(([i, reason]) => ({
      regionId: cellRegionId(i),
      planIndex: i,
      reason,
    }));
  return {
    ...base,
    status: 'accepted',
    reasons: registration.reasons,
    method: meas.method ?? null,
    guards: meas.guards,
    unreadable,
    cells,
    fitInput: { bases: opts.bases ?? {}, lin },
  };
}
