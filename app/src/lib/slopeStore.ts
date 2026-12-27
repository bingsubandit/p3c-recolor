// The computed colours of sloped faces, saved per set slot so that a set's long bake happens once. A cache: the saved
// values count only for the model content, prediction config and slope version they were computed with, and a write
// that fails costs nothing but computing them again.
import type { RGB } from './color';
import type { SlopePair } from './flatTopPreview';
import { canonicalJson, sha256Hex } from './lightmodel/material';
import { modelV2ToJson } from './lightmodel/v2/model';
import type { ModelV2 } from './lightmodel/v2/types';
import { PREDICTION_CONFIG_SHA } from './predictionConfigId';
import { SLOPE_VERSION } from './slopePair';
import { hasIdb, idbGet, idbWrite, KEYS } from './state/storage';

interface Saved {
  fingerprint: string;
  pairs: [string, SlopePair][];
  /** the values at 15 degrees; absent in a record of before they were computed */
  low?: [string, RGB][];
}

export const slopeFingerprint = (model: ModelV2, photons?: number): string =>
  sha256Hex(
    canonicalJson([
      SLOPE_VERSION,
      photons ?? null,
      PREDICTION_CONFIG_SHA,
      modelV2ToJson(model),
    ]),
  );

export async function loadSlopes(
  slot: string,
  fingerprint: string,
): Promise<Required<Pick<Saved, 'pairs' | 'low'>>> {
  const saved = await idbGet<Saved>('kv', KEYS.slopeColumnsPrefix + slot);
  return saved?.fingerprint === fingerprint && Array.isArray(saved.pairs)
    ? { pairs: saved.pairs, low: saved.low ?? [] }
    : { pairs: [], low: [] };
}

export async function saveSlopes(
  slot: string,
  fingerprint: string,
  pairs: ReadonlyMap<string, SlopePair>,
  low: ReadonlyMap<string, RGB>,
): Promise<void> {
  if (!hasIdb()) return;
  const saved: Saved = { fingerprint, pairs: [...pairs], low: [...low] };
  await idbWrite('kv', KEYS.slopeColumnsPrefix + slot, saved);
}
