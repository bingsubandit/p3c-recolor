// The verdict of the repaired card fit's check (project/research/detfit2-registration-2027-01.md): reads every job's
// output under FITDET_IN (searched with its folders: the unzipped artifacts of all runs) and the first check's part P
// under FITDET_STORED, and prints each gate and the overall verdict. Run on any machine, it fits nothing.
//
// Environment: FITDET_IN, FITDET_STORED, SIM_OUT; FITDET_REPLACED (the partial records of jobs lost to the runner and
// rerun) and FITDET_FAILED (comma-separated names of jobs that ended without their result for any other reason). For rehearsals only, with REHEARSE=1: TRUTHS, ACCURACY_CARDS, SEEDS,
// STORED_COMMIT and the photon counts.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { syntheticCard } from '../tests/helpers/detFitSets';
import { SET_NAMES, specOf } from './lib/fitdet';
import { prusaSetOf } from './lib/fitdetPrusaRun';
import { failedJobs, readRecords } from './lib/fitdetRead';
import { analyse, formatAnalysis } from './lib/fitdetStats';

it('repaired card fit, verdict', () => {
  const { FITDET_IN: dir, FITDET_STORED: stored } = process.env;
  if (!dir || !stored)
    throw new Error(
      'set FITDET_IN and FITDET_STORED to the folders of the job outputs',
    );
  const spec = specOf(process.env);
  const result = analyse({
    ...readRecords(dir, stored, process.env.FITDET_REPLACED),
    failedJobs: failedJobs(process.env.FITDET_FAILED, spec),
    spec,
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
