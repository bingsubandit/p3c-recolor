// P1 of the deterministic card fit's test (project/research/detfit-registration-2027-01.md): one fold of filament
// combinations of Prusa's fitting set per job. Not to be dispatched before the registration is committed and reviewed.
//
// Environment: FOLD (0 to 5), SIM_OUT. For rehearsals only, with REHEARSE=1 (invented rows): SEEDS, PRUSA_PHOTONS,
// DEADLINE_MIN.
import { it } from 'vitest';
import { prusaFolds, specOf } from './lib/fitdet';
import { prusaSetOf, runPrusaJob } from './lib/fitdetPrusaRun';

it('deterministic card fit, P1', async () => {
  const fold = Number(process.env.FOLD ?? 0);
  const spec = specOf(process.env);
  const set = prusaSetOf(process.env);
  const testIds = prusaFolds(set)[fold];
  const trainIds = set.mixes
    .map((_, i) => i)
    .filter((i) => !testIds.includes(i));
  const split = { index: fold, testIds, trainIds };
  await runPrusaJob('prusa', fold, [split], set, spec.prusaSeeds, spec);
});
