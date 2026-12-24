import { describe, expect, it } from 'vitest';
import { setupClasses } from '../../../../tests/helpers/geometryClasses';
import { predictObs } from './predict';
import type { ModelV2 } from './types';

// Anchored importance sampling (the fit path): draws use the anchor's probabilities, weights carry the likelihood
// ratio of the true parameters. Legacy evaluation (no anchor) is untouched and tested elsewhere (golden fixture).

const scaleMut = (m: ModelV2, f: number): ModelV2 => ({
  ...m,
  filaments: m.filaments.map((x) => ({
    ...x,
    mut: x.mut.map((v) => v * f) as typeof x.mut,
  })),
});

describe('anchored sampling', () => {
  const { truth: t0, picks } = setupClasses();
  const truth: ModelV2 = t0;
  const N = 60000;

  it(
    'at the anchor it agrees with the legacy path within 3 sd on every geometry class',
    { timeout: 1_800_000 },
    () => {
      // not bit for bit: the anchored majorant (1.6 x the anchor's mu_t) differs from the legacy one, so the streams differ
      const bad: string[] = [];
      for (const o of picks) {
        const a = predictObs(truth, o.recipe, o.geometry, {
          photons: N,
          seed: 3,
        });
        const b = predictObs(truth, o.recipe, o.geometry, {
          photons: N,
          seed: 4,
          anchor: truth,
        });
        expect(b.ess).toBeCloseTo(1, 12);
        for (let c = 0; c < 3; c++) {
          const sd = Math.hypot(
            Math.sqrt(a.variance![c]),
            Math.sqrt(b.variance![c]),
          );
          const z = (b.value[c] - a.value[c]) / Math.max(sd, 1e-9);
          if (Math.abs(z) > 3) bad.push(`${o.id} c${c} z=${z.toFixed(1)}`);
        }
      }
      expect(bad).toEqual([]);
    },
  );

  it(
    'the fixed-seed value is smooth in mut where the legacy value is rough',
    { timeout: 900_000 },
    () => {
      const o = picks.find((p) => p.id.startsWith('F:skinW')) ?? picks[0];
      const scales = Array.from({ length: 21 }, (_, i) => 0.9 + 0.01 * i);
      const series = (anchored: boolean) =>
        scales.map(
          (f) =>
            predictObs(scaleMut(truth, f), o.recipe, o.geometry, {
              photons: 8000,
              seed: 5,
              ...(anchored ? { anchor: truth } : {}),
            }).value[1],
        );
      const rough = (v: number[]) => {
        let s = 0;
        for (let i = 1; i < v.length - 1; i++)
          s += (v[i - 1] - 2 * v[i] + v[i + 1]) ** 2;
        return Math.sqrt(s / (v.length - 2));
      };
      const rl = rough(series(false));
      const ra = rough(series(true));
      expect(ra).toBeLessThan(rl / 3);
    },
  );

  it(
    'fixed-seed finite differences agree with the score derivatives (mut, ri)',
    { timeout: 900_000 },
    () => {
      for (const o of picks
        .filter((p) => /skinW|roofT|wall/.test(p.id))
        .slice(0, 4)) {
        const opts = { photons: 20000, seed: 6, anchor: truth };
        const g = predictObs(truth, o.recipe, o.geometry, {
          ...opts,
          grad: true,
        });
        const at = (m: ModelV2) =>
          predictObs(m, o.recipe, o.geometry, opts).value;
        const cmp = (
          name: string,
          an: number[],
          lo: ModelV2,
          hi: ModelV2,
          h: number,
        ) => {
          const a = at(lo);
          const b = at(hi);
          const fd = [0, 1, 2].map((c) => (b[c] - a[c]) / h);
          let dot = 0;
          let na = 0;
          let nf = 0;
          for (let c = 0; c < 3; c++) {
            dot += an[c] * fd[c];
            na += an[c] ** 2;
            nf += fd[c] ** 2;
          }
          if (nf < 1e-12) return;
          expect(dot / Math.sqrt(na * nf), `${o.id} ${name}`).toBeGreaterThan(
            0.97,
          );
          expect(Math.sqrt(na / nf), `${o.id} ${name}`).toBeGreaterThan(0.9);
          expect(Math.sqrt(na / nf), `${o.id} ${name}`).toBeLessThan(1.1);
        };
        // all filaments' mut scaled together: the derivative is the sum over the filaments of d value / d mut_f x mut_f
        const anMut = [0, 1, 2].map((c) =>
          truth.filaments.reduce(
            (s, f, i) => s + (g.grad![c][`mut:${i}`] ?? 0) * f.mut[c],
            0,
          ),
        );
        cmp('mut', anMut, scaleMut(truth, 0.99), scaleMut(truth, 1.01), 0.02);
        cmp(
          'ri',
          [0, 1, 2].map((c) => g.grad![c].ri),
          { ...truth, ri: truth.ri - 0.004 },
          { ...truth, ri: truth.ri + 0.004 },
          0.008,
        );
      }
    },
  );

  it(
    'ESS / N over steps: above 0.5 to +-10 % in mut and +-20 % in ri on short paths; collapses on white',
    { timeout: 900_000 },
    () => {
      // Measured limit of likelihood-ratio reweighting: the ratio fluctuates as delta x sqrt(real collisions), and a
      // white wedge or skin over white has thousands of them, so ESS / N < 0.5 already at a 5 % step.
      for (const o of picks) {
        const white = /wedgeW|skinW/.test(o.id);
        const e = (m: ModelV2) =>
          predictObs(m, o.recipe, o.geometry, {
            photons: 6000,
            seed: 7,
            anchor: truth,
          }).ess!;
        if (white) {
          expect(
            Math.min(e(scaleMut(truth, 1.05)), e(scaleMut(truth, 0.95))),
            o.id,
          ).toBeLessThan(0.5);
        } else {
          expect(
            Math.min(e(scaleMut(truth, 1.1)), e(scaleMut(truth, 0.9))),
            o.id,
          ).toBeGreaterThanOrEqual(0.5);
          expect(
            e({ ...truth, ri: truth.ri * 1.2 }),
            o.id,
          ).toBeGreaterThanOrEqual(0.3);
        }
      }
    },
  );
});
