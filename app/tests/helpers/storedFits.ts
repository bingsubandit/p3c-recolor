// Fits put straight into the calibration store, as a calibration of today records them.
import {
  addFits,
  type CalibrationStore,
  type Fit,
  type FitMeta,
} from '../../src/lib/calibration/records';
import { updateStore } from '../../src/lib/calibration/recordStore';
import {
  filamentKey,
  identityOfLegacy,
} from '../../src/lib/userState/identity';
import type { SetFilament } from '../../src/lib/filaments';
import type { FilamentOptics } from '../../src/lib/userState/schema';

export const fitsFrom = (
  meta: Partial<FitMeta> & { fittedAt: string },
  optics: readonly FilamentOptics[],
): Fit[] =>
  optics.map((o) => ({
    meta: {
      family: 'v1',
      printerModel: 'bambu-p3c',
      source: 'calibration',
      ...meta,
    } as FitMeta,
    optics: o,
    retired: false,
    group: meta.fittedAt,
    own: !!meta.shared,
  }));

/** A calibration of these filaments, all with the same optics. */
export const seedFits = (
  filaments: readonly SetFilament[],
  meta: Partial<FitMeta> & { fittedAt: string },
  optics: Pick<FilamentOptics, 'mut' | 'alb'> = {
    mut: [1, 1, 1],
    alb: [0.5, 0.5, 0.5],
  },
): boolean =>
  updateStore((s: CalibrationStore) =>
    addFits(
      s,
      fitsFrom(
        meta,
        filaments.map((f) => ({
          key: filamentKey(identityOfLegacy(f)),
          ...optics,
        })),
      ),
    ),
  );
