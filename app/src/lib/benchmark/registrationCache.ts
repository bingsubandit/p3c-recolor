// Registration cache of the production scorecard (project/research/stage1-plan-2026-12-15.md, step 3). A
// registration is the detector's answer for one stored photo: corners, their covariance, confidence, reasons.
// It is a function of the photo bytes, the design the detector looks for and the detector, so the key is
// sha256(stored photo sha256 | design sha256 | detector version). No model, no bases, no set enters it.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const REGISTRATION_SCHEMA = 'registration-v1';

export interface Registration {
  size: [number, number];
  confidence: number;
  reasons: string[];
  /** app pixel convention (cardDetectJob.ts); absent: refused */
  corners: { x: number; y: number }[] | null;
  cov: number[][] | null;
  stats: { found: number; residualMm: number } | null;
}

export interface CacheEntry {
  schema: typeof REGISTRATION_SCHEMA;
  key: string;
  photoSha256: string;
  designSha256: string;
  detectorVersion: string;
  registration: Registration;
}

export interface RegistrationCache {
  get(key: string): CacheEntry | undefined;
  set(entry: CacheEntry): void;
}

export const sha256Hex = (data: string | Uint8Array): string =>
  createHash('sha256').update(data).digest('hex');

/** The cache key: stored photo sha256, design sha256, detector version. */
export const registrationKey = (
  photoSha256: string,
  designSha256: string,
  detectorVersion: string,
): string => sha256Hex(`${photoSha256}|${designSha256}|${detectorVersion}`);

export function memoryCache(): RegistrationCache & { hits: number } {
  const m = new Map<string, CacheEntry>();
  const c = {
    hits: 0,
    get(key: string) {
      const e = m.get(key);
      if (e) c.hits++;
      return e;
    },
    set(e: CacheEntry) {
      m.set(e.key, e);
    },
  };
  return c;
}

/** One JSON file per key in `dir` (created on the first write). An entry whose parts do not hash to its key is ignored. */
export function fileCache(dir: string): RegistrationCache {
  return {
    get(key) {
      let e: CacheEntry;
      try {
        e = JSON.parse(readFileSync(join(dir, `${key}.json`), 'utf8'));
      } catch {
        return undefined;
      }
      return e.schema === REGISTRATION_SCHEMA &&
        e.key === key &&
        registrationKey(e.photoSha256, e.designSha256, e.detectorVersion) ===
          key
        ? e
        : undefined;
    },
    set(e) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${e.key}.json`), `${JSON.stringify(e)}\n`);
    },
  };
}
