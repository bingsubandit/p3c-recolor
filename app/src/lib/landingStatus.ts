// The one status line of the landing page. It is built from the same per-filament status and trust state as the
// trust chip, so the two cannot disagree.
import { calibratedCount, type FilamentCal } from './filamentStatus';
import type { FilamentStatus } from './sets';
import { latestFit, type Trust } from './trust';

export interface LandingStatus {
  /** `calibrated`: every filament; `partial`: some; `estimate`: none, or a state the chip reports in its own words */
  kind: 'calibrated' | 'partial' | 'estimate';
  text: string;
  /** whether calibrating would add something */
  canCalibrate: boolean;
}

export function landingStatus(o: {
  printer: string;
  setName: string;
  cal: readonly FilamentCal[];
  statuses: FilamentStatus[];
  trust: Trust;
}): LandingStatus {
  const n = calibratedCount(o.cal);
  const total = o.cal.length;
  const head = `${o.printer} · ${o.setName}`;
  if (n === 0)
    return {
      kind: 'estimate',
      text: `${head} · colours are estimates, and you can print with them`,
      canCalibrate: true,
    };
  if (o.trust.kind === 'calibrated') {
    const date = latestFit(o.statuses);
    return {
      kind: 'calibrated',
      text: `${head} · calibrated${date ? ` ${date}` : ''}`,
      canCalibrate: false,
    };
  }
  if (n < total)
    return {
      kind: 'partial',
      text: `${head} · ${n} of ${total} filaments calibrated`,
      canCalibrate: true,
    };
  // every filament has a fit but the chip says more (another printer, an edited set, an estimate still running)
  return {
    kind: 'partial',
    text: `${head} · ${o.trust.label}`,
    canCalibrate: true,
  };
}
