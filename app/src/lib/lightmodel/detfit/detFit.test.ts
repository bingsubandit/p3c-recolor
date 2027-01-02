import { describe, expect, it } from 'vitest';
import {
  drawOptics,
  syntheticCard,
} from '../../../../tests/helpers/detFitSets';
import { deltaE00, linToLab, type RGB } from '../../color';
import { fitSearchSettings, type Observation } from '../calibrate';
import { engineModel, engineObs } from '../engine';
import { cloneModel, type Model } from '../model';
import type { CellOptions } from '../v2/cell2d';
import { buildKernelInput } from '../v2/predict';
import { tieAlbedo, tieCrease } from './albedo';
import { fitAllDet } from './detFit';
import { solveRow, solveRowsHere, type RowSolver } from './rows';

/** Small meshes: the tests compare the fit with a truth solved on the same mesh. */
const MESH: CellOptions = {
  n: 4,
  nPhi: 2,
  coneNs: 2,
  conePh: 3,
  tauZ: 0.4,
  hz: 0.1,
  tau0: 0.4,
  rho: 1.8,
  hx: 0.4,
  tol: 1e-6,
};
const MESHES = [MESH, MESH] as const;

type Mix = { slots: number[]; ratios: number[] };

function wall(m: Model, { slots, ratios }: Mix): RGB {
  const engine = engineModel(m);
  const { recipe, geom } = engineObs(engine, slots, ratios);
  return [0, 1, 2].map(
    (c) =>
      solveRow({
        input: buildKernelInput(engine, recipe, geom, c, 1, 0).input,
        ...(slots.length === 1 ? { solo: slots[0] } : {}),
        cell: MESH,
      }).value,
  ) as RGB;
}

function noiseFree(name: string, seed: number) {
  const { model, cells } = syntheticCard(name);
  const truth = drawOptics(model, seed);
  const observations: Observation[] = cells.map((cell) => ({
    ...cell,
    angle: 90,
    measuredLin: wall(truth, cell),
  }));
  return { model, truth, observations };
}

/** mixes the card does not hold */
const HELD_OUT: Mix[] = [
  { slots: [0, 1], ratios: [0.35, 0.65] },
  { slots: [1, 2], ratios: [0.65, 0.35] },
  { slots: [0, 2, 4], ratios: [0.3, 0.3, 0.4] },
  { slots: [1, 3], ratios: [0.85, 0.15] },
  { slots: [2, 4], ratios: [0.45, 0.55] },
];

const distance = (a: Model, b: Model) =>
  Math.max(
    ...HELD_OUT.map((mix) =>
      deltaE00(linToLab(wall(a, mix)), linToLab(wall(b, mix))),
    ),
  );

describe('deterministic card fit', () => {
  // a prior wide enough that the card alone decides: at the default width the MAP estimate stays between the
  // estimate and the truth wherever a card determines little, which is the objective's choice, not a solver error
  for (const name of ['translucent', 'dark'])
    it(`recovers a known truth on the ${name} card`, async () => {
      const { model, truth, observations } = noiseFree(name, 7);
      const fit = await fitAllDet(model, observations, {
        meshes: MESHES,
        priorSigma: 30,
        tolerance: 1e-4,
      });
      expect(fit.stop).toBe('tolerance');
      expect(fit.converged).toBe(true);
      expect(Math.max(...fit.after)).toBeLessThan(0.3);
      const start = distance(model, truth);
      expect(start).toBeGreaterThan(2);
      expect(distance(fit.model, truth)).toBeLessThan(Math.min(1.5, start / 2));
    });

  it('gives the same bytes on one worker and on four', async () => {
    const { model, observations } = noiseFree('dark', 3);
    const four: RowSolver = (jobs) => {
      const results = new Array(jobs.length);
      for (const part of [3, 2, 1, 0])
        jobs.forEach((job, i) => {
          if (i % 4 === part) results[i] = solveRow(structuredClone(job));
        });
      return results;
    };
    const run = async (solveRows: RowSolver) =>
      JSON.stringify(
        await fitAllDet(model, observations, {
          meshes: MESHES,
          free: [0, 1, 2],
          solveRows,
        }),
      );
    expect(await run(four)).toBe(await run(solveRowsHere));
  });

  it('reports the cap as not converged', async () => {
    const { model, observations } = noiseFree('dark', 3);
    const fit = await fitAllDet(model, observations, {
      meshes: MESHES,
      free: [0, 1, 2],
      maxSteps: 1,
      tolerance: 1e-12,
    });
    expect(fit.stop).toBe('cap');
    expect(fit.converged).toBe(false);
  });

  it('ends at its best point, not converged, when its time is up', async () => {
    const { model, observations } = noiseFree('dark', 3);
    const opts = { meshes: MESHES, free: [0, 1, 2] };
    const late = await fitAllDet(model, observations, {
      ...opts,
      timeLimitMs: 0,
    });
    expect(late.stop).toBe('deadline');
    expect(late.converged).toBe(false);
    expect(late.coarseSteps + late.fineSteps).toBe(0);
    const inTime = { ...opts, timeLimitMs: 1e9 };
    expect(JSON.stringify(await fitAllDet(model, observations, inTime))).toBe(
      JSON.stringify(await fitAllDet(model, observations, opts)),
    );
  });

  it('leaves a filament without observations as it is', async () => {
    const { model, observations } = noiseFree('dark', 3);
    const without = observations.filter((o) => !o.slots.includes(1));
    const fit = await fitAllDet(model, without, {
      meshes: MESHES,
      free: [0, 1, 2],
    });
    expect(fit.converged).toBe(true);
    expect(fit.model.filaments[1]).toEqual(model.filaments[1]);
  });

  it('ties a filament without its pure patch to the base colour', async () => {
    const { model, observations } = noiseFree('dark', 3);
    const noPatch = observations.filter(
      (o) => !(o.slots.length === 1 && o.slots[0] === 1),
    );
    const fit = await fitAllDet(model, noPatch, {
      meshes: MESHES,
      free: [0, 1, 2],
    });
    expect(fit.converged).toBe(true);
    const pure = wall(fit.model, { slots: [1], ratios: [1] });
    for (const c of [0, 1, 2])
      expect(pure[c]).toBeCloseTo(model.measuredBase?.[1][c] as number, 6);
  });

  it('ends by its tolerance on a crease of a small card', async () => {
    const { model } = syntheticCard('translucent');
    const f = 0;
    const base = model.measuredBase?.[f] as RGB;
    // the mix with white is read brighter than the optics allow at the crease of one channel
    const mix = { slots: [f, 4], ratios: [0.5, 0.5] };
    const observations: Observation[] = [
      { slots: [f], ratios: [1], angle: 90, measuredLin: base },
      {
        ...mix,
        angle: 90,
        measuredLin: wall(model, mix).map((v) =>
          Math.min(0.95, 1.3 * v),
        ) as RGB,
      },
    ];
    const fit = await fitAllDet(model, observations, {
      meshes: MESHES,
      free: [f],
    });
    expect(fit.stop).toBe('tolerance');
    expect(fit.heldCreases).toBe(1);

    const x0 = model.filaments[f].mut.map(Math.log);
    const x = fit.model.filaments[f].mut.map(Math.log);
    const span = Math.log(fitSearchSettings().muBox);
    const crease = base.map((target, c) =>
      tieCrease(engineModel(model), f, c, target, x0[c] - span, x0[c] + span),
    );
    const held = x.findIndex((v, c) => Math.abs(v - crease[c]) < 1e-12);
    expect(held).toBeGreaterThanOrEqual(0);

    /** the cost at ln mu_t `at`, with the albedo tied to the pure patch */
    const cost = (at: number[]) => {
      const moved = cloneModel(fit.model);
      const engine = engineModel(moved);
      for (const c of [0, 1, 2]) {
        engine.filaments[f].mut[c] = moved.filaments[f].mut[c] = Math.exp(
          at[c],
        );
        moved.filaments[f].alb[c] = tieAlbedo(engine, f, c, base[c]).alb;
      }
      const data = observations.map((o) =>
        deltaE00(linToLab(wall(moved, o)), linToLab(o.measuredLin)),
      );
      const prior = at.map(
        (v, c) => (v - x0[c]) / fitSearchSettings().priorSigma,
      );
      return 0.5 * [...data, ...prior].reduce((a, v) => a + v * v, 0);
    };
    const here = cost(x);
    for (const h of [-1e-4, 1e-4]) {
      const at = x.map((v, c) => (c === held ? v + h : v));
      expect(cost(at), `step ${h}`).toBeGreaterThan(here);
    }
  });

  it('rejects a sloped observation', async () => {
    const { model, observations } = noiseFree('dark', 3);
    await expect(
      fitAllDet(model, [{ ...observations[0], angle: 45 }]),
    ).rejects.toThrow('wall observations only');
  });
});
