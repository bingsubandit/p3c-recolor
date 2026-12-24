// Dumps what the estimate computes for every validation model (per-layer extrusion time, passes, changes, model
// grams) next to the Studio CLI result, as DUMP.json for scripts/estimate_fit.py. Run (from app/):
//   npx vite-node scripts/estimate_dump.ts SLICEDIR DUMP.json
// SLICEDIR holds NAME.cli.json from scripts/estimate_slice.py.
import { readFileSync, writeFileSync } from 'node:fs';
import { estimatePrint, processOf, FIT } from '../src/lib/printEstimate';
import { getActivePrinter, templateOf } from '../src/lib/printers';
import { buildJobs } from './estimateModels';

const [dir, out] = process.argv.slice(2);
if (!dir || !out) throw new Error('usage: estimate_dump.ts SLICEDIR DUMP.json');
const { jobs } = await buildJobs();
const settings = templateOf(getActivePrinter()).settings as Record<
  string,
  unknown
>;
const rows = jobs.map((j) => {
  const cli = JSON.parse(readFileSync(`${dir}/${j.name}.cli.json`, 'utf8'));
  const raw = j.model.raw as { settings?: Record<string, string> };
  const recipes: Record<number, (typeof j.asg)[number]['recipe']> = {};
  for (const a of j.asg) recipes[a.sourceExtruder] = a.recipe;
  const e = estimatePrint({
    positions: j.model.positions,
    states: j.model.states,
    fallback: j.model.usedExtruders[0] ?? 1,
    recipes,
    groupKinds: j.model.groupKinds,
    process: processOf(settings, raw.settings ?? {}),
    constants: { ...FIT, wasteMm3: 0 },
  });
  return {
    name: j.name,
    fresh: !!j.fresh,
    layers: e.layers,
    switches: e.switches.total,
    modelGrams: e.modelGrams,
    layerSeconds: [...e.layerSeconds],
    layerPasses: [...e.layerPasses],
    switchesPerLayer: [...e.switches.perLayer],
    cli: {
      layers: cli.layers,
      changes: cli.toolchanges - 1, // the last T command unloads the filament at the end
      totalSeconds: cli.total_s,
      modelSeconds: cli.model_s,
      grams: cli.grams,
    },
  };
});
writeFileSync(out, JSON.stringify(rows));
console.log(rows.length, 'models ->', out);
