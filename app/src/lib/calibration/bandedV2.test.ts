// Banded-plate fit under the v2 model: observation builder, prior, starts, the deterministic fit on synthetic plates
// (recovery of known optics, solvers only) and the library record. Synthetic data only.
import { afterEach, describe, expect, it } from 'vitest';
import { builtinModel, BUILTIN_SET } from '../filaments';
import { predict } from '../lightmodel/model';
import { routeOf } from '../lightmodel/v2/hybrid';
import { DEFAULT_DEPOSIT } from '../lightmodel/v2/model';
import * as Sets from '../sets';
import { loadLibrary, lookupOptics } from './library';
import type { RGB } from '../color';
import {
  anchorWhiteDet,
  drawTruthAround,
  recovery,
  synthBanded,
  zScores,
} from '../../../tests/helpers/simBandedV2';
import { buildObservations } from './observations';
import {
  DET_STAGES,
  bandedFitV2Enabled,
  buildBandedWindows,
  fitBandedV2,
  lhsStart,
  nubGeometry,
  priorModelV2,
} from './bandedV2';
import { planCalibration } from './print';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};
afterEach(async () => {
  mem.clear();
  await Sets.resetSetupForTests();
});

const slow = process.env.SLOW_TESTS ? it : it.skip;
const filaments = BUILTIN_SET.filaments.map((f) => ({ hex: f.hex, td: f.td }));
const b = builtinModel();
const shared = { ri: b.ri, layer: b.layer, depth: b.depth };
const prior = priorModelV2(filaments, shared);

describe('banded v2: prior, geometry and observations', () => {
  it('prior: grey TD-based mu_t, no roles, fixed deposit, solo wall reproduces the hex', () => {
    expect(prior.interior).toEqual({ kind: 'cavity' });
    expect(prior.dark).toEqual([]);
    expect(prior.white).toEqual([]);
    expect(prior.deposit).toBe(DEFAULT_DEPOSIT);
    for (const f of prior.filaments) expect(f.mut[0]).toBe(f.mut[2]);
    // white: bare wall at the anchor level
    const w = prior.filaments[4];
    expect(Math.min(...w.alb)).toBeGreaterThan(0.99);
  });
  it('lhs start is deterministic and inside the box', () => {
    const a = lhsStart(
      prior,
      [0, 1, 2, 3, 4],
      filaments.map((f) => f.hex),
    );
    const c = lhsStart(
      prior,
      [0, 1, 2, 3, 4],
      filaments.map((f) => f.hex),
    );
    expect(a.filaments).toEqual(c.filaments);
    for (const f of [0, 1, 2, 3, 4])
      for (let ch = 0; ch < 3; ch++) {
        const r = Math.log(a.filaments[f].mut[ch] / prior.filaments[f].mut[ch]);
        expect(Math.abs(r)).toBeLessThanOrEqual(1.4 + 1e-9);
      }
  });
  it('builds joint windows: colour, K band and W band per interior nub, reference nubs as K / W windows; every row is ad or cell', () => {
    const plan = planCalibration();
    const truth = anchorWhiteDet(drawTruthAround(prior, 3), 4);
    const measured = synthBanded(plan, truth, {
      skip: [2, 3, 4, 5, 6, 7, 8, 9],
    });
    const wins = buildBandedWindows(plan, measured, { model: prior });
    const interior = measured.filter((m) => plan.nubs[m.index].role !== 'ref');
    const refs = measured.length - interior.length;
    expect(wins).toHaveLength(3 * interior.length + refs);
    expect(wins.every((w) => w.photo === 'F' && w.orient === 'wall')).toBe(
      true,
    );
    const n1 = wins.filter((w) => w.id.startsWith(`nub${interior[0].index}:`));
    expect(n1.map((w) => w.role)).toEqual(['sample', 'K', 'W']);
    expect(n1[1].recipe).toEqual({ comps: [3], ratios: [1] });
    expect(n1[2].recipe).toEqual({ comps: [4], ratios: [1] });
    expect(n1[0].geometry.backing).toMatchObject({ kind: 'cavity' });
    expect(n1[0].geometry.theta).toBe(90);
    expect(n1[0].z).toBeGreaterThan(n1[2].z);
    for (const w of wins)
      expect(['ad', 'cell']).toContain(
        routeOf(prior, w.recipe, w.geometry, {}, { cell: true }),
      );
    expect(nubGeometry(prior, n1[0].recipe).depth).toBeCloseTo(prior.depth);
  });
  it('a nub without its own bands contributes its colour window alone', () => {
    const plan = planCalibration();
    const truth = anchorWhiteDet(drawTruthAround(prior, 3), 4);
    const m = synthBanded(plan, truth, {
      skip: [...Array(26).keys()].slice(3),
    });
    const wins = buildBandedWindows(
      plan,
      [{ ...m[1], bands: undefined, perNub: false }],
      { model: prior },
    );
    expect(wins).toHaveLength(1);
  });
  it('the flag is off unless asked for', () => {
    expect(bandedFitV2Enabled()).toBe(false);
    mem.set('p3c-recolor.fitv2', '1');
    expect(bandedFitV2Enabled()).toBe(true);
  });
});

/** Plan nubs on the recipes of `keep` (labels as recipe keys) only: a few cheap rows. */
const subset = (
  plan: ReturnType<typeof planCalibration>,
  slotsOf: number[][],
) =>
  plan.nubs
    .filter(
      (n) =>
        n.role !== 'ref' &&
        slotsOf.some((s) => s.join() === n.recipe.slots.join()),
    )
    .map((n) => n.index);

describe('banded v2: deterministic fit on synthetic plates', () => {
  it('recovers cyan, yellow and the black/white mixes on a small plate (one start, coarse + fast cell)', async () => {
    const plan = planCalibration();
    const truth = anchorWhiteDet(drawTruthAround(prior, 11), 4);
    const keep = subset(plan, [[1], [3], [1, 5], [3, 5], [4, 5]]);
    const all = plan.nubs.filter((n) => n.role !== 'ref').map((n) => n.index);
    const measured = synthBanded(plan, truth, {
      seed: 11,
      skip: all.filter((i) => !keep.includes(i)),
    });
    const fit = await fitBandedV2({
      plan,
      measured,
      filaments,
      shared,
      starts: ['prior'],
      stages: [
        { photons: 4000, maxIter: 8, rounds: 1 },
        { photons: 40000, maxIter: 4, rounds: 1 },
      ],
      workers: 0,
    });
    expect(fit.free).toEqual([0, 2, 3, 4]);
    expect(fit.result.model.deposit).toBe(DEFAULT_DEPOSIT); // not refitted
    expect(fit.result.model.family).toBe('v2');
    expect(fit.result.mcFloor).toBe(0); // no Monte Carlo anywhere
    expect(fit.result.work.photonSteps).toBe(0);
    expect(fit.routes.cell).toBeGreaterThan(0);
    const dE = fit.result.residuals.map((r) => r.dE00).sort((x, y) => x - y);
    expect(dE[dE.length >> 1]).toBeLessThan(1.5);
    const rec = recovery(fit.result.model, truth, fit.free);
    // few rows constrain the opaque black and the white alone: the wide bounds here are for this small plate
    expect(rec.medianAbsLogMut).toBeLessThan(0.25);
    expect(rec.medianAbsAlb).toBeLessThan(0.1);
  }, 600_000);

  it('the fixtures of the v1 test (new-yellow plan, v1 Monte Carlo readings) fit without error and only yellow moves', async () => {
    const plan = planCalibration(undefined, { only: [3] });
    const truth = JSON.parse(JSON.stringify(builtinModel())) as typeof b;
    truth.filaments[2].mut = truth.filaments[2].mut.map(
      (x, i) => x * [2.5, 0.4, 0.4][i],
    ) as RGB;
    const measured = plan.nubs.map((n, i) => {
      const lin = predict(
        truth,
        n.recipe.slots.map((s) => s - 1),
        n.recipe.ratios,
        90,
        6000,
        100 + i,
      ) as RGB;
      // the v1 readings are white-normalised linear light: read them as the raw window means of one photo row
      return { index: n.index, raw: lin, lin };
    });
    expect(buildObservations(plan, measured).length).toBe(measured.length);
    const fit = await fitBandedV2({
      plan,
      measured,
      filaments,
      shared,
      free: [2],
      starts: ['prior'],
      stages: [{ photons: 4000, maxIter: 3, rounds: 1 }],
      workers: 0,
    });
    expect(fit.free).toEqual([2]);
    for (const f of [0, 1, 3, 4])
      expect(fit.result.model.filaments[f]).toEqual(prior.filaments[f]);
    expect(fit.result.model.filaments[2].mut).not.toEqual(
      prior.filaments[2].mut,
    );
    expect(fit.result.residuals.every((r) => Number.isFinite(r.dE00))).toBe(
      true,
    );
  }, 600_000);

  slow(
    'full 5-filament plate: recovery of known optics, three starts',
    async () => {
      const plan = planCalibration();
      const truth = anchorWhiteDet(drawTruthAround(prior, 7), 4);
      const measured = synthBanded(plan, truth, { seed: 7 });
      const fit = await fitBandedV2({
        plan,
        measured,
        filaments,
        shared,
        workers: 4,
      });
      const rec = recovery(fit.result.model, truth, fit.free);
      const z = zScores(
        fit.result.model,
        fit.result.posteriorSd,
        truth,
        fit.free,
      );
      console.log(
        'banded v2 recovery',
        JSON.stringify({ ...rec, logMutErr: undefined, albErr: undefined }),
        JSON.stringify([z.worstMut, z.worstAlb]),
      );
      expect(Math.abs(z.worstMut[2])).toBeLessThan(2);
      expect(Math.abs(z.worstAlb[2])).toBeLessThan(2);
      expect(DET_STAGES.length).toBe(2);
    },
    1_800_000,
  );

  it('records a banded fit as a v2 library calibration that the set composes (deposit kept)', async () => {
    const m = prior;
    await Sets.recordFitV2({ model: m }, undefined, { plate: 'banded' });
    const lib = loadLibrary();
    const set = Sets.activeSet();
    expect(lookupOptics(set.filaments[1], lib, 'v2')!.family).toBe('v2');
    expect(lib.sharedByFamily?.v2).toMatchObject({
      plate: 'banded',
      interior: { kind: 'cavity' },
      deposit: DEFAULT_DEPOSIT,
    });
    const c = Sets.composeModelFor(set);
    expect((c as typeof prior).family).toBe('v2');
    expect((c as typeof prior).deposit).toBe(DEFAULT_DEPOSIT);
  });
});
