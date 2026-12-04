// Pre-registered flat-top predictions of the wide-pins plate with the topGeom fix (6 mm cavity over the K|W cores),
// written BEFORE any photo exists. Run from app/ through a throwaway vitest file (the plan needs vite asset imports):
//   it('gen', async () => { await import('../../data/measurements/calv3_predict_topgeom'); }, 600000)
// Writes "P3C calibration plate v3 (draft) - predictions (wide pins, topGeom fix).{md,json}" into $OUT (default data/measurements).
// Uses the v2 kernel (predictObs) with the shipped model_cone.json as a v2 cavity-interior model; the old (10 mm cavity)
// geometry is the same observation with gap 10. Only the flat-top column differs from the wide-pins file.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execSync } from 'node:child_process';
import {
  shippedModel,
  labOfLin,
  deltaE00,
} from '../../app/scripts/benchLib.ts';
import { v1ToV2 } from '../../app/src/lib/lightmodel/v2/model.ts';
import { predictObs } from '../../app/src/lib/lightmodel/v2/predict.ts';
import { linToHex, type RGB } from '../../app/src/lib/color.ts';
import { buildObservationsV3 } from '../../app/src/lib/calibration/v3/observations.ts';
import { layoutBoxes } from '../../app/src/lib/calibration/v3/layout.ts';
import { pinPlace } from '../../app/src/lib/calibration/v3/pins.ts';
import {
  cmykwPlan,
  sceneCamera,
} from '../../app/src/lib/calibration/v3/synth.ts';
import type {
  MeasuredV3,
  ObsGeometry,
} from '../../app/src/lib/calibration/v3/types.ts';

const OUT = process.env.OUT ?? join(import.meta.dirname);
const PHOTONS = 20000,
  SEED = 7,
  WHITE = 0.85;
const plan = cmykwPlan();
const m = { ...v1ToV2(shippedModel()), interior: { kind: 'cavity' as const } };
const T: MeasuredV3[] = plan.pieces.flatMap((pc, piece) => {
  if (!pc.photos.includes('T')) return [];
  const { cam } = sceneCamera(plan, 'T', { piece });
  const boxes = layoutBoxes(plan, 'T', undefined, piece);
  const readings = boxes.map((b) => {
    const v =
      b.feature.startsWith('pin') && pinPlace(plan, b.unit ?? 0).colour === 'K'
        ? 0.02
        : 0.3;
    return {
      id: b.id,
      lin: [v, v, v] as RGB,
      n: 100,
      clipFrac: 0,
      crushFrac: 0,
      spread: 0.02,
    };
  });
  return [{ piece, camera: cam, readings, features: boxes, issues: [] }];
});
const { obs } = buildObservationsV3(plan, { T }, {});
const tops = obs.filter((o) => o.feature === 'top');
const ref = tops[0].ref!.w;
const wref = predictObs(m, ref.recipe, ref.geometry, {
  photons: PHOTONS,
  seed: SEED,
}).value;
const norm = (v: RGB): RGB => v.map((x, c) => (x / wref[c]) * WHITE) as RGB;
const withGap = (g: ObsGeometry, gap: number): ObsGeometry => {
  const b = g.backing;
  if (!('kind' in b) || b.kind !== 'cavity') throw new Error('cavity expected');
  return { ...g, backing: { ...b, gap } };
};
const gapNew = (() => {
  const b = tops[0].geometry.backing;
  return 'kind' in b && b.kind === 'cavity' ? b.gap : NaN;
})();
const fmt = (lin: RGB) => ({
  lin: lin.map((x) => +x.toFixed(5)),
  lab: labOfLin(lin).map((x) => +x.toFixed(2)),
  hex: linToHex(lin),
});
/** The printed column under the top window: cavity over the 1 mm floor, then a 4 mm core (the window straddles the K and W
 * halves equally: 3.25 mm each), the K base and the paper. The 1D kernel has no side-by-side columns, so the prediction is
 * the mean of the two columns in linear light. */
const column = (g: ObsGeometry, core: number): ObsGeometry => {
  const b = g.backing;
  if (!('kind' in b) || b.kind !== 'cavity') throw new Error('cavity expected');
  return {
    ...g,
    backing: {
      ...b,
      then: { kind: 'solid', material: core, thickness: 4, then: b.then },
    },
  };
};
const kc = plan.refK - 1,
  wc = plan.refW - 1;
const run = (o: (typeof tops)[number], g: ObsGeometry): RGB =>
  predictObs(m, o.recipe, g, { photons: PHOTONS, seed: SEED }).value;
const rows = tops.map((o) => {
  const pk = run(o, column(o.geometry, kc)),
    pw = run(o, column(o.geometry, wc));
  const nw = norm(pk.map((x, c) => 0.5 * (x + pw[c])) as RGB);
  const gap6 = norm(run(o, o.geometry));
  const od = norm(run(o, withGap(o.geometry, 10)));
  return {
    id: o.id,
    recipe: o.recipe,
    new: fmt(nw),
    old_gap10: fmt(od),
    gap6_only: fmt(gap6),
    dE00_shift: +deltaE00(labOfLin(nw), labOfLin(od)).toFixed(2),
    dE00_gap_only: +deltaE00(labOfLin(gap6), labOfLin(od)).toFixed(2),
  };
});
const sh = rows.map((r) => r.dE00_shift).sort((a, b) => a - b);
const median = (sh[(sh.length - 1) >> 1] + sh[sh.length >> 1]) / 2;
const sh2 = (c: string) =>
  execSync(c, { cwd: join(import.meta.dirname, '..', '..') })
    .toString()
    .trim();
const meta = {
  title:
    'P3C calibration plate v3 (draft, wide pins, topGeom fix): pre-registered flat-top predictions',
  written: '2026-12-03',
  statement:
    'Written before any photo of this print exists. Locked test set: nothing may be tuned or edited after the first photo is seen.',
  base_commit: sh2('git rev-parse HEAD'),
  topGeom: `cavity gap ${gapNew} mm (zTop - zW1 - 2 x 1.0 mm shell) over a 1 mm floor of the unit recipe; the first draft used 10 mm. The prediction here also puts the 4 mm K|W cores under the floor (mean of the K and W columns); the app's topGeom has the gap only`,
  model:
    'shipped model_cone.json as v2 (cavity interior, black patch), 20000 photons per channel, seed 7',
  normalisation: 'lin / lin(W pin top, solid W 12 mm) x 0.85',
  median_dE00_shift_old_vs_new: median,
  max_dE00_gap_only_shift: Math.max(...rows.map((r) => r.dE00_gap_only)),
  max_dE00_shift: sh[sh.length - 1],
  min_dE00_shift: sh[0],
};
writeFileSync(
  join(OUT, 'calv3_predictions_wide_pins_topgeom_fix.json'),
  JSON.stringify({ meta, rows }, null, 1),
);
const f = (v: { lab: number[]; hex: string }) => `${v.lab.join(' ')} ${v.hex}`;
let md =
  `# P3C calibration plate v3 (draft, wide pins, topGeom fix): pre-registered flat-top predictions\n\n` +
  `- **Written before any photo of this print exists. Locked test set: nothing may be tuned or edited after the first photo is seen.**\n` +
  `- **Base commit:** \`${meta.base_commit}\` (the topGeom fix is in the working tree of the commit that adds this file). Date 2026-12-03. Generator \`data/measurements/calv3_predict_topgeom.ts\`.\n` +
  `- **What changed:** the flat-top observation (\`topGeom\`, app/src/lib/calibration/v3/observations.ts) assumed a 10 mm cavity from the K base up; the printed column is a ${gapNew} mm cavity (z 6 to 12) under the 1 mm top shell, over the 1 mm floor and the K|W cores (project/research/lateral-leakage.md). Everything else (face, roof, skin, wedge, references) is unchanged from \`P3C calibration plate v3 (draft) - predictions (wide pins)\`, whose numbers come from the v1 kernel and do not use topGeom; they stay valid as written. **This file gives the v2-kernel flat-top prediction (the one the plate fit scores) with the fix, next to the same prediction with the old 10 mm cavity.**\n` +
  `- **Model:** ${meta.model}. Normalisation: ${meta.normalisation}. The cavity gap itself has no effect in the laterally infinite 1D kernel (gap-only shift max ${meta.max_dE00_gap_only_shift} ΔE00); what the old geometry got wrong is what lies below the floor, so the prediction below uses the printed column: 4 mm K or W core, K base, paper, the mean of the two in linear light (the window straddles both halves equally). The app's single-column topGeom cannot express that; the box-geometry kernel of the lateral-leakage plan can.\n` +
  `- **Shift old vs new:** median ΔE00 ${median.toFixed(2)}, min ${sh[0]}, max ${sh[sh.length - 1]}.\n\n` +
  `| Observation | flat top, printed column, Lab D65, hex | old (10 mm cavity, K base only) | ΔE00 |\n|---|---|---|---|\n`;
for (const r of rows)
  md += `| ${r.id} | ${f(r.new)} | ${f(r.old_gap10)} | ${r.dE00_shift} |\n`;
writeFileSync(join(OUT, 'calv3_predictions_wide_pins_topgeom_fix.md'), md);
console.log(
  'median shift',
  median,
  'min',
  sh[0],
  'max',
  sh[sh.length - 1],
  'n',
  rows.length,
);
