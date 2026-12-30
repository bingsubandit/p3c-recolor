// The see-through test's forward model and plate layout (the photo rehearsal is s3cPlateRehearsal.test.ts).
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
import {
  boardPlate,
  boxMesh,
  maskPlate,
  type Mesh,
} from '../../src/lib/benchmark/s3cPlateMesh';
import { adValue } from '../../src/lib/lightmodel/v2/ad';
import { runKernel } from '../../src/lib/lightmodel/v2/kernel';
import type { RGB } from '../../src/lib/color';
import { whiteUncertainty } from '../../src/lib/benchmark/s3cScore';
import type { PlateMeasurements } from '../../src/lib/calibration/s3c/s3cPlateReadout';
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

/** Volume of a mesh that is closed and outward wound: every edge used once in each direction. */
function closedVolume(m: Mesh): number {
  const edges = new Set<string>();
  let v = 0;
  for (const t of m.t) {
    for (let i = 0; i < 3; i++) {
      const e = `${t[i]},${t[(i + 1) % 3]}`;
      expect(edges.has(e)).toBe(false);
      edges.add(e);
    }
    const [a, b, c] = t.map((i) => m.v[i]);
    v +=
      (a[0] * (b[1] * c[2] - b[2] * c[1]) -
        a[1] * (b[0] * c[2] - b[2] * c[0]) +
        a[2] * (b[0] * c[1] - b[1] * c[0])) /
      6;
  }
  for (const e of edges)
    expect(edges.has(e.split(',').reverse().join(','))).toBe(true);
  return v;
}

describe('see-through plate meshes', () => {
  it('boards and mask are closed, and body plus inlay fill the plate without overlap', () => {
    for (const [plate, t] of [
      [boardPlate(1, 0.8), 0.8],
      [boardPlate(7, 1.2), 1.2],
    ] as const)
      expect(closedVolume(plate.body) + closedVolume(plate.inlay)).toBeCloseTo(
        100 * 60 * t,
        6,
      );
    const mask = maskPlate(0.8);
    expect(closedVolume(mask.body) + closedVolume(mask.inlay)).toBeCloseTo(
      (112 * 84 - 12 * 12 * 12) * 0.8,
      6,
    );
    expect(closedVolume(boxMesh(20, 20, 0.2, 2.2))).toBeCloseTo(800, 6);
  });
});

describe('white uncertainty from the grey card', () => {
  const of = (v: [number, number, number]) =>
    whiteUncertainty({ greyWhite: [v] } as PlateMeasurements, 0.85)!;

  it('keeps the gloss term when the card agrees exactly', () => {
    for (const u of of([0.85, 0.85, 0.85])) expect(u).toBeCloseTo(0.024, 12);
  });

  it('adds a wrong level in quadrature, per channel', () => {
    const v: [number, number, number] = [0.88, 0.85, 0.79];
    of(v).forEach((u, c) =>
      expect(u).toBeCloseTo(Math.sqrt((v[c] - 0.85) ** 2 / 3 + 0.024 ** 2), 12),
    );
  });
});
