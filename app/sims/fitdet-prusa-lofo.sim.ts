// P2 of the deterministic card fit's test (project/research/detfit-registration-2027-01.md): leave one filament of
// Prusa's fitting set out, four filaments per job. Every mix that holds the filament is a test mix and none trains.
// Not to be dispatched before the registration is committed and reviewed.
//
// Environment: PART (0 to 5), SIM_OUT. For rehearsals only, with REHEARSE=1 (invented rows): SEEDS, PRUSA_PHOTONS,
// ONLY (the number of filaments of the part to run).
import { it } from 'vitest';
import { lofoFilaments, lofoTest, specOf } from './lib/fitdet';
import { prusaSetOf, runPrusaJob } from './lib/fitdetPrusaRun';

it('deterministic card fit, P2', async () => {
  const part = Number(process.env.PART ?? 0);
  const spec = specOf(process.env);
  const set = prusaSetOf(process.env);
  const only = process.env.REHEARSE === '1' ? process.env.ONLY : undefined;
  const splits = lofoFilaments(set, part)
    .slice(0, only === undefined ? undefined : Number(only))
    .map((f) => {
      const testIds = lofoTest(set, f);
      const trainIds = set.mixes
        .map((_, i) => i)
        .filter((i) => !testIds.includes(i));
      return { index: f, testIds, trainIds };
    });
  await runPrusaJob('lofo', part, splits, set, spec.lofoSeeds, spec);
});
