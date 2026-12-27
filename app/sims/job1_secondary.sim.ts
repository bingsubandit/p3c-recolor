// Job 1's secondary report (preregistration Amendment 9, item 7). IT DECIDES NOTHING and runs after the one scoring,
// outside the pinned files, in the checkout that scored. It writes mean errors and method orders, no colour value.
// Env: FREEZE_DIR, PLATE_DIR, PHOTO_DIR as for job1_score.sim.ts; PRIMARY (the job1_score.json of the scoring);
// SETTINGS (csv `file,setting` with a header line, one line per photo); OUT (a folder without secondary.json).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { ARMS, meanError, type Arm } from '../src/lib/benchmark/job1Analysis';
import {
  loadJob1Photos,
  scoreJob1,
  verifyFreeze,
  type JobScore,
  type PlateRecord,
} from '../src/lib/benchmark/job1Score';

/** one per photo; the first that fits, in this order */
const SETTINGS = [
  'held by hand',
  'lying flat',
  'low light',
  'stool',
  'wooden floor',
  'paper in daylight',
];
const SIX = ['0075', '0077', '0080', '0085', '0086', '0087'].map(
  (n) => `APC_${n}.dng`,
);

it.skipIf(!process.env.SETTINGS)(
  'job 1 secondary report',
  () => {
    const env = (n: string) => {
      expect(process.env[n], `${n} is required`).toBeTruthy();
      return resolve(process.env[n]!);
    };
    const read =
      (dir: string) =>
      (f: string) =>
        readFileSync(join(dir, f), 'utf8');
    // there is no report before the scoring: its result file is required
    const primary = JSON.parse(
      readFileSync(env('PRIMARY'), 'utf8'),
    ) as JobScore;
    const freeze = verifyFreeze(read(env('FREEZE_DIR')));
    const plateDir = env('PLATE_DIR');
    const plate = JSON.parse(read(plateDir)('plate.json')) as PlateRecord;
    const planFile = (c: string) =>
      read(plateDir)(plate.cards.find((x) => x.name === c)!.planFile);
    const planTexts = { A: planFile('A'), B: planFile('B') };
    const photos = loadJob1Photos(env('PHOTO_DIR'));
    const settings = new Map(
      readFileSync(env('SETTINGS'), 'utf8')
        .split(/\r?\n/)
        .slice(1)
        .filter((l) => l.trim())
        .map((l) => l.split(',').map((x) => x.trim()) as [string, string]),
    );
    for (const p of photos)
      if (!SETTINGS.includes(settings.get(p.name)!))
        throw new Error(`settings: no setting for ${p.name}`);
    const out = env('OUT');
    mkdirSync(out, { recursive: true });

    const order = (E: Record<Arm, number>) =>
      [...ARMS].sort((a, b) => E[a] - E[b]);
    const meanOf = (s: JobScore, recipes: number[]) =>
      Object.fromEntries(
        ARMS.map((a) => [a, meanError(s.errors[a], recipes)]),
      ) as Record<Arm, number>;
    const subset = (name: string, of: typeof photos) => {
      const s = scoreJob1({
        freeze,
        plate,
        planTexts,
        photos: of,
        partial: true,
      });
      // the cells of the 24 that these photos read, for every method, calibration and seed
      const recipes = primary.seeded24.filter((r) =>
        ARMS.every((a) => s.errors[a][r].flat().every(Number.isFinite)),
      );
      const base = { name, photos: of.length, cells: recipes.length };
      if (!recipes.length) return { ...base, E: null };
      const E = meanOf(s, recipes);
      const same = meanOf(primary, recipes);
      const row = {
        ...base,
        E,
        primarySameCells: same,
        order: order(E),
        orderDiffers: order(E).join() !== order(same).join(),
      };
      process.stdout.write(`${JSON.stringify(row)}\n`);
      return row;
    };
    const report = {
      schema: 'job1-secondary-v2',
      decides: 'nothing',
      primary: meanOf(primary, primary.seeded24),
      six: subset(
        'six',
        photos.filter((p) => SIX.includes(p.name)),
      ),
      settings: SETTINGS.flatMap((x) => {
        const of = photos.filter((p) => settings.get(p.name) === x);
        return of.length ? [subset(x, of)] : [];
      }),
      photos: photos.map((p) => subset(p.name, [p])),
    };
    writeFileSync(
      join(out, 'secondary.json'),
      `${JSON.stringify(report, null, 1)}\n`,
      { flag: 'wx' },
    );
  },
  7_200_000,
);
