// Generates the models the print estimate is validated on (generated or bundled fixtures only, no third-party
// models) and writes each as an app export (`NAME.3mf`) plus `NAME.json` with the inputs the estimate needs.
// Used by estimate_models.ts (writes the 3MFs) and the estimate experiments. Then slice every 3MF with bambu-studio-cli and collect the
// results with scripts/estimate_collect.py (see docs/print-estimates.md).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { installNodeImageDecoder } from '../src/lib/textured/nodeImage';
import { convertSource, loadSource } from '../src/lib/textured';
import { load } from '../src/lib/threemf/load';
import { planCard, buildCardsPrint } from '../src/lib/calibration/card';
import { distinctMixes, tilePlate } from '../tests/mixedTiles';
import {
  estimatePrint,
  processOf,
  type PrintEstimate,
} from '../src/lib/printEstimate';
import { getActivePrinter, templateOf } from '../src/lib/printers';
import type { ColorAssignment, LoadedModel, Recipe } from '../src/lib/types';

const FIX = fileURLToPath(new URL('../tests/fixtures/files/', import.meta.url));
installNodeImageDecoder();

// a fixed cycle of recipes, so every model has solid, two-filament and three-filament colours
const CYCLE: Recipe[] = [
  { slots: [1], ratios: [1] },
  { slots: [2, 5], ratios: [0.3, 0.7] },
  { slots: [3], ratios: [1] },
  { slots: [1, 3, 5], ratios: [0.2, 0.3, 0.5] },
  { slots: [4, 5], ratios: [0.15, 0.85] },
  { slots: [2, 3], ratios: [0.5, 0.5] },
  { slots: [5], ratios: [1] },
  { slots: [1, 2, 4], ratios: [0.4, 0.4, 0.2] },
];
const cycle = (m: LoadedModel, shift = 0): ColorAssignment[] =>
  m.usedExtruders.map((e, i) => ({
    sourceExtruder: e,
    recipe: CYCLE[(i + shift) % CYCLE.length],
    previewHex: '#808080',
  }));

const read = (p: string) => new Uint8Array(readFileSync(FIX + p));
async function textured(files: string[], sizeMm: number, paletteSize: number) {
  const src = await loadSource(
    files.map((f) => ({ name: f.split('/').pop()!, data: read(f) })),
  );
  return convertSource(src, { sizeMm, paletteSize }).model;
}

export interface Job {
  name: string;
  model: LoadedModel;
  asg: ColorAssignment[];
  overrides?: Record<string, string>;
  /** made after the constants were fitted: never used to fit or to choose the method */
  fresh?: boolean;
}
export async function buildJobs(): Promise<{
  jobs: Job[];
  cardBytes: Uint8Array;
}> {
  const jobs: Job[] = [];
  const add = (
    name: string,
    model: LoadedModel,
    shift = 0,
    overrides?: Job['overrides'],
  ) => jobs.push({ name, model, asg: cycle(model, shift), overrides });

  add('painted_cube', await load(read('painted_cube.3mf')));
  add('unpainted_cube', await load(read('unpainted_cube.3mf')));
  add(
    'cube_obj_40',
    await textured(
      [
        'textured_cube_obj/cube.obj',
        'textured_cube_obj/cube.mtl',
        'textured_cube_obj/tex.png',
      ],
      40,
      4,
    ),
    1,
  );
  add('cube_glb_30', await textured(['textured_cube.glb'], 30, 4), 2);
  add('cube_ply_30', await textured(['cube_vertex_colors.ply'], 30, 6), 3);
  add('sphere_ply_40', await textured(['sphere_vertex_colors.ply'], 40, 8));
  add('sphere_ply_70', await textured(['sphere_vertex_colors.ply'], 70, 12), 4);
  // single-colour models: the print time without any filament change
  const one = (m: LoadedModel, slot: number): ColorAssignment[] =>
    m.usedExtruders.map((e) => ({
      sourceExtruder: e,
      recipe: { slots: [slot], ratios: [1] },
      previewHex: '#808080',
    }));
  for (const [name, m, slot] of [
    [
      'sphere_ply_40_one',
      await textured(['sphere_vertex_colors.ply'], 40, 1),
      3,
    ],
    [
      'sphere_ply_70_one',
      await textured(['sphere_vertex_colors.ply'], 70, 1),
      1,
    ],
    [
      'cube_obj_60_one',
      await textured(
        [
          'textured_cube_obj/cube.obj',
          'textured_cube_obj/cube.mtl',
          'textured_cube_obj/tex.png',
        ],
        60,
        1,
      ),
      2,
    ],
    ['tiles_16_one', tilePlate(16), 3],
  ] as const)
    jobs.push({ name, model: m, asg: one(m, slot) });
  {
    // solid colours only (no mixed slot): Studio orders the filaments of a layer freely
    const m = await textured(['sphere_vertex_colors.ply'], 40, 4);
    const SOL = [1, 2, 3, 5];
    jobs.push({
      name: 'sphere_ply_40_solid',
      model: m,
      asg: m.usedExtruders.map((e, i) => ({
        sourceExtruder: e,
        recipe: { slots: [SOL[i % 4]], ratios: [1] },
        previewHex: '#808080',
      })),
    });
  }
  const card = await buildCardsPrint([planCard()]);
  jobs.push({ name: 'slim_card', model: card.model, asg: card.assignments });
  for (const n of [16, 40, 64]) {
    const m = tilePlate(n);
    jobs.push({ name: `tiles_${n}`, model: m, asg: distinctMixes(n) });
  }
  // the 64-tile file of the Studio report (89 min, 16.42 g): flush into infill and objects off
  jobs.push({
    name: 'limits64',
    model: tilePlate(64),
    asg: distinctMixes(64),
    overrides: { flush_into_infill: '0', flush_into_objects: '0' },
  });

  // fresh test models (Dec 13, after the constants were frozen): scored once
  for (const [name, m, shift] of [
    ['fresh_cube_ply_50', await textured(['cube_vertex_colors.ply'], 50, 8), 5],
    [
      'fresh_sphere_ply_55',
      await textured(['sphere_vertex_colors.ply'], 55, 6),
      6,
    ],
    ['fresh_cube_glb_45', await textured(['textured_cube.glb'], 45, 3), 7],
  ] as const)
    jobs.push({ name, model: m, asg: cycle(m, shift), fresh: true });
  return { jobs, cardBytes: card.bytes };
}

/** The estimate of a job the way the app computes it: template settings, object settings of the model, its mixes. */
export function estimateOf(j: Job): PrintEstimate {
  const raw = j.model.raw as { settings?: Record<string, string> };
  const recipes: Record<number, Recipe> = {};
  for (const a of j.asg) recipes[a.sourceExtruder] = a.recipe;
  return estimatePrint({
    positions: j.model.positions,
    states: j.model.states,
    fallback: j.model.usedExtruders[0] ?? 1,
    recipes,
    groupKinds: j.model.groupKinds,
    process: processOf(
      templateOf(getActivePrinter()).settings as Record<string, unknown>,
      raw.settings ?? {},
    ),
  });
}
