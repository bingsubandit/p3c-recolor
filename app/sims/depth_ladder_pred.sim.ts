// Pre-registered predictions of the depth-ladder print (project/test-prints/depth-ladder/): face colour of a
// 10 x 10 mm Y or W cell of depth 3, 6, 10, 20 mm under three wall-backing models, with the shipped v1 optics
// ({...v1ToV2(m), interior: cavity, blackModel:'physical', black: NO_BLACK, deposit: 0}, as sims/slimdepth_ad.sim.ts).
// Run: SIM_OUT=<dir> npx vitest run -c sims/vitest.sims.config.ts sims/depth_ladder_pred.sim.ts
import { it } from 'vitest';
import fs from 'node:fs';
import { shippedModel } from '../scripts/benchLib';
import { v1ToV2 } from '../src/lib/lightmodel/v2/model';
import { NO_BLACK } from '../src/lib/lightmodel/v2/materials';
import { bakeGeometry } from '../src/lib/lightmodel/v2/backing';
import { buildKernelInput } from '../src/lib/lightmodel/v2/predict';
import { adValue } from '../src/lib/lightmodel/v2/ad';
import { linToHex, linToLab, deltaE00 } from '../src/lib/color';
import type { ObsGeometry, RecipeRef } from '../src/lib/lightmodel/v2/types';

const CELLS: [string, number[], number[]][] = [
  ['Y', [2], [1]],
  ['W', [4], [1]],
];
const DEPTHS = [3, 6, 10, 20];
const FACE_W = 10; // lateral size of the enclosure box = the cell face width, mm
const WALL = 1.26; // 3 loops of 0.42
const print = {
  wallLoops: 3,
  lineWidth: 0.42,
  topShellLayers: 5,
  bottomShellLayers: 3,
  layer: 0.2,
};
it('depth ladder predictions', () => {
  const m = {
    ...v1ToV2(shippedModel()),
    interior: { kind: 'cavity' as const },
    blackModel: 'physical' as const,
    black: { ...NO_BLACK },
    deposit: 0,
  };
  const val = (rec: RecipeRef, g: ObsGeometry) =>
    [0, 1, 2].map(
      (ch) => adValue(buildKernelInput(m, rec, g, ch, 1, 7).input).value,
    ) as [number, number, number];
  const models: Record<string, (rec: RecipeRef, D: number) => ObsGeometry> = {
    cavity: (rec, D) =>
      bakeGeometry(m, rec, 90, {
        ...print,
        infillDensity: 0,
        partThickness: D,
      }),
    planar5: (rec, D) =>
      bakeGeometry(m, rec, 90, {
        ...print,
        infillDensity: 0.05,
        partThickness: D,
      }),
    box: (rec, D) =>
      ({
        mode: 'face',
        theta: 90,
        psi: 0,
        depth: WALL,
        layer: 0.2,
        backing: {
          kind: 'enclosure',
          recipe: rec,
          size: FACE_W,
          height: Math.max(0, D - 2 * WALL),
          wallDepth: WALL,
          bottomDepth: WALL,
          bottomFace: true,
          density: 0.05,
          lineWidth: 0.42,
          then: { kind: 'escape' },
        },
      }) as ObsGeometry,
  };
  const out: Record<string, unknown> = {
    optics:
      'shipped v1 via v1ToV2, interior cavity, blackModel physical, NO_BLACK, deposit 0; adValue, seed 7',
    faceMm: FACE_W,
    depths: DEPTHS,
    cells: {},
  };
  const txt: string[] = [];
  for (const [name, comps, ratios] of CELLS) {
    const rec = { comps, ratios };
    for (const [mn, gf] of Object.entries(models)) {
      const labs = DEPTHS.map((D) => linToLab(val(rec, gf(rec, D))));
      const lins = DEPTHS.map((D) => val(rec, gf(rec, D)));
      const key = `${name}_${mn}`;
      (out.cells as Record<string, unknown>)[key] = {
        cell: name,
        model: mn,
        perDepth: DEPTHS.map((D, i) => ({
          depth: D,
          lin: lins[i],
          hex: linToHex(lins[i]),
          lab: labs[i],
        })),
        dE00_vs_20: DEPTHS.map((D, i) => ({
          depth: D,
          dE00: deltaE00(labs[i], labs[3]),
        })),
        dE00_6_vs_20: deltaE00(labs[1], labs[3]),
        rule_use6: deltaE00(labs[1], labs[3]) < 0.75,
      };
      txt.push(
        `${key.padEnd(10)} ` +
          DEPTHS.map(
            (D, i) =>
              `D${D}: ${linToHex(lins[i])} L${labs[i][0].toFixed(2)} dE20=${deltaE00(labs[i], labs[3]).toFixed(2)}`,
          ).join(' | '),
      );
    }
  }
  const dir = process.env.SIM_OUT ?? '.';
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(`${dir}/predictions.json`, JSON.stringify(out, null, 1));
  fs.writeFileSync(`${dir}/predictions.txt`, txt.join('\n') + '\n');
  console.log(txt.join('\n'));
});
