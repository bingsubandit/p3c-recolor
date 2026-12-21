// A synthetic S10 freeze folder (manifest.json, manifest.sha256, recipes-v2.json, freeze-*.json), written by hand with the
// shape of benchmark/job1Freeze.ts, from a prediction function. For the scorer's tests and the rehearsal's scorer-only
// stage: it spends no photons. No real photo, calibration or colour value.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { quickTable, BUILTIN_SET } from '../../src/lib/filaments';
import {
  JOB1_FIT_SEEDS,
  JOB1_SEARCHES,
  recipeKey,
} from '../../src/lib/benchmark/calibratedArm';
import { sha256Hex } from '../../src/lib/benchmark/registrationCache';
import { canonicalJson } from '../../src/lib/benchmark/targets';
import type { RGB } from '../../src/lib/color';

const ROOT = resolve(__dirname, '../../..');

export const readRecipesV1 = () =>
  readFileSync(
    resolve(ROOT, 'data/benchmark/production/eval-2b/recipes-v1.json'),
    'utf8',
  );

/** Four 3-component slot recipes from the hex-mix table, not in the frozen list (a stand-in for the optimizer's). */
export function syntheticSlots(list: {
  unseen: { c: number[]; r: number[] }[];
  repeats: { c: number[]; r: number[] }[];
  reservedTargets: string[];
}) {
  const taken = new Set(
    [...list.unseen, ...list.repeats].map((x) => recipeKey(x.c, x.r)),
  );
  return quickTable(BUILTIN_SET)
    .recipes.filter(
      (x) =>
        x.c.length === 3 &&
        Math.min(...x.r) >= 0.2 &&
        !taken.has(recipeKey(x.c, x.r)),
    )
    .slice(0, 4)
    .map((x, t) => ({
      target: list.reservedTargets[t],
      c: x.c,
      r: x.r,
      key: recipeKey(x.c, x.r),
      score: 1,
      skipped: [],
    }));
}

export interface SyntheticFreezeOptions {
  /** the frozen model-scale linear prediction of recipe `r` (index into recipes-v2 order) */
  lin: (arm: string, setIdx: number, seedIdx: number, r: number) => RGB;
  refK: (arm: string) => RGB;
  refW: (arm: string) => RGB;
  /** reference arm ids written next to the calibrations; their `lin` comes from `refLin` */
  references?: string[];
  refLin?: (arm: string, r: number) => RGB;
  rehearsal?: boolean;
  nSets?: number;
  /** blank this optimizer slot (0-based): the list ran out for its target, so it has no recipe and no prediction */
  blankSlot?: number;
}

export function writeSyntheticFreeze(
  dir: string,
  o: SyntheticFreezeOptions,
): { recipesV2Text: string; manifestSha256: string } {
  mkdirSync(dir, { recursive: true });
  const v1Text = readRecipesV1();
  const v1 = JSON.parse(v1Text);
  const slots = syntheticSlots(v1).map((x, i) =>
    i === o.blankSlot ? { ...x, c: null, r: null, key: null } : x,
  );
  const recipesV2Text = canonicalJson({
    schema: 'eval-card-2b-recipes-v2',
    recipesV1Sha256: sha256Hex(v1Text),
    unseen: v1.unseen,
    repeats: v1.repeats,
    reservedTargets: v1.reservedTargets,
    slots,
  });
  const recipesV2Sha256 = sha256Hex(recipesV2Text);
  writeFileSync(join(dir, 'recipes-v2.json'), recipesV2Text);
  const all = [...v1.unseen, ...v1.repeats, ...slots.filter((x) => x.c)] as {
    c: number[];
    r: number[];
  }[];
  const keys = all.map((x) => recipeKey(x.c, x.r));
  const sets = Array.from(
    { length: o.nSets ?? 4 },
    (_, i) => `session${i + 1}`,
  );
  const write = (file: string, body: object) => {
    const text = canonicalJson(body);
    writeFileSync(join(dir, file), text);
    return sha256Hex(text);
  };
  const calibrations: unknown[] = [];
  for (const s of JOB1_SEARCHES)
    sets.forEach((set, si) =>
      JOB1_FIT_SEEDS.forEach((seed, zi) => {
        const arm = `cal-${s}`;
        const file = `freeze-${arm}-${set}-${seed}.json`;
        const sha256 = write(file, {
          schema: 'job1-freeze-predictions-v1',
          kind: 'calibration',
          arm,
          set,
          seed,
          status: 'ok',
          keys,
          lin: all.map((_, r) => o.lin(arm, si, zi, r)),
          refK: o.refK(arm),
          refW: o.refW(arm),
          recipesV2Sha256,
        });
        calibrations.push({ arm, set, seed, status: 'ok', file, sha256 });
      }),
    );
  const references: unknown[] = [];
  for (const arm of o.references ?? ['estimate']) {
    const file = `freeze-${arm}.json`;
    const sha256 = write(file, {
      schema: 'job1-freeze-predictions-v1',
      kind: 'estimate',
      arm,
      keys,
      lin: all.map((_, r) =>
        (o.refLin ?? ((a, i) => o.lin(a, 0, 0, i)))(arm, r),
      ),
      refK: o.refK(arm),
      refW: o.refW(arm),
      recipesV2Sha256,
    });
    references.push({ arm, file, sha256 });
  }
  const dark = (n: number) =>
    all
      .slice(0, n)
      .map((x, i) => (x.c.includes(4) ? i : -1))
      .filter((i) => i >= 0);
  const manifestText = canonicalJson({
    schema: 'job1-freeze-manifest-v2',
    rehearsal: !!o.rehearsal,
    recipesV2: { file: 'recipes-v2.json', sha256: recipesV2Sha256 },
    captureSets: sets.map((id) => ({ id })),
    calibrations,
    references,
    R: { coord: 1.5, lmeb: 1.2, lmmap: 1.1 },
    darkRecipesPrimary24: dark(24),
    darkRecipesOf28Sensitivity: dark(28),
    darkSlotRecipes: all
      .slice(28)
      .map((x, i) => (x.c.includes(4) ? 28 + i : -1))
      .filter((i) => i >= 0),
  });
  writeFileSync(join(dir, 'manifest.json'), manifestText);
  const manifestSha256 = sha256Hex(manifestText);
  writeFileSync(
    join(dir, 'manifest.sha256'),
    `${manifestSha256}  manifest.json\n`,
  );
  return { recipesV2Text, manifestSha256 };
}
