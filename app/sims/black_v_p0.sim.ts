// Print V, shipped-model predictions (variant P0 of plan 5.3): the shipped optics (model_cone.json as v2) with the x3
// patch black model, for every readout window of print V. Written BEFORE any photo of V exists (fresh test set).
// PMODE=shard (default): SHARD=i/n, PHOTONS (default 400000): predicts the unique kernels with index % n == i (two seeds
//   each) and prints one `PRED {json}` line per kernel (the log carries the numbers).
// PMODE=merge: PRED_FILE=<concatenated PRED lines>, OUT=<dir>, APP_COMMIT, WRITTEN: writes predictions-P0.json and .md.
// PMODE=local: all in one process (small PHOTONS for a smoke test); same outputs as merge.
// Run: npx vitest run -c sims/vitest.sims.config.ts sims/black_v_p0.sim.ts --silent=false
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { planBlackV } from '../src/lib/calibration/blackV/plan';
import {
  PHOTON_SEEDS,
  predictUnique,
  shippedV2,
  summary,
  type Pred,
} from './plateALib';
import {
  assembleRows,
  predictWindows,
  uniqueKernels,
  type PredMap,
  type RefRow,
  type WindowRow,
} from './blackVLib';

const MODE = process.env.PMODE ?? 'shard';
const PHOTONS = Number(process.env.PHOTONS ?? 400000);
const sha = (s: string) =>
  createHash('sha1').update(s).digest('hex').slice(0, 12);

it('shard', () => {
  if (MODE !== 'shard') return;
  const [si, sn] = (process.env.SHARD ?? '0/1').split('/').map(Number);
  const m = shippedV2();
  uniqueKernels(planBlackV()).forEach((u, idx) => {
    if (idx % sn !== si) return;
    const t = Date.now();
    const { map, seedSpread } = predictUnique(
      m,
      [u.kernel as never],
      PHOTONS,
      PHOTON_SEEDS,
    );
    const p = map.get(u.key)!;
    console.log(
      'PRED ' +
        JSON.stringify({
          idx,
          h: sha(u.key),
          photons: PHOTONS,
          seeds: PHOTON_SEEDS,
          value: p.value,
          sd: p.sd,
          spread: seedSpread.get(u.key),
          ms: Date.now() - t,
        }),
    );
  });
}, 21_600_000);

function write(
  rows: WindowRow[],
  refs: RefRow[],
  uniquePredictions: number,
  photons: number,
  runSeconds?: number,
) {
  const m = shippedV2();
  const plan = planBlackV();
  const sh = (c: string) => execSync(c).toString().trim();
  const modelPath = join(
    import.meta.dirname,
    '..',
    'src',
    'assets',
    'model_cone.json',
  );
  const noise = rows.map((r) => r.noiseFloorDE00);
  const meta = {
    title:
      'Print V (black physics plan 5.2): pre-registered predictions of the shipped model, variant P0',
    written: process.env.WRITTEN ?? '2026-12-06',
    statement:
      'Written before any photo of print V exists. Fresh test set: nothing may be tuned or edited after the first photo is seen. The general-model predictions (G0, G1, G2, P0r) come after the V1 windows are measured and are not in this file.',
    variant: 'P0',
    appCommit: process.env.APP_COMMIT ?? sh('git rev-parse HEAD'),
    modelFile: 'app/tests/fixtures/historical/model_cone.json',
    modelSha256: createHash('sha256')
      .update(readFileSync(modelPath))
      .digest('hex'),
    model:
      'v1ToV2(modelFromJson(model_cone.json)) with interior cavity and the x3 patch black model (DEFAULT_BLACK_MODEL "patch"), as the app predicts before calibration; no deposit, no interface reflectance',
    blackModel: m.blackModel,
    photons,
    seeds: PHOTON_SEEDS,
    camera: 'level and square (psi 0) for F and T',
    noiseDraws: 400,
    noiseFloorMedianDE00: +summary(noise).median.toFixed(3),
    noiseFloorMaxDE00: +Math.max(...noise).toFixed(3),
    uniquePredictions,
    windows: rows.length,
    splitRule:
      'plan 5.0: single-filament units and white-partner K mixes are fit (V1: C, Y, W, K10W90); every other recipe is held out (V2: K10C90, K10Y90, C10W90)',
    plan: {
      origin: plan.origin,
      pieces: plan.pieces.map((p) => ({
        id: p.id,
        split: p.split,
        units: p.units.length,
        pins: p.pins.length,
      })),
    },
    ...(runSeconds !== undefined ? { runSeconds } : {}),
  };
  const outDir = process.env.OUT ?? 'scratch_tmp';
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    join(outDir, 'predictions-P0.json'),
    JSON.stringify({ meta, observations: rows, references: refs }, null, 1),
  );
  const f = (v: { lab: number[]; hex: string }) =>
    `${v.lab.join(' ')} ${v.hex}`;
  let md = `# Print V: predictions of the shipped model (P0)\n\nWritten before any photo of print V exists. Shipped optics (\`model_cone.json\`, sha256 \`${meta.modelSha256}\`) with the x3 patch black model, no deposit, no interface reflectance. App commit \`${meta.appCommit}\`. ${photons} photons per channel, seeds ${PHOTON_SEEDS.join(', ')}, level and square camera.\n\nValue = the sample on the model's footing (what the measured value is compared with after pair normalisation against the K and W references of the window). Lab D65, hex; q = (sample - K ref) / (W ref - K ref), r g b; floor = median kernel-noise dE00 of the pipeline (${meta.noiseDraws} draws; median over windows ${meta.noiseFloorMedianDE00}, max ${meta.noiseFloorMaxDE00}); spread = dE00 between the two seeds. Split: fit = V1, heldout = V2 (see legend.md).\n\n`;
  for (const cls of ['skin', 'tile'] as const) {
    md += `## ${cls === 'skin' ? 'Vertical skins (photo F)' : 'Flat tiles (photo T)'}\n\n| Id | Piece | Recipe | ${cls === 'skin' ? 'Loops' : 'Tile mm'} | Backing | Split | Lab, hex | q r g b | floor | spread |\n|---|---|---|---|---|---|---|---|---|---|\n`;
    for (const x of rows.filter((r) => r.feature === cls))
      md += `| ${x.id} | ${x.pieceId} | ${x.label} | ${cls === 'skin' ? x.loops : x.depthMm} | ${x.backing} | ${x.split} | ${f(x.sample)} | ${x.qPred.join(' ')} | ${x.noiseFloorDE00} | ${x.seedSpreadDE00} |\n`;
    md += '\n';
  }
  md +=
    '## References (predicted reading of each reference window)\n\n| Id | Backing | hex | lin r g b |\n|---|---|---|---|\n';
  for (const r of refs)
    md += `| ${r.id} | ${r.backing} | ${r.hex} | ${r.lin.join(' ')} |\n`;
  writeFileSync(join(outDir, 'predictions-P0.md'), md + '\n');
  console.log(JSON.stringify(meta));
}

it('merge', () => {
  if (MODE !== 'merge') return;
  const plan = planBlackV();
  const byH = new Map<string, Pred & { spread: number; photons: number }>();
  for (const l of readFileSync(process.env.PRED_FILE!, 'utf8').split('\n')) {
    const mm = l.match(/PRED (\{.*\})/);
    if (!mm) continue;
    const r = JSON.parse(mm[1]);
    byH.set(r.h, {
      value: r.value,
      sd: r.sd,
      spread: r.spread,
      photons: r.photons,
    });
  }
  const map: PredMap = new Map();
  const spread = new Map<string, number>();
  const photons = new Set<number>();
  for (const u of uniqueKernels(plan)) {
    const p = byH.get(sha(u.key));
    if (!p) throw new Error(`missing prediction ${sha(u.key)}`);
    map.set(u.key, p);
    spread.set(u.key, p.spread);
    photons.add(p.photons);
  }
  if (photons.size !== 1) throw new Error('mixed photon counts');
  const { rows, refs } = assembleRows(plan, map, spread);
  write(rows, refs, map.size, [...photons][0]);
}, 3_600_000);

it('local', () => {
  if (MODE !== 'local') return;
  const t0 = Date.now();
  const { rows, refs, uniquePredictions } = predictWindows(
    shippedV2(),
    planBlackV(),
    PHOTONS,
  );
  write(
    rows,
    refs,
    uniquePredictions,
    PHOTONS,
    Math.round((Date.now() - t0) / 1000),
  );
}, 3_600_000);
