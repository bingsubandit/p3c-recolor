// Pre-registered predictions for the P3C calibration plate v3 (draft), written BEFORE any photo exists.
// Run (from app/):  npx tsx ../data/measurements/calv3_predict.ts <outdir> [photons]
// Writes "P3C calibration plate v3 (draft) - predictions (wide pins).{md,json}" into outdir (3.0 mm pins, no bare W and K units:
// 18 units; pass `old` as the 4th argument for the first plate's 20 units and file name). Deterministic (fixed seeds).
// Uses scripts/benchLib.ts (shipped model_cone.json = calibrated; hex+TD prior = uncalibrated), exactly as
// scripts/bench_ours.ts does. mc.ts is only imported, never edited. Nothing here may be tuned after writing.
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BUILTIN_HEXES,
  BUILTIN_TDS,
  shippedModel,
  uncalibratedModel,
  labOfLin,
  deltaE00,
} from '../../app/scripts/benchLib.ts';
import {
  channelArrays,
  effectiveRatios,
  stack,
  type Model,
} from '../../app/src/lib/lightmodel/model.ts';
import { Rng, reflectSlope } from '../../app/src/lib/lightmodel/mc.ts';
import { linToHex, type RGB, type Lab } from '../../app/src/lib/color.ts';

const outDir = process.argv[2] ?? '.';
const PHOTONS = Number(process.argv[3]) || 20000;
const SEED = 7;
const SEED2 = 13; // repeat seed: MC noise estimate only
const C = 0,
  M = 1,
  Y = 2,
  K = 3,
  W = 4; // 0-based filament indices
const LEGACY = process.argv[4] === 'old';
const ALL_UNITS: [string, Record<number, number>][] = [
  ['C', { [C]: 1 }],
  ['C95K5', { [C]: 0.95, [K]: 0.05 }],
  ['C80K20', { [C]: 0.8, [K]: 0.2 }],
  ['M', { [M]: 1 }],
  ['M95K5', { [M]: 0.95, [K]: 0.05 }],
  ['M80K20', { [M]: 0.8, [K]: 0.2 }],
  ['Y', { [Y]: 1 }],
  ['Y95K5', { [Y]: 0.95, [K]: 0.05 }],
  ['Y80K20', { [Y]: 0.8, [K]: 0.2 }],
  ['W', { [W]: 1 }],
  ['K10W90', { [K]: 0.1, [W]: 0.9 }],
  ['K40W60', { [K]: 0.4, [W]: 0.6 }],
  ['K', { [K]: 1 }],
  ['C40K10W50', { [C]: 0.4, [K]: 0.1, [W]: 0.5 }],
  ['M40Y10W50', { [M]: 0.4, [Y]: 0.1, [W]: 0.5 }],
  ['C25Y25W50', { [C]: 0.25, [Y]: 0.25, [W]: 0.5 }],
  ['M5W95', { [M]: 0.05, [W]: 0.95 }],
  ['C25M25Y50', { [C]: 0.25, [M]: 0.25, [Y]: 0.5 }],
  ['C20M60Y20', { [C]: 0.2, [M]: 0.6, [Y]: 0.2 }],
  ['C25M75', { [C]: 0.25, [M]: 0.75 }],
];
// wide-pins plate: the references are the pins, so the bare W and K units are gone (units 1-18)
const UNITS = ALL_UNITS.filter(([l]) => LEGACY || (l !== 'W' && l !== 'K'));
const SKIN = 0.42; // mm, one 0.42 mm perimeter line
const TOP_SHELL = 1.0; // mm flat-top shell over the cavity
const STEPS = [0.2, 0.4, 0.8, 1.6];
const WEDGE: [string, number][] = [
  ['C', C],
  ['M', M],
  ['Y', Y],
  ['W', W],
];

/** predict() with a settable depth and backing core (predict() itself always uses the cavity). */
function sim(
  m: Model,
  rec: Record<number, number>,
  theta: number,
  depth: number,
  core: number,
  patch: boolean,
  seed = SEED,
): RGB {
  const comps = Object.keys(rec).map(Number);
  const ratios = comps.map((c) => rec[c]);
  const er = patch
    ? effectiveRatios(comps, ratios, m.dark ?? [K], m.white ?? [W])
    : ratios;
  const { fil, zend } = stack(comps, er, m.layer);
  const out: RGB = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const { mut, alb } = channelArrays(m, c);
    out[c] = reflectSlope(
      fil,
      zend,
      m.layer,
      depth,
      core,
      mut,
      alb,
      m.rback,
      PHOTONS,
      new Rng(seed + c),
      m.ri,
      theta,
    );
  }
  return out;
}
interface V {
  lin: RGB;
  lab: Lab;
  hex: string;
}
const v = (lin: RGB): V => ({
  lin: lin.map((x) => +x.toFixed(5)) as RGB,
  lab: labOfLin(lin).map((x) => +x.toFixed(2)) as Lab,
  hex: linToHex(lin),
});
let maxNoise = 0;
const withNoise = (m: Model, f: (seed: number) => RGB): V => {
  const a = f(SEED);
  maxNoise = Math.max(maxNoise, deltaE00(labOfLin(a), labOfLin(f(SEED2))));
  return v(a);
};

function predictModel(m: Model, patch: boolean) {
  const units = UNITS.map(([label, rec], i) => {
    const solo = Object.keys(rec).length === 1;
    return {
      n: i + 1,
      label,
      // 3-wall face: 90 deg, shipped wall depth (1.2 mm), cavity behind
      face: withNoise(m, (s) => sim(m, rec, 90, m.depth, -1, patch, s)),
      // 45 deg roof, true-angle MC (shipped app shows roofs as walls, roofWeight 0: see roof_app)
      roof45: withNoise(m, (s) => sim(m, rec, 45, m.depth, -1, patch, s)),
      // flat top: app has no flat mode; its flat-top proxy is the 10 deg staircase (effectiveAngle floor), shell 1.0 mm
      top: withNoise(m, (s) => sim(m, rec, 10, TOP_SHELL, -1, patch, s)),
      // 0.42 mm skin over K / W core: wall geometry with the core filament behind the skin (approximation)
      skinK: withNoise(m, (s) => sim(m, rec, 90, SKIN, K, patch, s)),
      skinW: withNoise(m, (s) => sim(m, rec, 90, SKIN, W, patch, s)),
      patchApplies: !solo && patch,
    };
  });
  const base = (i: number) => v(m.measuredBase![i]);
  const wedge = WEDGE.map(([name, f]) => ({
    group: name,
    // solo slab: orientation-independent, so a 90 deg wall of depth t over the base half is the proxy for the top-down slab
    overK: [
      { t: 0, ...base(K) },
      ...STEPS.map((t) => ({
        t,
        ...withNoise(m, (s) => sim(m, { [f]: 1 }, 90, t, K, patch, s)),
      })),
    ],
    overW: [
      { t: 0, ...base(W) },
      ...STEPS.map((t) => ({
        t,
        ...withNoise(m, (s) => sim(m, { [f]: 1 }, 90, t, W, patch, s)),
      })),
    ],
  }));
  return { units, wedge, K_ref: base(K), W_ref: base(W) };
}

const repo = join(import.meta.dirname, '..', '..');
const sh = (c: string) => execSync(c, { cwd: repo }).toString().trim();
const cal = shippedModel();
const unc = uncalibratedModel(BUILTIN_HEXES, {
  td: BUILTIN_TDS,
  photons: 3000,
  iters: 14,
  seed: 7,
});
const result: Record<string, ReturnType<typeof predictModel>> = {};
for (const [mn, m] of [
  ['cal', cal],
  ['uncal', unc],
] as const)
  for (const patch of [true, false])
    result[`${mn}_patch_${patch ? 'on' : 'off'}`] = predictModel(m, patch);

const meta = {
  title:
    'P3C calibration plate v3 (draft, wide pins): pre-registered predictions',
  written: '2026-12-03',
  statement:
    'Written before any photo of this print exists. Locked test set: nothing may be tuned or edited after the first photo is seen.',
  model_commit: sh('git rev-parse HEAD'),
  model_commit_subject: sh('git log -1 --format=%s'),
  mc_ts_blob: sh('git rev-parse HEAD:app/src/lib/lightmodel/mc.ts'),
  mc_ts_note:
    'Run from a clean checkout of this commit (committed mc.ts only; an uncommitted mc.ts edit in the working tree was not used).',
  photons: PHOTONS,
  seed: SEED,
  mc_noise_max_dE00_seed7_vs_13: +maxNoise.toFixed(2),
  slot4:
    'Overture opaque black #0d110e, TD 0.7 (uncal: hex+TD prior; cal: shipped fitted K optics, measured K base)',
  normalisation:
    'Model output is already white-normalised as in the ledger (lin / lin(W reference) x 0.85): the W reference is lin 0.85 = L* 93.9, hex of that. Lab D65 from linear sRGB (color.ts linToLab); hex = color.ts linToHex.',
};
const json = {
  meta,
  plate: { units: UNITS.map(([l]) => l) },
  predictions: result,
};
const base =
  'P3C calibration plate v3 (draft) - predictions' +
  (LEGACY ? '' : ' (wide pins)');
writeFileSync(join(outDir, base + '.json'), JSON.stringify(json, null, 1));

const f = (x: V) =>
  `${x.lab[0].toFixed(1)} ${x.lab[1].toFixed(1)} ${x.lab[2].toFixed(1)} ${x.hex}`;
const names: Record<string, string> = {
  cal_patch_on: 'Calibrated (shipped model_cone.json), black patch ON',
  cal_patch_off: 'Calibrated, black patch OFF',
  uncal_patch_on: 'Uncalibrated prior (hex + TD), black patch ON',
  uncal_patch_off: 'Uncalibrated prior, black patch OFF',
};
let md =
  `# ${meta.title}\n\n` +
  `- **Model version:** git commit \`${meta.model_commit}\` (${meta.model_commit_subject}); \`mc.ts\` blob \`${meta.mc_ts_blob}\`. ${meta.mc_ts_note}\n` +
  `- **Plate:** wide-pins revision (decided Dec 3): pins 3.0 mm wide (a 1.1 mm white pin is translucent sideways), no bare W or K units, so 18 units numbered 1-18 (piece A 1-9, piece B 10-18); the K and W references of every patch are the pins (predicted as the K / W reference below). The unit predictions do not depend on pin width. This file sits next to the earlier predictions, which are unchanged.\n` +
  `- **Date:** ${meta.written}\n- **${meta.statement}**\n` +
  `- Generator \`calibration/generators/calplate_v3_make.py\`, legend \`P3C calibration plate v3 (draft) - legend.md\`. Script: \`data/measurements/calv3_predict.ts\` (json copy next to it). ${PHOTONS} photons per channel, seed ${SEED}; MC repeat-seed spread (seed 7 vs 13) max ΔE00 ${meta.mc_noise_max_dE00_seed7_vs_13}.\n` +
  `- Slot 4 = ${meta.slot4}.\n- Values: Lab D65 and sRGB hex, ${meta.normalisation}\n\n## How each quantity is predicted (read before scoring)\n\n` +
  `| Quantity | Method | Status |\n|---|---|---|\n` +
  `| face (3-wall) | 90 deg staircase, wall depth ${cal.depth} mm, cavity (Rb) behind; same as the app | modelled |\n` +
  `| roof45 | same MC at 45 deg true angle, depth ${cal.depth}. The shipped app has roofWeight 0 and shows roofs as walls, so the app's own number for a roof equals \`face\` | modelled, the app's number is face |\n` +
  `| top (flat) | the app has no flat-top mode; proxy = 10 deg staircase (the app's flat-top floor, \`effectiveAngle\`) with a ${TOP_SHELL} mm shell over the cavity | proxy, weakest prediction |\n` +
  `| skin/K, skin/W | **approximation**: 90 deg wall of depth ${SKIN} mm with the K or W filament (its fitted mu_t and albedo) as a 6 mm core behind it (\`reflectSlope\` core argument, which \`predict()\` does not expose; called directly). The real core is bare K/W plastic and is sliced as solid, similar | approximated |\n` +
  `| wedge tiles | solo slab, orientation-independent, so a 90 deg wall of depth t over a K or W core stands in for the top-down slab. Bare tile = the measured K or W base (white-normalised). Over-K = front half, over-W = back half | approximated |\n` +
  `| K / W reference | calibrated: \`measuredBase\` of K and W; uncalibrated: hex x 0.85 (min 0.02) | modelled |\n\n` +
  `Black patch ON/OFF only changes recipes that mix K with a non-white partner (C/M/Y 95/5 and 80/20, C40K10W50); the others are identical. The calibrated patch-ON rows are the model as shipped.\n\n`;
const ref = result.cal_patch_on;
for (const k of Object.keys(names)) {
  const r = result[k];
  md += `## ${names[k]}\n\nReferences: K ${f(r.K_ref)}; W ${f(r.W_ref)}.\n\n| # | Unit | 3-wall face | 45 deg roof | flat top | skin over K | skin over W |\n|---|---|---|---|---|---|---|\n`;
  for (const u of r.units)
    md += `| ${u.n} | ${u.label} | ${f(u.face)} | ${f(u.roof45)} | ${f(u.top)} | ${f(u.skinK)} | ${f(u.skinW)} |\n`;
  md += `\n### Wedge strip, ${names[k]}\n\n| Group | Base | bare | 0.2 mm | 0.4 mm | 0.8 mm | 1.6 mm |\n|---|---|---|---|---|---|---|\n`;
  for (const w of r.wedge) {
    md += `| ${w.group} | over K (front) | ${w.overK.map(f).join(' | ')} |\n`;
    md += `| ${w.group} | over W (back) | ${w.overW.map(f).join(' | ')} |\n`;
  }
  md += '\n';
}
void ref;
writeFileSync(join(outDir, base + '.md'), md);
console.log(
  'wrote',
  base,
  'noise dE00 max',
  meta.mc_noise_max_dE00_seed7_vs_13,
);
