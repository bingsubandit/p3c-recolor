// The print files of plan step 3A.3: the calibration card of the 3A set as the app exports it, and the evaluation plate
// (28 unseen mixes and 4 card repeats, seed SEED, on two cards). Writes the 3MFs, the card plans, the recipe list and
// their hashes. No photo, measurement or frozen file is read.
// Env: SIM_OUT = output folder (without it the test is skipped). Run (from app/):
//   SIM_OUT=... npx vitest run -c sims/vitest.sims.config.ts sims/s3a_files.sim.ts
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { installMemStorage } from '../tests/helpers/memStorage';
import { estimateTable, REFERENCE_PHOTONS } from '../src/lib/benchmark/arms';
import {
  evalCards,
  evalPlate3mf,
  evalRecipes,
} from '../src/lib/benchmark/evalSet';
import { set3a } from '../src/lib/benchmark/evalSet3a';
import { sha256Hex } from '../src/lib/benchmark/registrationCache';
import {
  buildCardPrint,
  planCard,
  serializeCardPlan,
} from '../src/lib/calibration/card';
import { setTable } from '../src/lib/optimizer';
import { setActiveFilamentSet } from '../src/lib/printers';

const ROOT = resolve(__dirname, '../..');
/** drawn once, before any photo of this set; written in the registration */
const SEED = 20261229;

it.skipIf(!process.env.SIM_OUT)(
  'print files of the 3A evaluation',
  async () => {
    const out = resolve(process.env.SIM_OUT!);
    mkdirSync(out, { recursive: true });
    installMemStorage();
    const set = set3a();
    setActiveFilamentSet(set);
    setTable(await estimateTable(set, { photons: REFERENCE_PHOTONS }));
    const hashes: Record<string, string> = {};
    const write = (name: string, data: string | Uint8Array) => {
      writeFileSync(join(out, name), data);
      hashes[name] = sha256Hex(data);
    };
    const check = (name: string) =>
      expect(
        execFileSync(
          'python3',
          [join(ROOT, 'tools/check_3mf.py'), join(out, name)],
          { encoding: 'utf8' },
        ),
      ).toMatch(/^OK/);

    const card = planCard();
    write('plan_calibration.json', serializeCardPlan(card));
    write('s3a-calibration-card.3mf', (await buildCardPrint(card)).bytes);
    check('s3a-calibration-card.3mf');

    const recipes = evalRecipes(set, card, {
      nPrimary: 28,
      nRepeat: 4,
      seed: SEED,
    });
    write('recipes.json', `${JSON.stringify({ seed: SEED, recipes })}\n`);
    const cards = evalCards(set, recipes, SEED);
    for (const c of cards) write(`plan_${c.name}.json`, c.text);
    write('s3a-evaluation.3mf', await evalPlate3mf(cards));
    check('s3a-evaluation.3mf');
    writeFileSync(
      join(out, 'files.json'),
      `${JSON.stringify(hashes, null, 1)}\n`,
    );
  },
  3_600_000,
);
