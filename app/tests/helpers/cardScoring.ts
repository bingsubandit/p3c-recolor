// Committed Dec 13 card data in the shapes the benchmark scorer takes (no photo, no LFS file is read).
// measured.json: the readings the registered scores.json used (the card detector before c8d0bf1, sha256 87d4a650...);
// measured-dll.json: the back-lit detector's four photos. predictions-clean.json: the registered E2c predictions.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { RGB } from '../../src/lib/color';
import type { PhotoReading } from '../../src/lib/benchmark/intake';
import { loadRegistry } from '../../src/lib/benchmark/registry';
import { sha256Hex } from '../../src/lib/benchmark/registrationCache';
import {
  PREDICTIONS_SCHEMA,
  type PredictionSet,
  type StrataContext,
} from '../../src/lib/benchmark/score';
import { minFractionAt } from '../../src/lib/optimizer';

export const ROOT = resolve(__dirname, '../../..');
export const CARD_DIR = resolve(ROOT, 'project/test-prints/card-2026-12-13');
export const card = loadRegistry(
  readFileSync(resolve(ROOT, 'data/benchmark/production/pieces.json'), 'utf8'),
).pieces.find((p) => p.pieceId === 'card-2026-12-13')!;
export const cardJson = (f: string) =>
  JSON.parse(readFileSync(`${CARD_DIR}/${f}`, 'utf8'));

export const CARD_STRATA: StrataContext = {
  darkSlots: [4],
  minFraction: minFractionAt(0.2),
  familyOfSlot: { 1: 'PLA', 2: 'PLA', 3: 'PLA', 4: 'PLA', 5: 'PLA' },
};

interface MeasuredNub {
  index: number;
  lin: RGB;
  se: RGB;
  whiteBase: RGB;
  blackBase: RGB;
  norm: string;
  bands: { k: RGB; w: RGB };
}
/** measured*.json -> readings: rel from the stored lin and the bases it was built on (the ledger route, plan 3.6a) */
export function readingsFromMeasured(
  file: { photo: string; nubs: MeasuredNub[] }[],
): PhotoReading[] {
  return file.map((p) =>
    ({
      photo: p.photo,
      storedSha256: sha256Hex(p.photo),
      status: 'accepted',
      reasons: [],
      unreadable: [],
      detectorVersion: 'measured.json',
      cells: p.nubs
        .filter((n) => n.index < 16)
        .map((n) => ({
          regionId: `cell${n.index + 1}`,
          planIndex: n.index,
          rel: n.lin.map(
            (v, c) => (v - n.blackBase[c]) / (n.whiteBase[c] - n.blackBase[c]),
          ) as unknown as RGB,
          relSe: n.se.map(
            (v, c) => v / (n.whiteBase[c] - n.blackBase[c]),
          ) as unknown as RGB,
          refK: n.bands.k,
          refW: n.bands.w,
          stripK: null,
          stripW: null,
          norm: n.norm,
          perNub: true,
        })),
    }) as unknown as PhotoReading,
  );
}

/** The registered E2c predictions as a prediction set, with P_K, P_W := the registered scoring bases (plan 3.6b). */
export function registeredE2c(): PredictionSet {
  const c = cardJson('predictions/predictions-clean.json');
  const b = c.scoringBases.E2c as { bK: RGB; bW: RGB };
  return {
    schema: PREDICTIONS_SCHEMA,
    header: {
      arm: 'E2c',
      label: 'registered E2c (committed predictions-clean.json)',
      family: 'estimate',
      pieceId: card.pieceId,
      route: 'registered file',
      photons: c.photons,
      workers: null,
      seed: c.seed,
      tableVersion: null,
      executedOn: 'registered Dec 15, before any photo colour was read',
      notes: [],
    },
    regions: c.cells.map((x: { index: number; E2c: { lin: RGB } }) => ({
      regionId: `cell${x.index}`,
      cell: x.E2c.lin,
      refK: b.bK,
      refW: b.bW,
    })),
  };
}
