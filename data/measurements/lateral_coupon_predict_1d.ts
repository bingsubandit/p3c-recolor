// 1D (current app model) predictions for the lateral-leakage test print, written BEFORE any photo exists.
// Run (from app/):  npx tsx ../data/measurements/lateral_coupon_predict_1d.ts <windows.json> <out.json> [photons]
// windows.json comes from project/calibration/generators/lateral_coupon_layout.py (project/test-prints/lateral-leakage/
// scripts/windows.json).  Same machinery as calv3_predict.ts: shipped model (app/src/assets/model_cone.json) and
// reflectSlope, white-normalised linear RGB.  What the 1D model says about a window depends only on its geometry class,
// never on neighbours, which is exactly what the test probes:
//   solid_wall / solid_top : a solid pin or block of filament f: 90 deg wall (flat top: 10 deg proxy), depth 8 mm, core f
//   unit_wall / unit_top   : the app's own unit face: 90 deg wall depth model.depth over a cavity; flat top: 10 deg
//                            staircase, 1.0 mm shell over the cavity
//   skin                   : 0.42 mm recipe skin, 90 deg, over a K or W core (as calv3_predict.ts)
// Piece C has slot 4 = SUNLU translucent black: the model's K optics are replaced by the TK values of the lateral-leakage
// study (mut 0.434 0.385 0.434, albedo 0.59 0.58 0.59).
import { readFileSync, writeFileSync } from 'node:fs';
import {
  shippedModel,
  labOfLin,
  deltaE00,
} from '../../app/scripts/benchLib.ts';
import {
  channelArrays,
  stack,
  type Model,
} from '../../app/src/lib/lightmodel/model.ts';
import { Rng, reflectSlope } from '../../app/src/lib/lightmodel/mc.ts';
import { linToHex, type RGB } from '../../app/src/lib/color.ts';

const [winFile, outFile] = [process.argv[2], process.argv[3]];
const PHOTONS = Number(process.argv[4]) || 100000;
const SEED = 7,
  SEED2 = 13;
const IDX: Record<string, number> = { C: 0, M: 1, Y: 2, K: 3, W: 4 };
const SKIN = 0.42,
  TOP_SHELL = 1.0,
  UD = 8.0;

const shipped = shippedModel();
const tk: Model = {
  ...shipped,
  filaments: shipped.filaments.map((f, i) =>
    i === 3
      ? { mut: [0.434, 0.385, 0.434] as RGB, alb: [0.59, 0.58, 0.59] as RGB }
      : f,
  ),
};

function sim(
  m: Model,
  f: number,
  theta: number,
  depth: number,
  core: number,
  seed: number,
): RGB {
  const { fil, zend } = stack([f], [1], m.layer);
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

interface Win {
  id: string;
  piece: string;
  cls: string;
  mat: string;
  core?: string;
}
const wins: Win[] = Object.values(JSON.parse(readFileSync(winFile, 'utf8')));
const cache = new Map<string, { lin: RGB; noise: number }>();
function predict(w: Win) {
  const m = w.piece === 'C' ? tk : shipped;
  const f = IDX[w.mat];
  const key = `${w.piece === 'C'}|${w.cls}|${w.mat}|${w.core ?? ''}`;
  let r = cache.get(key);
  if (!r) {
    const run = (s: number): RGB =>
      w.cls === 'solid_wall'
        ? sim(m, f, 90, UD, f, s)
        : w.cls === 'solid_top'
          ? sim(m, f, 10, UD, f, s)
          : w.cls === 'unit_wall'
            ? sim(m, f, 90, m.depth, -1, s)
            : w.cls === 'unit_top'
              ? sim(m, f, 10, TOP_SHELL, -1, s)
              : sim(m, f, 90, SKIN, IDX[w.core!], s);
    const a = run(SEED),
      b = run(SEED2);
    r = { lin: a, noise: deltaE00(labOfLin(a), labOfLin(b)) };
    cache.set(key, r);
  }
  return r;
}
const out: Record<string, unknown> = {};
let maxNoise = 0;
for (const w of wins) {
  const r = predict(w);
  maxNoise = Math.max(maxNoise, r.noise);
  out[w.id] = {
    lin: r.lin.map((x) => +x.toFixed(5)),
    hex: linToHex(r.lin),
    lab: labOfLin(r.lin).map((x) => +x.toFixed(2)),
  };
}
writeFileSync(
  outFile,
  JSON.stringify(
    {
      meta: {
        photons: PHOTONS,
        seed: SEED,
        mc_noise_max_dE00_seed7_vs_13: +maxNoise.toFixed(2),
        keys: cache.size,
      },
      windows: out,
    },
    null,
    1,
  ),
);
console.log(
  'wrote',
  outFile,
  wins.length,
  'windows,',
  cache.size,
  'sims, max noise dE00',
  maxNoise.toFixed(2),
);
