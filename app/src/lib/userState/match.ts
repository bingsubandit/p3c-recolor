// The one matcher of calibrations to filaments (plan 4). A calibration belongs to a filament, not to the set it was
// made in: for a filament key the newest non-held fit made on the active printer's model counts as calibrated, else
// the newest fit on any printer counts as made elsewhere, else the filament is an estimate. Every reader (preview,
// trust chip, panel, landing, export) goes through here.
import type { CalibrationRecord, UserState } from './schema';

export type MatchState = 'calibrated' | 'elsewhere' | 'estimate';

export interface Candidate {
  fittedAt: string;
  /** catalogue model id of the printer the fit was made on */
  printerModel: string;
}

const time = (iso: string): number => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : -Infinity;
};

/**
 * Pick among the candidates of one filament. The newest on `printerModel` wins; with none, the newest anywhere. Ties go
 * to the earlier candidate, so a caller lists the active set's own fits first.
 */
export function matchFilament<T extends Candidate>(
  candidates: readonly T[],
  printerModel: string,
): { state: MatchState; pick?: T } {
  const newest = (xs: readonly T[]): T | undefined =>
    xs.reduce<T | undefined>(
      (best, x) => (!best || time(x.fittedAt) > time(best.fittedAt) ? x : best),
      undefined,
    );
  const here = newest(
    candidates.filter((c) => c.printerModel === printerModel),
  );
  if (here) return { state: 'calibrated', pick: here };
  const any = newest(candidates);
  return any ? { state: 'elsewhere', pick: any } : { state: 'estimate' };
}

export interface HeadMatch {
  /** filament key of the head; null = an empty head */
  key: string | null;
  state: MatchState;
  recordId?: string;
  fittedAt?: string;
  printerModel?: string;
}

/** Records that can calibrate `key` in the given family: not held, containing the key. */
export const recordsFor = (
  records: readonly CalibrationRecord[],
  key: string,
  family: 'v1' | 'v2' = 'v1',
): CalibrationRecord[] =>
  records.filter(
    (r) =>
      !r.held &&
      r.family === family &&
      r.filaments.some((f) => f.key === key && !f.asReference),
  );

/** The match of one filament key against the calibration records of a user state. */
export function matchKey(
  records: readonly CalibrationRecord[],
  key: string,
  printerModel: string,
  family: 'v1' | 'v2' = 'v1',
): HeadMatch {
  const m = matchFilament(recordsFor(records, key, family), printerModel);
  return {
    key,
    state: m.state,
    ...(m.pick
      ? {
          recordId: m.pick.id,
          fittedAt: m.pick.fittedAt,
          printerModel: m.pick.printerModel,
        }
      : {}),
  };
}

/** Per head of a loadout, and the summary line ("4 of 5 calibrated"). */
export function matchLoadout(
  state: UserState,
  loadoutId: string,
  printerModel: string,
  family: 'v1' | 'v2' = 'v1',
): { heads: HeadMatch[]; calibrated: number; total: number; summary: string } {
  const loadout = state.loadouts.find((l) => l.id === loadoutId);
  const heads: HeadMatch[] = (loadout?.heads ?? []).map((k) =>
    k === null
      ? { key: null, state: 'estimate' as const }
      : matchKey(state.calibrations, k, printerModel, family),
  );
  const used = heads.filter((h) => h.key !== null);
  const calibrated = used.filter((h) => h.state !== 'estimate').length;
  return {
    heads,
    calibrated,
    total: used.length,
    summary: `${calibrated} of ${used.length} calibrated`,
  };
}
