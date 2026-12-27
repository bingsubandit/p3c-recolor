// Whether the setup in this browser is the one last saved to a file.
import { hash53 } from '../calibration/card';
import { KEYS, lsReadJSON, lsWriteJSON } from '../state/storage';
import type { UserState } from './schema';
import { buildUserStateFromLegacy } from './store';

export interface FileMark {
  at: string;
  hash: string;
}

/**
 * A fingerprint of what a setup file would hold. Left out: when it was written, what is selected, derived head counts
 * and the baked tables (a cache of the fits).
 */
export function setupFingerprint(state: UserState): string {
  const {
    savedAt: _at,
    appBuild: _build,
    active: _active,
    prefs: _prefs,
    // follow the readings, which are compared
    pictures: _pictures,
    // follow the corrections, which are compared
    swatchReadings: _swatches,
    printers,
    loadouts,
    calibrations,
    ...rest
  } = state;
  return hash53(
    JSON.stringify({
      ...rest,
      printers: printers.map(({ heads: _h, ...p }) => p),
      loadouts: loadouts.map(({ printerId: _p, ...l }) => l),
      calibrations: calibrations.map(({ legacyTable: _t, ...c }) => c),
    }),
  );
}

export const currentFingerprint = async (): Promise<string> =>
  setupFingerprint((await buildUserStateFromLegacy()).state);

const listeners = new Set<() => void>();
let version = 0;
export const getVersion = (): number => version;
export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function savedMark(): FileMark | null {
  const m = lsReadJSON(KEYS.savedFile) as Partial<FileMark> | null;
  return typeof m?.at === 'string' && typeof m.hash === 'string'
    ? (m as FileMark)
    : null;
}

/** The stored mark was replaced from outside. */
export function changed(): void {
  version++;
  for (const l of listeners) l();
}

/** A file holding `state` was saved. */
export function markSaved(state: UserState, now = new Date()): void {
  lsWriteJSON(KEYS.savedFile, {
    at: now.toISOString(),
    hash: setupFingerprint(state),
  } satisfies FileMark);
  changed();
}

/** "20 Dec", with the year once it is not this one. */
export function shortDate(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

export function fileLine(mark: FileMark | null, fingerprint: string): string {
  if (!mark) return 'Not saved to a file';
  return mark.hash === fingerprint
    ? `Saved ${shortDate(mark.at)}`
    : `Changed since ${shortDate(mark.at)}`;
}
