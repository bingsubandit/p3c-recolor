// Predict wall recipes with the app's own model code (model.ts predict, mc.ts reflectSlope).
// usage: tsx score.ts job.json out.json
import { readFileSync, writeFileSync } from 'node:fs';
import {
  modelFromJson,
  predict,
  invertChannel,
  type Model,
  type ModelJson,
} from '/home/claude/fs-app/app/src/lib/lightmodel/model.ts';
import {
  hexToLin,
  linToLab,
  type RGB,
} from '/home/claude/fs-app/app/src/lib/color.ts';
import {
  uncalibratedModel,
  BUILTIN_HEXES,
  TD_K,
} from '/home/claude/fs-app/app/scripts/benchLib.ts';
const job = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const base = JSON.parse(
  readFileSync('/home/claude/fs-app/app/src/assets/model_cone.json', 'utf8'),
) as ModelJson;
const out: Record<string, unknown> = {};
for (const v of job.variants) {
  let m: Model;
  if (v.uncal) {
    const hexes = [...BUILTIN_HEXES];
    hexes[3] = v.uncal.hex;
    const td = [undefined, undefined, undefined, v.uncal.td, undefined];
    m = uncalibratedModel(hexes, { photons: 3000, iters: 14, seed: 7, td });
  } else {
    const j = {
      ...base,
      mut: v.mut ?? base.mut,
      albedo: v.albedo ?? base.albedo,
      rback: v.rback ?? base.rback,
      depth: v.depth ?? base.depth,
    };
    m = modelFromJson(j as ModelJson);
    if (v.priorK) {
      const mu = 14 / v.priorK.td; // TD_K = 14 (filaments.ts)
      m.filaments[3].mut = [mu, mu, mu];
      const lin = hexToLin(v.priorK.hex);
      for (let c = 0; c < 3; c++)
        m.filaments[3].alb[c] = invertChannel(
          m,
          3,
          c,
          Math.max(0.02, lin[c] * 0.85),
          3000,
          7 + c,
          14,
        );
    }
  }
  const rec: Record<string, unknown> = {
    optics: m.filaments.map((f) => ({ mut: f.mut, alb: f.alb })),
    dark: m.dark,
    white: m.white,
    preds: [],
  };
  rec.preds = job.mixes.map((q: { comps: number[]; ratios: number[] }) => {
    const r: Record<string, unknown> = {};
    for (const patch of [true, false]) {
      const lin = predict(
        m,
        q.comps,
        q.ratios,
        90,
        job.photons,
        7,
        patch,
      ) as RGB;
      r[patch ? 'patch' : 'nopatch'] = { lin, lab: linToLab(lin) };
    }
    return r;
  });
  out[v.name] = rec;
}
writeFileSync(process.argv[3], JSON.stringify(out));
