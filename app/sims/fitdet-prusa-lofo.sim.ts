// P2 of the repaired card fit's check (project/research/detfit2-registration-2027-01.md): leave one filament of
// Prusa's fitting set out, one filament per job. Every mix that holds the filament is a test mix and none trains.
// Not to be dispatched before the registration is committed and reviewed.
//
// Environment: PART (0 to 23, the filament), SIM_OUT. Arm D only: T's fits are the stored ones. For rehearsals only,
// with REHEARSE=1 (invented rows): FIT_T=1 (fit T too), SEEDS, PRUSA_PHOTONS, DEADLINE_MIN.
import { it } from 'vitest';
import { lofoFilaments, lofoTest, specOf } from './lib/fitdet';
import { fitsT, prusaSetOf, runPrusaJob } from './lib/fitdetPrusaRun';

it('deterministic card fit, P2', async () => {
  const part = Number(process.env.PART ?? 0);
  const spec = specOf(process.env);
  const set = prusaSetOf(process.env);
  const splits = lofoFilaments(set, part).map((f) => {
    const testIds = lofoTest(set, f);
    const trainIds = set.mixes
      .map((_, i) => i)
      .filter((i) => !testIds.includes(i));
    return { index: f, testIds, trainIds };
  });
  const seeds = fitsT(process.env) ? spec.lofoSeeds : [];
  await runPrusaJob('lofo', part, splits, set, seeds, spec);
});
