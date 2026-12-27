// Which pictures of calibration photos make room when storage is full: those of swatch photos, oldest first, then
// those of replaced calibrations, then those in use (never for another picture). A swatch picture makes room only
// from swatch pictures. Registered with state/storage.ts on import.
import { setPictureOrder } from '../state/storage';
import type { CalibrationRecord } from '../userState/schema';
import { pictureKeyParts, SWATCH_BLOCK } from './photos';
import { calibrations } from './recordStore';

/** Fit times of the records that hold the fit in use of some filament, per printer and family. */
export function inUse({
  records,
  retired,
}: {
  records: readonly CalibrationRecord[];
  retired: readonly { record: string; key: string }[];
}): Set<string> {
  const newest = new Map<string, string>();
  for (const r of records)
    for (const f of r.filaments) {
      if (retired.some((x) => x.record === r.id && x.key === f.key)) continue;
      const k = JSON.stringify([r.family, r.printerModel, f.key]);
      const t = newest.get(k);
      if (t === undefined || Date.parse(r.fittedAt) > Date.parse(t))
        newest.set(k, r.fittedAt);
    }
  return new Set(newest.values());
}

/** `keys` come sorted, so oldest fit first. */
export function pictureOrder(keys: string[], picture?: string): string[] {
  const swatch = (k: string) =>
    pictureKeyParts(k).block.startsWith(SWATCH_BLOCK);
  const swatches = keys.filter(swatch);
  if (picture && swatch(picture)) return swatches;
  const used = inUse(calibrations());
  const is = (k: string) => used.has(pictureKeyParts(k).fittedAt);
  const cards = keys.filter((k) => !swatch(k));
  const replaced = [...swatches, ...cards.filter((k) => !is(k))];
  return picture ? replaced : [...replaced, ...cards.filter(is)];
}

setPictureOrder(pictureOrder);
