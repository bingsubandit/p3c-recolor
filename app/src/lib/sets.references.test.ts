// A calibration with references through the set (sets.ts): what is stored, what the set's model and status take, and
// that the stored table does not turn a reference into a fit at the next start.
import { afterEach, describe, expect, it } from 'vitest';
import * as Cal from './calibration/store';
import { withLegacy } from './calibration/recordStore';
import { calibrations } from './calibration/recordStore';
import { filamentCalStates } from './filamentStatus';
import * as Sets from './sets';
import { readLegacyTexts } from './userState/store';
import { installMemStorage } from '../../tests/helpers/memStorage';

const mem = installMemStorage();
afterEach(async () => {
  mem.clear();
  await Sets.resetSetupForTests();
});

describe('a fit with references', () => {
  it('marks black and white, and the set takes them with its colours', async () => {
    const model = Cal.currentModel();
    model.filaments = model.filaments.map((f, i) => ({
      ...f,
      alb: [0.1 * (i + 1), 0.2, 0.3],
    }));
    await Sets.recordFit(
      model,
      [0, 1, 2],
      undefined,
      undefined,
      { fittedAt: '2026-12-10T12:00:00.000Z' },
      undefined,
      undefined,
      [3, 4],
    );
    const [record] = calibrations().records;
    expect(record.filaments.map((f) => !!f.asReference)).toEqual([
      false,
      false,
      false,
      true,
      true,
    ]);
    const status = Sets.calibrationStatus();
    expect(status.map((s) => !!s.reference)).toEqual([
      false,
      false,
      false,
      true,
      true,
    ]);
    expect(filamentCalStates(status).map((s) => s.state)).toEqual([
      'calibrated',
      'calibrated',
      'calibrated',
      'reference',
      'reference',
    ]);
    expect(Sets.composeModel(Sets.activeSet()).filaments[3].alb).toEqual(
      model.filaments[3].alb,
    );
    expect(Sets.calibratedKeys()).toHaveLength(3);
    const black = Sets.activeSet().filaments[3];
    expect(Sets.filamentHistory(black)).toEqual([]);

    // the table of the run holds all five; the next start takes it in without a fit of black or white
    await Cal.applyCalibration(
      {
        model,
        table: { ...Cal.currentTable(), uncalibrated: false },
        meta: {
          identity: Sets.setIdentity(),
          printer: 'bambu-p3c',
          fittedAt: '2026-12-10T12:00:00.000Z',
          before: 1,
          after: 1,
          nObservations: 16,
        },
      },
      true,
    );
    await Sets.keepActiveTable();
    const after = withLegacy(await readLegacyTexts()).store;
    expect(
      after.records.flatMap((r) =>
        r.filaments.filter((f) => !f.asReference).map((f) => f.key),
      ),
    ).toHaveLength(3);
  });
});
