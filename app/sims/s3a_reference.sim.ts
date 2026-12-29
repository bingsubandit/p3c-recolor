// project/research/s3a-reference-form-prereg-2026-12.md: calibrated against estimate on the 3A set with synthetic truths
// that leave black and white at the estimate the live fit holds them at, or move them. No photo or frozen file is read.
// Env: SIM_OUT = output folder (without it the test is skipped); TRUTH = held | moved | spread-held | spread-moved;
// SEEDS (default 12); PHOTONS = smoke photons of the bakes (default: the app's). Actions, one job per truth.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { installMemStorage } from '../tests/helpers/memStorage';
import { renderCardPhoto } from '../tests/helpers/cardPhoto';
import { decodePng } from '../tests/helpers/platePhoto';
import { mulberry32 } from '../src/lib/benchmark/calibratedArm';
import { draw } from '../src/lib/benchmark/evalCardList';
import { liveCalibration } from '../src/lib/benchmark/evalLive';
import { captureCard, type EvalRecipe } from '../src/lib/benchmark/evalSet';
import { set3a } from '../src/lib/benchmark/evalSet3a';
import { CONVENTION_PRIMARY, LIN_FLOOR } from '../src/lib/benchmark/score';
import { rebuildCardPlan } from '../src/lib/calibration/card';
import { cleanEstimate } from '../src/lib/calibration/cardCoverageRun';
import { calibrationInputs } from '../src/lib/calibration/inputs';
import { currentModel } from '../src/lib/calibration/store';
import { deltaE00, linToHex, linToLab, type RGB } from '../src/lib/color';
import {
  BUILTIN_SET,
  DEFAULT_TD,
  quickTable,
  recipePlanFor,
  type FilamentSet,
} from '../src/lib/filaments';
import { bakeTable } from '../src/lib/lightmodel/bake';
import { CALIBRATED_PHOTONS } from '../src/lib/lightmodel/bakeCore';
import type { FilamentOptics, Model } from '../src/lib/lightmodel/model';
import { predictedLin, setTable, type Table } from '../src/lib/optimizer';
import { setActiveFilamentSet } from '../src/lib/printers';

const ROOT = resolve(__dirname, '../..');
const TRUTHS = ['held', 'moved', 'spread-held', 'spread-moved'] as const;
const TRUTH = process.env.TRUTH as (typeof TRUTHS)[number];
const SEEDS = Number(process.env.SEEDS ?? 12);
const PHOTONS = process.env.PHOTONS
  ? Number(process.env.PHOTONS)
  : CALIBRATED_PHOTONS;
const TRUTH_TD = 1.6;
const NOISE_SD = 0.005;
const RECIPE_SEED = 20261229;

const gauss = (rnd: () => number) =>
  Math.sqrt(-2 * Math.log(Math.max(1e-12, rnd()))) *
  Math.cos(2 * Math.PI * rnd());
const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
const logit = (p: number) => {
  const q = Math.min(1 - 1e-4, Math.max(1e-4, p));
  return Math.log(q / (1 - q));
};
const expit = (x: number) => 1 / (1 + Math.exp(-x));
const scaled = (set: FilamentSet, slots: number[]): FilamentSet => ({
  ...set,
  filaments: set.filaments.map((f, i) =>
    slots.includes(i) ? { ...f, td: (f.td ?? DEFAULT_TD) * TRUTH_TD } : f,
  ),
});

it.skipIf(!process.env.SIM_OUT)(
  'calibrated against estimate with the references held or moved',
  async () => {
    expect(TRUTHS).toContain(TRUTH);
    const out = resolve(process.env.SIM_OUT!);
    mkdirSync(out, { recursive: true });
    installMemStorage();

    // the observed gaps, fitted over published, from job 1's lmmap fits of the built-in set
    setActiveFilamentSet(BUILTIN_SET);
    const published = await cleanEstimate(BUILTIN_SET);
    const gaps = ['pairA', 'pairB'].flatMap((pair) => {
      const m = JSON.parse(
        gunzipSync(
          readFileSync(
            join(
              ROOT,
              `data/benchmark/production/eval-2b/calibrations-3/model-cal-lmmap-${pair}-20261217.json.gz`,
            ),
          ),
        ).toString(),
      ) as { mut: number[][]; albedo: number[][] };
      return [0, 1, 2].map((f) => ({
        mut: m.mut[f].map((v, c) => v / published.filaments[f].mut[c]),
        alb: m.albedo[f].map(
          (v, c) => logit(v) - logit(published.filaments[f].alb[c]),
        ),
      }));
    });

    const set = set3a();
    setActiveFilamentSet(set);
    const estimateModel = await cleanEstimate(set);
    const file = (f: string) =>
      readFileSync(join(ROOT, 'project/test-prints/s3a', f), 'utf8');
    const card = rebuildCardPlan(file('plan_calibration.json'));
    const plate = (
      JSON.parse(file('recipes.json')) as { recipes: EvalRecipe[] }
    ).recipes.filter((r) => r.role === 'primary');
    const onCard = new Set(
      card.nubs.map((n) => `${n.recipe.slots}|${n.recipe.ratios}`),
    );
    const withRefs = recipePlanFor(set)
      .specs.map((s) => ({
        c: s.comps.map((x) => x + 1),
        r: s.ratios.map((v) => Math.round(v * 1e4) / 1e4),
      }))
      .filter(
        (x) =>
          x.c.length > 1 &&
          x.c.some((s) => s >= 4) &&
          Math.min(...x.r) >= 0.15 &&
          !onCard.has(`${x.c}|${x.r}`),
      );
    const groups = {
      model: plate.map((x) => ({ c: x.c, r: x.r })),
      references: draw(withRefs, 20, mulberry32(RECIPE_SEED)),
    };
    const scored = [...groups.model, ...groups.references];
    const wanted = [
      ...scored,
      { c: [4], r: [1] },
      { c: [5], r: [1] },
      ...card.nubs.map((n) => ({ c: n.recipe.slots, r: n.recipe.ratios })),
    ];
    const specs = [
      ...new Map(
        wanted.map((x) => [
          `${x.c}|${x.r}`,
          { comps: x.c.map((s) => s - 1), ratios: x.r },
        ]),
      ).values(),
    ];
    const base = quickTable(set);
    const bake = async (model: Model) =>
      (await bakeTable(model, {
        base,
        specs,
        photons: PHOTONS,
        engine90: {},
        workers: 0,
      })) as unknown as Table;
    /** predicted wall colour of each scored recipe, then black and white */
    const colours = (table: Table) => {
      setTable(table);
      return [...scored, { c: [4], r: [1] }, { c: [5], r: [1] }].map(
        (x) => predictedLin({ slots: x.c, ratios: x.r }, 90) as RGB,
      );
    };
    const estimateTableBaked = await bake(estimateModel);
    const estimate = colours(estimateTableBaked);

    const truthModel = async (seed: number): Promise<Model> => {
      const references = estimateModel.filaments.slice(3, 5);
      const movedRefs = async () =>
        (await cleanEstimate(scaled(set, [3, 4]))).filaments.slice(3, 5);
      let colour: FilamentOptics[];
      if (TRUTH.startsWith('spread')) {
        const rnd = mulberry32(1000 + seed);
        colour = estimateModel.filaments.slice(0, 3).map((f) => {
          const g = gaps[Math.floor(rnd() * gaps.length)];
          return {
            ...f,
            mut: f.mut.map((v, c) => v * g.mut[c]) as RGB,
            alb: f.alb.map((v, c) => expit(logit(v) + g.alb[c])) as RGB,
          };
        });
      } else
        colour = (await cleanEstimate(scaled(set, [0, 1, 2]))).filaments.slice(
          0,
          3,
        );
      return {
        ...estimateModel,
        filaments: [
          ...colour,
          ...(TRUTH.endsWith('moved') ? await movedRefs() : references),
        ],
      };
    };

    /** the scorer's Lab: relative to the side's own black and white */
    const lab = (lins: RGB[], i: number) => {
      const [k, w] = [lins.at(-2)!, lins.at(-1)!];
      return linToLab(
        lins[i].map((v, c) =>
          Math.max(
            LIN_FLOOR,
            ((v - k[c]) / (w[c] - k[c])) *
              (CONVENTION_PRIMARY.bW[c] - CONVENTION_PRIMARY.bK[c]) +
              CONVENTION_PRIMARY.bK[c],
          ),
        ) as RGB,
      );
    };
    const errors = (truth: RGB[], pred: RGB[]) =>
      scored.map((_, i) => {
        const [t, p] = [lab(truth, i), lab(pred, i)];
        return {
          dE: deltaE00(t, p),
          dL: Math.abs(p[0] - t[0]),
          ab: Math.hypot(p[1] - t[1], p[2] - t[2]),
          absolute: deltaE00(linToLab(truth[i]), linToLab(pred[i])),
        };
      });

    const rows: unknown[] = [];
    let fixed: Table | undefined;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const t0 = Date.now();
      // only the spread truths change with the seed
      if (TRUTH.startsWith('spread') || !fixed)
        fixed = await bake(await truthModel(seed));
      const truth = colours(fixed);
      setTable(fixed);
      const linOf = new Map(
        card.nubs.map((n) => [
          n.index,
          predictedLin(
            { slots: n.recipe.slots, ratios: n.recipe.ratios },
            90,
          ) as RGB,
        ]),
      );
      setTable(estimateTableBaked);
      const rnd = mulberry32(seed);
      const capture = captureCard(
        `seed${seed}`,
        card,
        [0, 1, 2].map((p) => {
          const plan = structuredClone(card);
          plan.nubs.forEach((n, i) => {
            const v = linOf.get(n.index)!;
            n.hex = linToHex(
              i < plan.cells
                ? (v.map((x) =>
                    Math.min(0.98, Math.max(0.005, x + NOISE_SD * gauss(rnd))),
                  ) as RGB)
                : v,
            );
          });
          return {
            name: `seed${seed}_${p + 1}.png`,
            bytes: new Uint8Array(
              renderCardPhoto(plan, { gradientX: 0.08 + 0.02 * p }).png,
            ),
          };
        }),
        calibrationInputs(currentModel(), set).bases,
        decodePng,
      );
      const got = await liveCalibration({
        set,
        estimate: estimateTableBaked,
        plan: card,
        capture,
        fitOnly: true,
      });
      const calibrated = got.model ? colours(await bake(got.model)) : estimate;
      rows.push({
        seed,
        free: got.free,
        references: got.references,
        cells: capture.readings.length,
        seconds: Math.round((Date.now() - t0) / 1000),
        estimate: errors(truth, estimate),
        calibrated: errors(truth, calibrated),
      });
      writeFileSync(
        join(out, `${TRUTH}.json`),
        JSON.stringify({
          truth: TRUTH,
          photons: PHOTONS,
          nModel: groups.model.length,
          rows,
        }),
      );
      const m = (k: 'estimate' | 'calibrated') =>
        mean(
          (rows.at(-1) as Record<string, { dE: number }[]>)[k]
            .slice(0, 28)
            .map((e) => e.dE),
        ).toFixed(2);
      console.log(
        `seed ${seed}: estimate ${m('estimate')} calibrated ${m('calibrated')} free ${got.free} refs ${got.references} ${Math.round((Date.now() - t0) / 1000)} s`,
      );
    }
  },
  21_600_000,
);
