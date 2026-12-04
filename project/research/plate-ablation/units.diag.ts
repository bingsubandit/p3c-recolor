import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { cmykwPlan } from '../src/lib/calibration/v3/synth';
it('u', () => {
  const p = cmykwPlan();
  writeFileSync(
    'scratch_tmp/units.txt',
    p.units.map((u, i) => `${i}:${u.label}`).join(' ') +
      '\n' +
      JSON.stringify(p.wedge.map((w) => w.slot)) +
      '\n' +
      JSON.stringify(p.pieces),
  );
});
