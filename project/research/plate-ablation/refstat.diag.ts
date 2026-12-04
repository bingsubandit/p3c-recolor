import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
  cmykwPlan,
} from '../tests/helpers/simObsV3';
const GEO = process.env.GEO ?? 'new';
const log = (...a: unknown[]) =>
  appendFileSync(
    process.env.OUT ?? 'scratch_tmp/refstat.log',
    a.join(' ') + '\n',
  );
const strip = (g: any) =>
  JSON.stringify(g)
    .replace(/"psi":[0-9.]+,?/g, '')
    .replace(/"raw":\[[^\]]*\],?/g, '');
it('refstat', () => {
  const truth = anchorWhite(drawTruth(priorModel(), 5), 4, 2000);
  const plan = GEO === 'old' ? undefined : cmykwPlan();
  const sim = simulateObs({ truth, photons: 500, ...(plan ? { plan } : {}) });
  const seen = new Map<string, number>();
  for (const o of sim.obs) {
    const k =
      `${o.photo}:${o.feature} sample ${strip({ ...o.geometry })} K ${strip(o.ref?.k)} W ${strip(o.ref?.w)}`
        .replace(/"comps":\[[0-2]\],"ratios":\[1\]/g, 'X')
        .replace(/"comps":\[[0-9,]+\],"ratios":\[[0-9.,]+\]/g, 'MIX');
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  log(`== ${GEO}`);
  for (const [k, n] of [...seen].sort()) log(`  ${n}x ${k}`);
});
