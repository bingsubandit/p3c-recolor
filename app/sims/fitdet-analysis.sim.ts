// The verdict of the deterministic card fit's test (project/research/detfit-registration-2027-01.md): reads every
// job's output under FITDET_IN (searched with its folders: the unzipped artifacts of all runs) and prints each gate
// and the overall verdict. Run on any machine, it fits nothing.
//
// Environment: FITDET_IN, SIM_OUT, and FITDET_CONE_COMMIT only if gate 0 passed at 8 x 48 (the commit that changed
// D's cone, which parts S and P then ran on). For rehearsals only, with REHEARSE=1: TRUTHS, SEEDS and the photon counts.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { syntheticCard } from '../tests/helpers/detFitSets';
import { SET_NAMES, specOf } from './lib/fitdet';
import { prusaSetOf } from './lib/fitdetPrusaRun';
import { readRecords } from './lib/fitdetRead';
import { analyse, formatAnalysis } from './lib/fitdetStats';

it('deterministic card fit, verdict', () => {
  const dir = process.env.FITDET_IN;
  if (!dir) throw new Error('set FITDET_IN to the folder of the job outputs');
  const result = analyse({
    ...readRecords(dir),
    coneCommit: process.env.FITDET_CONE_COMMIT,
    spec: specOf(process.env),
    gate0Cells: Object.fromEntries(
      SET_NAMES.map((set) => [
        set,
        syntheticCard(set).cells.filter((c) => c.slots.length > 1).length,
      ]),
    ),
    prusaSet: prusaSetOf(process.env),
  });
  const head =
    process.env.REHEARSE === '1'
      ? 'REHEARSAL: not the registered run, no verdict on the fit\n\n'
      : '';
  const text = `${head}${formatAnalysis(result)}\n`;
  console.log(text);
  const out = process.env.SIM_OUT ?? '.';
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'fitdet-verdict.txt'), text);
});
