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
    process.env.OUT ?? 'scratch_tmp/obsstat.log',
    a.join(' ') + '\n',
  );
it('obsstat', () => {
  const prior = priorModel();
  const truth = anchorWhite(drawTruth(prior, 5), 4, 4000);
  let plan: any;
  if (GEO === 'pins15')
    plan = cmykwPlan(0.42, { pinw: 1.5, pinLayout: 'pairs' } as any);
  else plan = GEO === 'old' ? undefined : cmykwPlan();
  const sim = simulateObs({
    truth,
    photons: 1000,
    noise: 0.004,
    ...(plan ? { plan } : {}),
  });
  const by = new Map<string, number[]>();
  for (const o of sim.obs) {
    const k = `${o.photo}:${o.feature}:${o.ref ? 'ref' : 'noref'}${o.refModelDependent ? ':md' : ''}`;
    by.set(k, [...(by.get(k) ?? []), o.sigma]);
  }
  log(`== ${GEO} obs ${sim.obs.length} dropped ${sim.dropped.length}`);
  for (const [k, s] of [...by].sort()) {
    s.sort((a, b) => a - b);
    log(
      `  ${k} n ${s.length} sigma med ${s[s.length >> 1].toFixed(3)} min ${s[0].toFixed(3)} max ${s[s.length - 1].toFixed(3)}`,
    );
  }
  const reasons = new Map<string, number>();
  for (const d of sim.dropped)
    reasons.set(
      d.reason.slice(0, 50),
      (reasons.get(d.reason.slice(0, 50)) ?? 0) + 1,
    );
  for (const [k, v] of reasons) log(`  dropped ${v}: ${k}`);
  // sample geometry and ref geometries
  const ex = sim.obs
    .filter((o) => o.feature === 'wall' && o.ref)
    .slice(0, 1)
    .concat(sim.obs.filter((o) => o.feature !== 'wall' && o.ref).slice(0, 3));
  for (const o of ex)
    log(
      `  ex ${o.id} ${o.feature} rec ${JSON.stringify(o.recipe)} geo ${JSON.stringify(o.geometry).slice(0, 300)} | refK ${JSON.stringify(o.ref!.k).slice(0, 300)}`,
    );
});
