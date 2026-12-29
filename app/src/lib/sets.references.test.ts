// A calibration with references through the set (sets.ts): what is stored, what the set's model and status take, and
// that the stored table does not turn a reference into a fit at the next start.
import { afterEach, describe, expect, it } from 'vitest';
import * as Cal from './calibration/store';
import { withLegacy } from './calibration/recordStore';
import { calibrations } from './calibration/recordStore';
import { filamentCalStates } from './filamentStatus';
import type { FilamentSet } from './filaments';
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

// A calibration belongs to its filament and stays until that filament is forgotten: two sets that differ in the white
// only, each calibrated with black and white read as references, then forgotten from in the second.
describe('references across sets that share the colours', () => {
  const calibrate = (at: string) => {
    const model = Cal.currentModel();
    return Sets.recordFit(
      model,
      [0, 1, 2],
      undefined,
      undefined,
      { fittedAt: at },
      undefined,
      undefined,
      [3, 4],
    );
  };
  const states = () =>
    filamentCalStates(Sets.calibrationStatus()).map((s) => s.state);
  const OWN = [
    'calibrated',
    'calibrated',
    'calibrated',
    'reference',
    'reference',
  ];
  const NONE = 'uncalibrated';
  /** the states of the starter set and of the second set, also after a reload */
  const both = async (b: string) => {
    const read = async () => {
      await Sets.selectSet(starter);
      const a = states();
      await Sets.selectSet(b);
      return [a, states()];
    };
    const now = await read();
    await Sets.resetSetupForTests();
    await Sets.restoreSetup();
    expect(await read()).toEqual(now);
    return now;
  };
  let starter = '';
  const twoSets = async () => {
    await Sets.resetSetupForTests();
    starter = Sets.activeSet().id;
    await calibrate('2026-12-10T12:00:00.000Z');
    const b: FilamentSet = {
      id: 'second',
      name: 'second',
      filaments: Sets.activeSet().filaments.map((f, i) =>
        i === 4
          ? {
              brand: 'Synthetic',
              name: 'Other White',
              hex: '#f0f0f0',
              td: 5,
              slot: 5,
            }
          : f,
      ),
    };
    await Sets.saveSet(b);
    await Sets.selectSet(b.id);
    await calibrate('2026-12-11T12:00:00.000Z');
    return b.id;
  };

  it('the starter keeps its white when the second set is calibrated', async () => {
    const b = await twoSets();
    expect(await both(b)).toEqual([OWN, OWN]);
  });

  it('forgetting the second set’s filaments leaves the starter’s white, and undo brings all back', async () => {
    const b = await twoSets();
    const entries = await Sets.forgetCalibration(...Sets.activeSet().filaments);
    expect(await both(b)).toEqual([
      [NONE, NONE, NONE, NONE, 'reference'],
      [NONE, NONE, NONE, NONE, NONE],
    ]);
    await Sets.undoForget(entries);
    expect(await both(b)).toEqual([OWN, OWN]);
  });

  it('forgetting the white itself removes it everywhere', async () => {
    const b = await twoSets();
    await Sets.selectSet(starter);
    const white = Sets.activeSet().filaments[4];
    const entries = await Sets.forgetCalibration(white);
    const without = [...OWN.slice(0, 4), NONE];
    expect(await both(b)).toEqual([without, OWN]);
    await Sets.undoForget(entries);
    expect(await both(b)).toEqual([OWN, OWN]);
  });
});
