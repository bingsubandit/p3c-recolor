import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { load } from '../src/lib/threemf/load';
import { solve, emptyState, surfaceAreas } from '../src/lib/palette';
import { assignmentFor } from '../src/lib/optimizer';
import { buildStrip, stripLegendMarkdown } from '../src/lib/strip';

const model = await load(
  readFileSync('/home/claude/fs-app/reference/samples/sea_slug_H2C.3mf'),
);
const targets = Object.fromEntries(
  model.usedExtruders.map((e) => [e, model.sourcePalette[e - 1]]),
);
const areas = surfaceAreas(
  model.positions,
  model.states,
  model.usedExtruders[0],
);
const st = {
  ...emptyState(model.usedExtruders, targets),
  threshold: 10,
  cap: 6,
};
const sol = solve(st, areas);
const assignments = model.usedExtruders.map((e) =>
  assignmentFor(e, sol.recipes[e]),
);
const { bytes, plan } = await buildStrip(assignments);
mkdirSync('/home/claude/fs-app/out', { recursive: true });
writeFileSync('/home/claude/fs-app/out/slug_palette_strip.3mf', bytes);
writeFileSync(
  '/home/claude/fs-app/out/slug_palette_strip_legend.md',
  stripLegendMarkdown(plan, 'sea_slug'),
);
console.log('wrote', bytes.length, 'bytes,', plan.nubs.length, 'nubs');
