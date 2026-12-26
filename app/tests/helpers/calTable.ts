import * as Cal from '../../src/lib/calibration/store';
import * as Sets from '../../src/lib/sets';

/** What a calibration does after `recordFit`: a table for the fits, without which the set does not show as calibrated. */
export const applyTableOfFits = () =>
  Cal.applyCalibration({
    model: Sets.composeModel(Sets.activeSet()),
    table: Cal.currentTable(),
    meta: {
      fittedAt: new Date().toISOString(),
      identity: Sets.setIdentity(),
      // as runCalibration stamps it: the next load must not take the estimated filaments for fitted ones
      ...(Sets.calibrationStatus().every((f) => f.calibrated)
        ? {}
        : { partial: true, calibratedKeys: Sets.calibratedKeys() }),
    },
  });
