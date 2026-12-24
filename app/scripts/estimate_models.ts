// Writes the validation models of the print estimate as app exports: NAME.3mf. Run (from app/):
//   npx vite-node scripts/estimate_models.ts OUTDIR
// Then slice them: python3 scripts/estimate_slice.py OUTDIR (docs/print-estimates.md).
import { mkdirSync, writeFileSync } from 'node:fs';
import { exportP3C } from '../src/lib/threemf/export';
import { buildJobs } from './estimateModels';

const out = process.argv[2];
if (!out) throw new Error('usage: estimate_models.ts OUTDIR');
mkdirSync(out, { recursive: true });
const { jobs, cardBytes } = await buildJobs();
for (const j of jobs) {
  const bytes =
    j.name === 'slim_card'
      ? cardBytes
      : await exportP3C(j.model, j.asg, { projectOverrides: j.overrides });
  writeFileSync(`${out}/${j.name}.3mf`, bytes);
  console.log(j.name, bytes.length, j.model.usedExtruders.length, 'colours');
}
