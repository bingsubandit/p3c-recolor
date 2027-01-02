// The crease of the tied albedo against the albedo solver itself.
import { describe, expect, it } from 'vitest';
import { DET_SETS, syntheticCard } from '../../../../tests/helpers/detFitSets';
import { fitSearchSettings } from '../calibrate';
import { engineModel, engineObs } from '../engine';
import { buildKernelInput } from '../v2/predict';
import type { ModelV2 } from '../v2/types';
import { tieAlbedo, tieCrease } from './albedo';
import { soloValue } from './rows';

const F = 0;
const C = 0;

/** reflectance of the pure wall at mu_t `mut` with its albedo tied to `target`, and that albedo */
function tied(m: ModelV2, mut: number, target: number) {
  m.filaments[F].mut[C] = mut;
  const { alb } = tieAlbedo(m, F, C, target);
  const { recipe, geom } = engineObs(m, [F], [1]);
  const { input } = buildKernelInput(m, recipe, geom, C, 1, 0);
  return { alb, value: soloValue(input, F, mut, alb) };
}

describe('crease of the tied albedo', () => {
  const { model } = syntheticCard('translucent');
  const x0 = Math.log(model.filaments[F].mut[C]);
  const [lo, hi] = [x0 - 3, x0 + 3];
  const uMax = fitSearchSettings().albedoUMax;

  // a target brighter than the mirror behind the wall, and one darker than it at albedo 0
  for (const [name, target, bound] of [
    ['bright', 0.8, 1 - Math.exp(-uMax)],
    ['dark', 0.01, 0],
  ] as const)
    it(`is where the solver leaves its bound, for a ${name} target`, () => {
      const m = engineModel(model);
      const b = tieCrease(m, F, C, target, lo, hi);
      expect(b).toBeGreaterThan(lo);
      expect(b).toBeLessThan(hi);
      const below = tied(m, Math.exp(b - 1e-4), target);
      expect(below.alb).toBeCloseTo(bound, 12);
      expect(Math.abs(below.value - target)).toBeGreaterThan(1e-8);
      const above = tied(m, Math.exp(b + 1e-4), target);
      expect(Math.abs(above.alb - bound)).toBeGreaterThan(1e-9);
      expect(above.value).toBeCloseTo(target, 7);
    });

  it('is nowhere when every mu_t reaches the target, and past all when none does', () => {
    const m = engineModel(model);
    const b = tieCrease(m, F, C, 0.8, lo, hi);
    expect(tieCrease(m, F, C, 0.8, b + 0.5, hi)).toBe(-Infinity);
    expect(tieCrease(m, F, C, 0.8, lo, b - 0.5)).toBe(Infinity);
  });
});

/**
 * A step against the direction smaller than this is the noise of adding-doubling at high mu_t (dips of about 5e-9 were
 * seen above mu_t 1800), not a second crossing: ten times the tolerance of the albedo's root.
 */
const MONOTONE_TOLERANCE = 1e-8;

describe('the limiting reflectances of the crease search', () => {
  const { muBox, albedoUMax } = fitSearchSettings();
  const STEPS = 100;

  // every filament of the five sets, the black and the white ones too
  for (const name of Object.keys(DET_SETS))
    it(
      `are monotone in mu_t over the search box, set ${name}`,
      { timeout: 60_000 },
      () => {
        const { model } = syntheticCard(name);
        const m = engineModel(model);
        model.filaments.forEach((filament, f) => {
          const { recipe, geom } = engineObs(m, [f], [1]);
          for (const c of [0, 1, 2]) {
            const { input } = buildKernelInput(m, recipe, geom, c, 1, 0);
            for (const alb of [0, 1 - Math.exp(-albedoUMax)]) {
              const values = Array.from({ length: STEPS + 1 }, (_, i) =>
                soloValue(
                  input,
                  f,
                  filament.mut[c] * muBox ** ((2 * i) / STEPS - 1),
                  alb,
                ),
              );
              const direction = Math.sign(values[STEPS] - values[0]);
              const against = values
                .slice(1)
                .map((v, i) => -direction * (v - values[i]));
              expect(
                Math.max(...against),
                `filament ${f} channel ${c} albedo ${alb}`,
              ).toBeLessThan(MONOTONE_TOLERANCE);
            }
          }
        });
      },
    );
});
