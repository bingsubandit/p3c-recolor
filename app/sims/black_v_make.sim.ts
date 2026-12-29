// Print V files: the Bambu 3mf (app exporter path), legend.md and windows.json.
// Env: OUT=<dir> (default scratch_tmp). Run: npx vitest run -c sims/vitest.sims.config.ts sims/black_v_make.sim.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import {
  buildBlackV,
  planForActiveBed,
} from '../src/lib/calibration/blackV/build';
import { blackVLegendMarkdown } from '../src/lib/calibration/blackV/legend';
import { blackVWindows, labelOf } from '../src/lib/calibration/blackV/plan';

it('make print V files', async () => {
  // the head-count printer profile is gone (6a93050f): only the default 5-head print can be made
  if (Number(process.env.HEADS ?? 5) !== 5)
    throw new Error('HEADS is not supported');
  const plan = planForActiveBed();
  const r = await buildBlackV(plan);
  const dir = process.env.OUT ?? 'scratch_tmp';
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'P3C black print V (app export).3mf'), r.bytes);
  writeFileSync(
    join(dir, 'legend.md'),
    blackVLegendMarkdown(
      plan,
      r.mixed.map((m) => ({ slot: m.slot, recipe: labelOf(m.recipe) })),
    ),
  );
  writeFileSync(
    join(dir, 'windows.json'),
    JSON.stringify(
      blackVWindows(plan).map((w) => ({
        id: w.id,
        piece: w.piece,
        pieceId: plan.pieces[w.piece].id,
        photo: w.photo,
        feature: w.feature,
        stat: w.stat,
        widthMm: w.widthMm,
        corners3dMm: w.corners3dMm,
        refs: w.refs,
        unit: w.unit,
        backing: w.backing,
        depthMm: w.depthMm,
        split: w.split,
      })),
      null,
      1,
    ),
  );
  console.log(r.parts.length, 'parts', r.bytes.length, 'bytes');
});
