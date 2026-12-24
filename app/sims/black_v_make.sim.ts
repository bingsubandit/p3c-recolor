// Print V files: the Bambu 3mf (app exporter path), legend.md and windows.json.
// Env: OUT=<dir> (default scratch_tmp), HEADS=<n> print heads of the P3C (default 5; with 6 the 6th slot is not for colour). Run: npx vitest run -c sims/vitest.sims.config.ts sims/black_v_make.sim.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { p3cHeadsProfile, setActivePrinter } from '../src/lib/printers';
import {
  buildBlackV,
  planForActiveBed,
} from '../src/lib/calibration/blackV/build';
import { blackVLegendMarkdown } from '../src/lib/calibration/blackV/legend';
import { blackVWindows, labelOf } from '../src/lib/calibration/blackV/plan';

it('make print V files', async () => {
  const heads = Number(process.env.HEADS ?? 5);
  if (heads !== 5)
    setActivePrinter(
      p3cHeadsProfile(heads, {
        roles: Array.from({ length: heads }, (_, i) =>
          i < 5 ? 'colour' : 'other',
        ),
      }),
    );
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
