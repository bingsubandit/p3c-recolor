// Merge of the s5_band shards: per fixture, per (material, channel) the multiset of decisions over the 20 seed sets, the
// flips (both 'fit' and 'keep' occur), the other mixtures, and the state-level summary. Pre-declared rule:
// project/research/s5-band-prereg-2026-12-16.md.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.env.SHARDS;
const out = process.env.SIM_OUT;
const shards = readdirSync(dir)
  .filter((f) => f.startsWith('s5band_') && f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
const result = {};
for (const set of ['cmykw', 'eight']) {
  const runs = shards
    .filter((s) => s.set === set)
    .flatMap((s) => s.runs)
    .sort((a, b) => a.k - b.k);
  if (!runs.length) continue;
  const params = [];
  runs[0].materials.forEach((m, mi) =>
    m.mut.forEach((_, c) => {
      const decisions = runs.map((r) => r.materials[mi].mut[c].decision);
      const count = (d) => decisions.filter((x) => x === d).length;
      const cand = runs[0].materials[mi].mut[c].candidate;
      params.push({
        material: m.name,
        channel: c,
        candidate: cand,
        fit: count('fit'),
        keep: count('keep'),
        borderline: count('borderline'),
        flip: count('fit') > 0 && count('keep') > 0,
        fitBorderline:
          count('fit') > 0 && count('borderline') > 0 && count('keep') === 0,
        keepBorderline:
          count('keep') > 0 && count('borderline') > 0 && count('fit') === 0,
        meanD: decisions.length
          ? runs.reduce((s, r) => s + r.materials[mi].mut[c].D, 0) / runs.length
          : NaN,
        growthSeeds: runs.filter((r) => r.materials[mi].mut[c].growth).length,
      });
    }),
  );
  const calibratedSets = new Set(runs.map((r) => r.calibrated.join(',')));
  result[set] = {
    seedSets: runs.length,
    seeds: runs.map((r) => r.seed),
    flips: params
      .filter((p) => p.flip)
      .map((p) => `${p.material} ch${p.channel}`),
    nFlips: params.filter((p) => p.flip).length,
    nFitBorderline: params.filter((p) => p.fitBorderline).length,
    nKeepBorderline: params.filter((p) => p.keepBorderline).length,
    calibratedSets: [...calibratedSets],
    meanSeconds: runs.reduce((s, r) => s + r.seconds, 0) / runs.length,
    params,
  };
}
writeFileSync(join(out, 's5band_result.json'), JSON.stringify(result, null, 1));
for (const [set, r] of Object.entries(result)) {
  console.log(
    `${set}: ${r.seedSets} seed sets, flips ${r.nFlips} ${JSON.stringify(r.flips)}, fit/borderline mixes ${r.nFitBorderline}, keep/borderline mixes ${r.nKeepBorderline}, distinct calibrated sets ${r.calibratedSets.length}, mean ${r.meanSeconds.toFixed(0)} s`,
  );
  for (const p of r.params.filter((q) => q.candidate))
    console.log(
      `  ${p.material} ch${p.channel}: fit ${p.fit} keep ${p.keep} borderline ${p.borderline}${p.flip ? '  FLIP' : ''}`,
    );
}
