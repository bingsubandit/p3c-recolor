import { TABLE_VERSION } from './optimizer';
import { PREDICTION_CONFIG_SHA } from './predictionConfigId';
import { SESSION_VERSION } from './state/session';

/**
 * What this build offers, as code constants. `scripts/write_manifest.ts` copies them into
 * `dist/manifest.json`; nothing here is typed again anywhere else. Add a route here when it lands.
 */
export const ROUTES = {
  /** Colour estimate from hex and TD, no photo (the generic table). */
  estimate: true,
  /** Estimate refitted from a calibration card photo. */
  calibrated: true,
} as const;

export function enabledRoutes(): string[] {
  return Object.entries(ROUTES)
    .filter(([, on]) => on)
    .map(([name]) => name)
    .sort();
}

/** Versions of the data and formats a cached or saved result depends on. */
export function configVersions(): Record<string, string | number> {
  return {
    colourTable: TABLE_VERSION,
    sessionFormat: SESSION_VERSION,
    predictionConfig: PREDICTION_CONFIG_SHA,
  };
}
