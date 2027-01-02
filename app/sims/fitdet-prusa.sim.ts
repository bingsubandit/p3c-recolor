// P1 of the repaired card fit's check (project/research/detfit2-registration-2027-01.md): one fold of filament
// combinations of Prusa's fitting set per job. Not to be dispatched before the registration is committed and reviewed.
//
// Environment: FOLD (0 to 5), SIM_OUT. Arm D only: T's fits are the stored ones. For rehearsals only, with REHEARSE=1
// (invented rows): FIT_T=1 (fit T too), SEEDS, PRUSA_PHOTONS, DEADLINE_MIN.
import { it } from 'vitest';
import { prusaFolds, specOf } from './lib/fitdet';
import { fitsT, prusaSetOf, runPrusaJob } from './lib/fitdetPrusaRun';

it('deterministic card fit, P1', async () => {
  const fold = Number(process.env.FOLD ?? 0);
  const spec = specOf(process.env);
  const set = prusaSetOf(process.env);
  const testIds = prusaFolds(set)[fold];
  const trainIds = set.mixes
    .map((_, i) => i)
    .filter((i) => !testIds.includes(i));
  const split = { index: fold, testIds, trainIds };
  const seeds = fitsT(process.env) ? spec.prusaSeeds : [];
  await runPrusaJob('prusa', fold, [split], set, seeds, spec);
});
