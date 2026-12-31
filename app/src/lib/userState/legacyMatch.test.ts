// Stored data from before filament keys had no hex still matches, and predicts exactly what it did.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { filamentId, type Library } from '../calibration/library';
import { PRESETS, modelFromSet, type FilamentSet } from '../filaments';
import { migrateStored } from '../calibration/recordStore';
import * as Sets from '../sets';
import { KEYS } from '../state/storage';
import { migrateLegacy } from './migrate';
import { installMemStorage } from '../../../tests/helpers/memStorage';

const mem = installMemStorage({ enumerable: true });
beforeEach(() => mem.clear());
afterEach(async () => {
  await Sets.resetSetupForTests();
});

const cmy = (): FilamentSet =>
  JSON.parse(
    JSON.stringify({ ...PRESETS.find((p) => p.id === 'cmy')!, id: 'old-cmy' }),
  );

describe('a library written before filament keys had no hex', () => {
  /** per-set fits keyed the old ways: brand|name|hex|TD, an explicit id, and a hex that has since been corrected */
  const legacyLibrary = (set: FilamentSet): Library => {
    const [a, b, c] = set.filaments;
    const entry = (
      key: string,
      f: (typeof set.filaments)[number],
      k: number,
      hex = f.hex,
    ) => ({
      id: key,
      ...(f.brand ? { brand: f.brand } : {}),
      name: f.name,
      hex,
      ...(f.td !== undefined ? { td: f.td } : {}),
      optics: {
        mut: [k, k + 1, k + 2] as [number, number, number],
        alb: [0.4, 0.5, 0.6] as [number, number, number],
      },
      fittedAt: '2026-12-02T00:00:00.000Z',
      source: 'calibration' as const,
      setId: set.id,
    });
    return {
      version: 2,
      entries: {},
      perSet: true,
      sets: {
        [set.id]: {
          version: 2,
          entries: {
            [filamentId(a)]: entry(filamentId(a), a, 3),
            // a stamped id from an earlier fit
            'id:stamped-b': entry('id:stamped-b', b, 4),
            // a hex that was corrected after the fit
            [filamentId({ ...c, hex: '#123456' })]: entry(
              filamentId({ ...c, hex: '#123456' }),
              c,
              5,
              '#123456',
            ),
          },
          shared: {
            rback: 0.2,
            ri: 1.4,
            layer: 0.2,
            depth: 3,
            fittedAt: '2026-12-02T00:00:00.000Z',
          },
        },
      },
    };
  };

  it('is found filament by filament, and the composed model is the one the same optics give directly', async () => {
    const set = cmy();
    set.filaments[1] = { ...set.filaments[1], id: 'stamped-b' };
    mem.set(KEYS.library, JSON.stringify(legacyLibrary(set)));
    await Sets.saveSet(set);
    await migrateStored();
    expect(Sets.calibrationStatus().every((f) => f.calibrated)).toBe(true);
    const expected = modelFromSet(
      {
        ...set,
        filaments: set.filaments.map((f, i) => ({
          ...f,
          optics: {
            mut: [3 + i, 4 + i, 5 + i] as [number, number, number],
            alb: [0.4, 0.5, 0.6] as [number, number, number],
          },
        })),
      },
      {
        bases: [undefined, undefined, undefined],
        shared: { rback: 0.2, ri: 1.4, layer: 0.2, depth: 3 } as never,
      },
    );
    // optics of slot i were written as mut [k, k+1, k+2] with k = 3, 4, 5
    expected.filaments.forEach((f, i) => {
      f.mut = [3 + i, 4 + i, 5 + i];
    });
    expect(JSON.stringify(Sets.composeModel(Sets.activeSet()))).toBe(
      JSON.stringify(expected),
    );
  }, 60_000);

  it('migrates into one record per fit time with the filament keys, never the hex', () => {
    const set = cmy();
    const m = migrateLegacy(
      {
        [KEYS.setup]: JSON.stringify({ printers: [], sets: [set] }),
        [KEYS.library]: JSON.stringify(legacyLibrary(set)),
      },
      '2026-12-21T00:00:00.000Z',
    );
    const rec = m.state.calibrations.find((c) => c.setId === 'old-cmy')!;
    expect(rec.filaments.map((f) => f.key)).toHaveLength(3);
    expect(rec.filaments.every((f) => !/#|\d{6}/.test(f.key))).toBe(true);
  });
});
