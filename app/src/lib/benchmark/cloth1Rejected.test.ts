import { describe, expect, it, vi } from 'vitest';
import {
  clothPhotos,
  decodePng,
  registryText,
} from '../../../tests/helpers/cloth1';
import { buildCloth1 } from './cloth1';
import type * as Intake from './intake';

// the frozen intake, with one cell of each reading turned into one the frozen guards cannot read and one that was
// not normalised by the card's own strips
vi.mock('./intake', async (importOriginal) => {
  const real = await importOriginal<typeof Intake>();
  return {
    ...real,
    intakePhoto: (...a: Parameters<typeof real.intakePhoto>) => {
      const r = real.intakePhoto(...a);
      const [first, second, ...rest] = r.cells;
      return {
        ...r,
        cells: [{ ...second, norm: 'paper' }, ...rest],
        unreadable: [
          { regionId: first.regionId, planIndex: 0, reason: 'clipped' },
        ],
      };
    },
  };
});

describe('cells of cloth1 that do not count', () => {
  const o = { registryText: registryText(), decode: decodePng };

  it('lists the unreadable cell and the cell without the own strips, and the set does not count', () => {
    const c = buildCloth1(clothPhotos(1), o);
    expect(c.photos[0].rejected.map((r) => r.reason)).toEqual([
      'clipped',
      'not normalised by its own strips (paper)',
    ]);
    expect(c.cells).toHaveLength(14);
    expect(c.counts).toBe(false);
  }, 300_000);

  it('refuses a photo listed twice', () => {
    const [p] = clothPhotos(1);
    expect(() => buildCloth1([p, p], o)).toThrow(/twice/);
  }, 300_000);
});
