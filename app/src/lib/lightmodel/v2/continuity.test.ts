import { appendFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../../../../tests/helpers/simObsV3';
import { predictObs } from './predict';
import type { ModelV2, ObsGeometry } from './types';

// Continuity of the interface-plane path at R -> 0: with a vanishing reflectance the cut path (flights stopped at
// planes, region ends and the K|W split) must give the legacy value on every geometry class, because it only adds
// stops that are exact by memorylessness. A discrepancy is a bug in the cut logic.

const backingClass = (g: ObsGeometry): string => {
  const kinds: string[] = [];
  const walk = (b: unknown): void => {
    if (!b || typeof b !== 'object') return;
    const o = b as Record<string, unknown>;
    if ('zSplit' in o) {
      kinds.push('zsplit');
      walk(o.below);
      walk(o.above);
      return;
    }
    kinds.push(String(o.kind));
    walk(o.then);
  };
  walk(g.backing);
  if (g.window && 'xEdge' in g.window) kinds.push('xedge');
  return [...new Set(kinds)].join('+');
};

const setup = () => {
  const prior = priorModel();
  const truth: ModelV2 = {
    ...anchorWhite(drawTruth(prior, 8), 4, 6000),
    deposit: 0.02,
  };
  const sim = simulateObs({
    truth,
    units: [10, 12, 3, 2, 1, 0],
    groups: [0, 3],
    photons: 1000,
    noise: 0.003,
  });
  const seen = new Set<string>();
  const picks = sim.obs.filter((o) => {
    const key = `${o.geometry.mode}${o.geometry.theta}|${backingClass(o.geometry)}|${o.recipe.comps.length > 1 ? 'mix' : 'solo'}|${o.feature}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { truth, picks };
};

describe('plane path is continuous with the legacy path at R -> 0', () => {
  const { truth, picks } = setup();
  const N = 60000;
  for (const [name, patch] of [
    ['rLayer', { rLayer: 1e-9 }],
    ['rLoop', { rLoop: 1e-9 }],
  ] as const)
    it(
      `R_${name} = 1e-9 equals legacy within 3 sd on every geometry class`,
      { timeout: 1_800_000 },
      () => {
        const bad: string[] = [];
        const all: string[] = [];
        for (const o of picks) {
          const a = predictObs(truth, o.recipe, o.geometry, {
            photons: N,
            seed: 3,
          });
          const b = predictObs({ ...truth, ...patch }, o.recipe, o.geometry, {
            photons: N,
            seed: 4,
          });
          for (let c = 0; c < 3; c++) {
            const sd = Math.hypot(
              Math.sqrt(a.variance![c]),
              Math.sqrt(b.variance![c]),
            );
            const z = (b.value[c] - a.value[c]) / Math.max(sd, 1e-9);
            all.push(`${o.id} c${c} z=${z.toFixed(1)}`);
            if (Math.abs(z) > 3)
              bad.push(`${o.id} ${o.feature} c${c} z=${z.toFixed(1)}`);
          }
        }
        if (process.env.CONT_LOG)
          writeFileSync(process.env.CONT_LOG + name, all.join('\n'));
        expect(bad).toEqual([]);
      },
    );
});

describe('response to R is smooth and sampling at the true R does not inflate the variance', () => {
  const { truth, picks } = setup();
  const N = 60000;
  const white = picks.filter(
    (o) =>
      o.id.startsWith('T:wedgeW') ||
      o.id.startsWith('F:skinW') ||
      o.id.startsWith('T:roofT'),
  );
  it(
    'R = 0, 1e-3, 1e-2: the value moves smoothly (no jump at R -> 0)',
    { timeout: 1_800_000 },
    () => {
      for (const o of white) {
        const v = [0, 1e-3, 1e-2].map((R) =>
          predictObs(
            R === 0 ? truth : { ...truth, rLayer: R, rLoop: R },
            o.recipe,
            o.geometry,
            { photons: N, seed: 3 },
          ),
        );
        for (let c = 0; c < 3; c++) {
          const sd = Math.hypot(
            Math.sqrt(v[0].variance![c]),
            Math.sqrt(v[1].variance![c]),
          );
          // 1e-3 of reflectance per crossing cannot move the value by more than the noise plus 1 % of it
          expect(
            Math.abs(v[1].value[c] - v[0].value[c]),
            `${o.id} c${c}`,
          ).toBeLessThan(4 * sd + 0.01 * v[0].value[c]);
          expect(Math.abs(v[2].value[c] - v[1].value[c])).toBeLessThan(
            0.1 * v[0].value[c] + 4 * sd,
          );
        }
      }
    },
  );
  for (const R of [0.005, 0.25])
    it(
      `R = ${R} with derivatives: values in (0, 1) and relative variance within 2x of legacy`,
      { timeout: 1_800_000 },
      () => {
        for (const o of white) {
          const a = predictObs(truth, o.recipe, o.geometry, {
            photons: N,
            seed: 3,
          });
          const b = predictObs(
            { ...truth, rLayer: R, rLoop: R },
            o.recipe,
            o.geometry,
            {
              photons: N,
              seed: 4,
              grad: true,
              general: { rLayer: true, rLoop: true },
            },
          );
          if (process.env.CONT_LOG)
            appendFileSync(
              process.env.CONT_LOG + 'var',
              `${R} ${o.id} ${[0, 1, 2].map((c) => (b.variance![c] / a.variance![c]).toFixed(2))} vals ${b.value.map((v) => v.toFixed(3))}\n`,
            );
          for (let c = 0; c < 3; c++) {
            expect(b.value[c], `${o.id} c${c} value`).toBeGreaterThan(0);
            expect(b.value[c], `${o.id} c${c} value`).toBeLessThan(1);
            // relative variance (variance / value^2): R = 0.25 legitimately triples a dim red value, which scales the
            // absolute variance with it; what must not happen is weights that grow with the number of crossings
            const rel = (p: typeof a) => p.variance![c] / p.value[c] ** 2;
            expect(rel(b), `${o.id} c${c} relative variance`).toBeLessThan(
              2 * rel(a),
            );
          }
        }
      },
    );
});
