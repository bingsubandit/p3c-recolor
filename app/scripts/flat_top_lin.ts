// Flat-top candidate (c): the table of recipes.json with `top_lin` added, from the shipped optics (model_cone.json)
// in the planar top geometry (adding-doubling, exact; `topLinV2`). The v1 walls are not touched.
//   npx tsx scripts/flat_top_lin.ts [out.json]      (default: ../project/research/flat-top-candidate-c/recipes_top_lin.json)
// Mapping (no new constants): the same RTE parameters (mut, albedo, g = 0, ri) as the v1 model; every term that only
// the fitted v2 model has takes its null value: black model 'physical' with NO_BLACK (no black patch), deposit 0 (no
// per-visit deposit), no interface reflectances. The top stack is the printed one: ascending slot upward in z, the
// highest slot on top, which is what Bambu slices (docs/bambu-studio-notes.md, "Top layer of a static mixed slot").
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import modelJson from '../tests/fixtures/historical/model_cone.json' with { type: 'json' };
import { modelFromJson, type ModelJson } from '../src/lib/lightmodel/model.ts';
import { topLinV2 } from '../src/lib/lightmodel/bakeCoreV2.ts';
import { v1ToV2 } from '../src/lib/lightmodel/v2/model.ts';
import { NO_BLACK } from '../src/lib/lightmodel/v2/materials.ts';
import type { ModelV2 } from '../src/lib/lightmodel/v2/types.ts';

/** The shipped optics in the v2 engine with every v2-only term at its null value (walls: the v1 mirror interior; tops always use the physical chain). */
export const flatTopModel = (): ModelV2 => ({
  ...v1ToV2(modelFromJson(modelJson as unknown as ModelJson)),
  blackModel: 'physical',
  black: { ...NO_BLACK },
  deposit: 0,
});

if (process.argv[1]?.endsWith('flat_top_lin.ts')) {
  const SRC = new URL(
    '../tests/fixtures/historical/recipes.json',
    import.meta.url,
  );
  const OUT =
    process.argv[2] ??
    '../project/research/flat-top-candidate-c/recipes_top_lin.json';
  const table = JSON.parse(readFileSync(SRC, 'utf8'));
  const m = flatTopModel();
  for (const r of table.recipes) {
    // adding-doubling is deterministic; the photon count and seed are only used if a stack were not exactly solvable
    r.top_lin = topLinV2(
      m,
      r.c.map((c: number) => c - 1),
      r.r,
      20000,
      7,
    );
  }
  table.version += ' + top_lin: shipped optics, planar top (candidate c)';
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(table));
  console.log('wrote', OUT, table.recipes.length, 'recipes');
}
