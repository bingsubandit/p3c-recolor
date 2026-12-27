// Which pictures of calibration photos make room when storage is full: those of replaced calibrations, oldest
// first, then those in use (never for another picture). Registered with state/storage.ts on import.
import { setPictureOrder } from '../state/storage';
import { pictureKeyParts } from './photos';
import { calibrations } from './recordStore';

/** Fit times of the records that hold the fit in use of some filament, per printer and family. */
function inUse(): Set<string> {
  const { records, retired } = calibrations();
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
export function pictureOrder(keys: string[], forPicture: boolean): string[] {
  const used = inUse();
  const is = (k: string) => used.has(pictureKeyParts(k).fittedAt);
  const replaced = keys.filter((k) => !is(k));
  return forPicture ? replaced : [...replaced, ...keys.filter(is)];
}

setPictureOrder(pictureOrder);
