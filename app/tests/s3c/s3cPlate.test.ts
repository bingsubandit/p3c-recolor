// The see-through test's forward model and plate layout (the photo rehearsal is s3cPlateRehearsal.slow.test.ts).
import { describe, expect, it } from 'vitest';
import {
  defaultRig,
  kernelInput,
  materialsOf,
  predictPiece,
  reflected,
  valueAt,
  type Params,
} from '../../src/lib/benchmark/s3cModel';
import {
  PIECES,
  WINDOWS,
  boardPlacement,
} from '../../src/lib/benchmark/s3cPlate';
import { adValue } from '../../src/lib/lightmodel/v2/ad';
import { runKernel } from '../../src/lib/lightmodel/v2/kernel';
import type { RGB } from '../../src/lib/color';
import { estimate } from '../../sims/lib/s3cPlateSteps';

const e = estimate();
const TRUE: Params = { muaClear: 0.04, musClear: 0.45, tint: 1.3 };
const RD: RGB = [0.72, 0.7, 0.66];
const opaque = { cyan: e.today.cyan, white: e.today.white };

describe('see-through forward model', () => {
  const m = materialsOf(TRUE, e.hex, opaque);
  // the Monte Carlo kernel takes one 0.2 mm layer as the stack (repeated downwards), so it is compared on a mixture
  // without the Clear base; adding-doubling takes any stack, and on the unrolled one gives the same value
  it('adding-doubling agrees with the Monte Carlo kernel on a mixture over white, and on the unrolled stack', () => {
    for (const form of ['S0', 'S1'] as const) {
      const rig = defaultRig(form, e.ri);
      const paper = { kind: 'lambert' as const, r: rig.rW };
      const full = kernelInput(
        m,
        PIECES[8],
        form === 'S1' ? { kind: 'air', then: paper } : paper,
        false,
        rig,
        1,
      );
      const layer = {
        ...full,
        geometry: { ...full.geometry, depth: 2 },
        stack: {
          mat: full.stack.mat.slice(1, 3),
          zend: Float64Array.of(0.08, 0.2),
        },
      };
      const unrolled = {
        ...layer,
        stack: {
          mat: full.stack.mat.slice(1),
          zend: full.stack.zend.slice(1).map((z) => z - 0.2),
        },
      };
      expect(adValue(unrolled).value).toBeCloseTo(adValue(layer).value, 6);
      const mc = runKernel({ ...layer, photons: 100_000, seed: 3 });
      const sd = Math.sqrt(mc.variance ?? 0);
      expect(Math.abs(adValue(layer).value - mc.value)).toBeLessThan(
        4 * sd + 0.002,
      );
      // the base is in: more Clear under the same mixture reflects differently
      expect(adValue(full).value).not.toBeCloseTo(adValue(layer).value, 3);
    }
  }, 120_000);

  it('a mixture darkens with its share of colour and each tile sits once on each board', () => {
    const rig = defaultRig('S1', e.ri);
    expect(reflected(m, PIECES[8], 'W', rig)[0]).toBeLessThan(
      reflected(m, PIECES[7], 'W', rig)[0],
    );
    expect(valueAt(predictPiece(m, PIECES[0], rig), 'T', RD)[0]).toBeLessThan(
      1,
    );
    const both = [...boardPlacement('A'), ...boardPlacement('B')];
    for (const p of PIECES)
      expect(
        both
          .filter((x) => x.tile === p.n)
          .map((x) => x.board)
          .sort(),
      ).toEqual(['K', 'W']);
    for (const layout of ['A', 'B'] as const) {
      const spots = boardPlacement(layout).map((x) => `${x.board}${x.place}`);
      expect(new Set(spots).size).toBe(spots.length);
    }
    expect(WINDOWS).toHaveLength(12);
  });
});
