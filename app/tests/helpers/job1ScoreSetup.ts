// The shared setup of the job1Score*.test.ts files: a synthetic freeze, its plate and synthetic photos of the two cards.
// Synthetic inputs only; no real photo, calibration or colour value. Each test file calls useJob1Fixture() once.
import { beforeAll } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { decodePng, renderPlatePhotos } from './platePhoto';
import { writeSyntheticFreeze } from './syntheticFreeze';
import { rebuildCardPlan, type CardPlan } from '../../src/lib/calibration/card';
import { buildFinalPlate } from '../../src/lib/benchmark/finalPlate';
import {
  scoreJob1,
  verifyFreeze,
  type PlateRecord,
} from '../../src/lib/benchmark/job1Score';

export const ROOT = resolve(__dirname, '../../..');
export const K: [number, number, number] = [0.03, 0.03, 0.03];
export const W: [number, number, number] = [0.8, 0.8, 0.8];
/** the planted truth: the reference-relative value of recipe r, and each arm's offset from it (lmmap is the best) */
export const relTrue = (r: number): [number, number, number] => [
  0.12 + 0.7 * (((r * 37) % 100) / 100),
  0.12 + 0.7 * (((r * 53 + 11) % 100) / 100),
  0.12 + 0.7 * (((r * 71 + 23) % 100) / 100),
];
const OFFSET = {
  'cal-coord': 0.05,
  'cal-lmeb': 0.03,
  'cal-lmmap': 0.0,
} as Record<string, number>;
export const linOf = (rel: number[]) =>
  rel.map((v, c) => K[c] + v * (W[c] - K[c])) as [number, number, number];

export let freezeDir: string;
export let plateDir: string;
export let plate: PlateRecord;
export let planTexts: Record<'A' | 'B', string>;
export let plans: Record<'A' | 'B', CardPlan>;
export let cellRecipe: Record<'A' | 'B', number[]>;
export let photos: ReturnType<typeof renderPlatePhotos>;

/** builds the fixture before the calling file's tests; the exported bindings are set then */
export const useJob1Fixture = () =>
  beforeAll(async () => {
    const root = mkdtempSync(join(tmpdir(), 'job1score-'));
    freezeDir = join(root, 'freeze');
    const { recipesV2Text } = writeSyntheticFreeze(freezeDir, {
      // a small seed jitter so the seeds differ; coord is the worst arm, lmmap the planted best
      lin: (arm, si, zi, r) =>
        linOf(
          relTrue(r).map(
            (v, c) =>
              v +
              (OFFSET[arm] ?? 0.04) +
              0.004 * (zi - 2) +
              0.002 * si * (c - 1),
          ),
        ),
      refK: () => K,
      refW: () => W,
      references: ['estimate', 'bambu'],
      refLin: (arm, r) =>
        linOf(relTrue(r).map((v) => v + (arm === 'estimate' ? 0.07 : 0.1))),
    });
    const out = await buildFinalPlate({
      recipesV2Text,
      outDir: join(root, 'plate'),
      repoRoot: ROOT,
      check3mf: () => ({ ok: true, output: 'OK   x\n' }),
      slice: () => ({
        totalSeconds: 13608,
        mainSeconds: 10086,
        grams: [],
        gcodeFile: null,
      }),
    });
    plateDir = join(root, 'plate');
    plate = out.record;
    planTexts = {
      A: readFileSync(join(plateDir, 'plan_A.json'), 'utf8'),
      B: readFileSync(join(plateDir, 'plan_B.json'), 'utf8'),
    };
    plans = {
      A: rebuildCardPlan(planTexts.A),
      B: rebuildCardPlan(planTexts.B),
    };
    const v = verifyFreeze((f) => readFileSync(join(freezeDir, f), 'utf8'));
    const idx = (n: 'A' | 'B') =>
      plans[n].nubs.slice(0, 16).map((c) => {
        const key = `${c.recipe.slots.join('+')}@${c.recipe.ratios.map((x) => x.toFixed(4)).join('/')}`;
        const all = [
          ...v.recipesV2.unseen,
          ...v.recipesV2.repeats,
          ...v.recipesV2.slots,
        ];
        return all.findIndex(
          (x) =>
            `${x.c!.join('+')}@${x.r!.map((y) => y.toFixed(4)).join('/')}` ===
            key,
        );
      });
    cellRecipe = { A: idx('A'), B: idx('B') };
    photos = renderPlatePhotos(plans, {
      rel: (card, i) => relTrue(cellRecipe[card][i]),
      noiseSd: 0.004,
      photosPerCard: 3,
      seed: 20261221,
    });
  }, 600_000);

export const input = (over: Partial<Parameters<typeof scoreJob1>[0]> = {}) => ({
  freeze: verifyFreeze((f) => readFileSync(join(freezeDir, f), 'utf8')),
  plate,
  planTexts,
  photos,
  decode: decodePng,
  ...over,
});
