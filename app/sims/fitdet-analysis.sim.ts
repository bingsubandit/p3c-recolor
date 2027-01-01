// The verdict of the deterministic card fit's test (project/research/detfit-registration-2027-01.md): reads every
// job's output under FITDET_IN (searched with its folders: the unzipped artifacts of all runs) and prints each gate
// and the overall verdict. Run on any machine, it fits nothing.
//
// Environment: FITDET_IN, SIM_OUT. For rehearsals only, with REHEARSE=1: TRUTHS, SEEDS and the photon counts.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { syntheticCard } from '../tests/helpers/detFitSets';
import { SET_NAMES, specOf, type PrusaJob, type SynthJob } from './lib/fitdet';
import { prusaSetOf } from './lib/fitdetPrusaRun';
import {
  analyse,
  formatAnalysis,
  parseGate0,
  type Gate0Record,
} from './lib/fitdetStats';

it('deterministic card fit, verdict', () => {
  const dir = process.env.FITDET_IN;
  if (!dir) throw new Error('set FITDET_IN to the folder of the job outputs');
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' });
  const read = (pattern: RegExp) =>
    files
      .filter((f) => pattern.test(f))
      .map((f) => readFileSync(join(dir, f), 'utf8'));
  const json = <T>(pattern: RegExp) =>
    read(pattern).map((t) => JSON.parse(t) as T);
  const result = analyse({
    spec: specOf(process.env),
    gate0: read(/gate0-[^/]*\.md$/)
      .map(parseGate0)
      .filter((g): g is Gate0Record => g !== undefined),
    gate0Cells: Object.fromEntries(
      SET_NAMES.map((set) => [
        set,
        syntheticCard(set).cells.filter((c) => c.slots.length > 1).length,
      ]),
    ),
    synthetic: json<SynthJob>(/synthetic-[^/]*\.json$/),
    prusa: json<PrusaJob>(/prusa-\d\.json$/),
    lofo: json<PrusaJob>(/lofo-\d\.json$/),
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
