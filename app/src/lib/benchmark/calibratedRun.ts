// The calibrated arm (stage 1 step 9, run on Actions) as the scorecard reads it: a committed run directory with its
// manifest and repeatability file, reduced to what the report shows. Descriptive only: the card cells are fit data of
// that arm, so nothing here is a prediction error.
import { sha256Hex } from './registrationCache';
import { summarize } from './calibratedArm';

export interface CalibratedRunInput {
  /** repo-relative directory of the run */
  dir: string;
  commit: string | null;
  status: string;
  /** sha256 of the run's manifest.json bytes */
  manifestSha256: string;
  photonLevels: number[];
  runs: { total: number; ok: number };
  /** wall time of fit + bake per run, milliseconds */
  fitMs: { n: number; median: number; max: number };
  /** the fit search the runs record, or null when the run predates the field */
  fitSearch: string | null;
  /** the predict route the runs record (api), or null when the run predates step 12 */
  predictApi: string | null;
  predictions: { set: string; photons: number; sha256: string }[];
  /** repeatability groups (delta E00 between calibrations, per recipe): n, median, p90, max */
  repeatability: {
    group: string;
    comparison: string;
    n: number;
    median: number;
    p90: number;
    max: number;
  }[];
}

interface RunRow {
  set: string;
  photons: number;
  status: string;
  predictionsSha256?: string;
  msFitAndBake?: number;
  predict?: { api?: string | null };
  fitSearch?: string | null;
}

/** Reduce a calibrated run (its manifest text and repeatability text) to the report input. */
export function calibratedRunInput(
  dir: string,
  manifestText: string,
  repeatabilityText: string,
  runRows: RunRow[] = [],
): CalibratedRunInput {
  const m = JSON.parse(manifestText) as {
    commit?: string | null;
    status: string;
    photonLevels: number[];
    runs: RunRow[];
    fitSearch?: string | null;
  };
  const rep = JSON.parse(repeatabilityText) as Record<string, number[]>;
  const ok = m.runs.filter((r) => r.status === 'ok');
  const fit = summarize(ok.map((r) => r.msFitAndBake ?? 0));
  const detail = [...m.runs, ...runRows];
  return {
    dir,
    commit: m.commit ?? null,
    status: m.status,
    manifestSha256: sha256Hex(manifestText),
    photonLevels: m.photonLevels,
    runs: { total: m.runs.length, ok: ok.length },
    fitMs: { n: fit.n, median: fit.median, max: fit.max },
    fitSearch:
      m.fitSearch ?? detail.find((r) => r.fitSearch)?.fitSearch ?? null,
    predictApi: detail.find((r) => r.predict?.api)?.predict?.api ?? null,
    predictions: ok.map((r) => ({
      set: r.set,
      photons: r.photons,
      sha256: r.predictionsSha256 ?? '',
    })),
    repeatability: Object.entries(rep)
      .filter(([k]) => k.startsWith('independent'))
      .map(([k, v]) => {
        const [group, comparison] = k.split(' | ');
        const s = summarize(v);
        return {
          group,
          comparison,
          n: s.n,
          median: s.median,
          p90: s.p90,
          max: s.max,
        };
      }),
  };
}
