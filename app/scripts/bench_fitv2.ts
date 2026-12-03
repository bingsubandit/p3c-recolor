// Recovery, wall time and work counter of the v2 fit on a synthetic CMYKW plate (WS7).
// Run: node --import tsx --import ./scripts/rawImports.mjs scripts/bench_fitv2.ts [workers=4] [mini|full] [photons=4000]
//   env SEED (truth draw, default 5), SCHEDULE (e.g. "0.25,1"), SPLIT=0, ALLOC=0, MAXITER
// mini: units C, Y, W, K, C80K20, K10W90 and wedges C, W (free C, Y, K, W); full: every unit and wedge.
// Held out: the walls of units C95K5, K40W60 and C40K10W50 (mini only; the full plate fits them) and the walls
// of recipes that are on neither plate. Coverage: fitted mu_t within 2 posterior sd of the truth.
import { writeFileSync } from 'node:fs';
import { deltaE00, linToLab } from '../src/lib/color';
import { runFitV2 } from '../src/lib/calibration/fitv2/run';
import { predictObs } from '../src/lib/lightmodel/v2/predict';
import type { ObsGeometry, RecipeRef } from '../src/lib/lightmodel/v2/types';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../tests/helpers/simObsV3';

const workers = Number(process.argv[2] ?? 4);
const mini = process.argv[3] !== 'full';
const photons = Number(process.argv[4] ?? 4000);
const seed = Number(process.env.SEED ?? 5);
// C, Y, W, K, C80K20, K10W90 (plan units: piece A 0-10, piece B 11-21)
const FIT_UNITS = [1, 7, 0, 10, 3, 12];
// C95K5, K40W60, C40K10W50
const HELD_UNITS = [2, 13, 14];
const free = mini ? [0, 2, 3, 4] : [0, 1, 2, 3, 4];
const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];

const prior = priorModel();
const truth = anchorWhite(drawTruth(prior, seed));
const sim = simulateObs({
  truth,
  photons: 8000,
  noise: 0.004,
  nuisance: {
    gain: { F: [1.05, 1, 0.95], T: [1, 1.02, 0.98] },
    offset: { F: [0.004, 0.003, 0.002] },
  },
  ...(mini ? { units: [...FIT_UNITS, ...HELD_UNITS], groups: [0, 3] } : {}),
});
const fitObs = mini
  ? sim.obs.filter((o) => o.unit === undefined || FIT_UNITS.includes(o.unit))
  : sim.obs;
const wallOf = sim.obs.find((o) => o.feature === 'wall')!;
const held: { id: string; recipe: RecipeRef; geometry: ObsGeometry }[] = [
  ...(mini
    ? sim.obs.filter(
        (o) => o.feature === 'wall' && HELD_UNITS.includes(o.unit!),
      )
    : []),
];
// recipes on neither plate (0 C, 1 M, 2 Y, 3 K, 4 W), as walls of a tower like the plate's
const extra: [number[], number[]][] = [
  [
    [0, 4],
    [0.5, 0.5],
  ],
  [
    [2, 3],
    [0.9, 0.1],
  ],
  [
    [0, 2, 4],
    [0.3, 0.3, 0.4],
  ],
  [
    [3, 4],
    [0.25, 0.75],
  ],
  [
    [0, 3, 4],
    [0.2, 0.05, 0.75],
  ],
  [
    [2, 4],
    [0.6, 0.4],
  ],
  ...(!mini
    ? ([
        [
          [1, 4],
          [0.5, 0.5],
        ],
        [
          [0, 1],
          [0.5, 0.5],
        ],
        [
          [1, 2, 3],
          [0.45, 0.45, 0.1],
        ],
      ] as [number[], number[]][])
    : []),
];
for (const [comps, ratios] of extra) {
  const recipe = { comps, ratios };
  const g = wallOf.geometry;
  const geometry: ObsGeometry =
    'kind' in g.backing && g.backing.kind === 'cavity'
      ? {
          ...g,
          backing: {
            ...g.backing,
            farWall: { ...g.backing.farWall, recipe },
          },
        }
      : g;
  held.push({ id: `extra:${comps}:${ratios}`, recipe, geometry });
}

console.log('observations', fitObs.length, 'held out', held.length);
const heldDE = (m: typeof truth) =>
  held.map((o) =>
    deltaE00(
      linToLab(
        predictObs(m, o.recipe, o.geometry, { photons: 40000, seed: 99 }).value,
      ),
      linToLab(
        predictObs(truth, o.recipe, o.geometry, { photons: 40000, seed: 99 })
          .value,
      ),
    ),
  );
if (process.env.PRIOR_ONLY) {
  const d = heldDE(prior);
  console.log(
    `prior model held-out dE00 median ${median(d).toFixed(2)} [${d.map((v) => v.toFixed(2)).join(' ')}]`,
  );
  process.exit(0);
}
const t0 = Date.now();
const res = await runFitV2(prior, fitObs, {
  free,
  blackModel: 'patch',
  raw: { F: true, T: true },
  photons,
  workers,
  ...(process.env.SCHEDULE
    ? { schedule: process.env.SCHEDULE.split(',').map(Number) }
    : {}),
  ...(process.env.ALLOC === '0' ? { allocatePhotons: false } : {}),
  ...(process.env.MAXITER ? { maxIter: Number(process.env.MAXITER) } : {}),
  ...(process.env.VERBOSE
    ? {
        onProgress: (p: {
          stage: string;
          iter: number;
          cost: number;
          lambda: number;
        }) =>
          console.log(
            `  ${p.stage} iter ${p.iter} cost ${p.cost.toFixed(2)} lambda ${p.lambda.toExponential(1)} t ${((Date.now() - t0) / 1000).toFixed(0)} s`,
          ),
      }
    : {}),
});
const wall = (Date.now() - t0) / 1000;
if (process.env.DUMP)
  writeFileSync(
    process.env.DUMP,
    JSON.stringify({ model: res.model, truth, prior, res }),
  );
const de = heldDE(res.model);
// posterior predictive sd of each held-out wall (Lab, linearised): d Lab / d natural parameters x covariance
const cv = res.covariance ?? { keys: [], values: [] };
const nk = cv.keys.length;
const predSd = held.map((o) => {
  if (!nk) return NaN;
  const p = predictObs(res.model, o.recipe, o.geometry, {
    photons: 40000,
    seed: 99,
    grad: true,
  });
  const lab0 = linToLab(p.value);
  const dLab = [0, 1, 2].map((c) => {
    const v = [...p.value] as typeof p.value;
    v[c] += 1e-5;
    const l = linToLab(v);
    return [0, 1, 2].map((k) => (l[k] - lab0[k]) / 1e-5);
  });
  // G[k][j] = d Lab_k / d param_j
  const G = [0, 1, 2].map((k) =>
    cv.keys.map((key) => {
      const [kind, f, ch] = key.split(':');
      let s = 0;
      for (let c = 0; c < 3; c++) {
        const t = p.grad![c];
        let dv = 0;
        if (kind === 'mut' || kind === 'alb')
          dv = Number(ch) === c ? (t[`${kind}:${f}`] ?? 0) : 0;
        else if (kind === 'ri') dv = t.ri ?? 0;
        s += dLab[c][k] * dv;
      }
      return s;
    }),
  );
  let tr = 0;
  for (let k = 0; k < 3; k++)
    for (let a = 0; a < nk; a++)
      for (let b = 0; b < nk; b++)
        tr += G[k][a] * cv.values[a * nk + b] * G[k][b];
  return Math.sqrt(tr);
});
let within = 0,
  total = 0;
const miss: string[] = [];
for (const f of free)
  for (let c = 0; c < 3; c++) {
    const k = `mut:${f}:${c}`;
    const z =
      Math.abs(res.params![k] - truth.filaments[f].mut[c]) / res.posteriorSd[k];
    total++;
    if (z <= 2) within++;
    else miss.push(`${k} z=${z.toFixed(1)}`);
  }
console.log(
  `wall ${wall.toFixed(1)} s, workers ${workers}, passes ${res.work.passes}, photon steps ${res.work.photonSteps.toExponential(3)} (fit ${res.fitWork?.photonSteps.toExponential(3)}), iterations ${res.iterations}, converged ${res.converged}, cost ${res.cost?.toFixed(1)}`,
);
console.log(
  `held-out wall dE00 median ${median(de).toFixed(2)} [${de.map((v) => v.toFixed(2)).join(' ')}]`,
);
console.log(
  `held-out posterior predictive sd (Lab) [${predSd.map((v) => v.toFixed(2)).join(' ')}]`,
);
console.log(
  `mu_t within 2 posterior sd: ${within}/${total} ${miss.join(', ')}; fit residual median dE00 ${median(res.residuals.map((r) => r.dE00)).toFixed(2)}, MC floor ${res.mcFloor?.toFixed(2)}`,
);
console.log(
  'mu_t fit/truth (sd):',
  free
    .flatMap((f) =>
      [0, 1, 2].map(
        (c) =>
          `${f}:${c} ${res.params![`mut:${f}:${c}`].toFixed(1)}/${truth.filaments[f].mut[c].toFixed(1)} (${res.posteriorSd[`mut:${f}:${c}`].toFixed(1)})`,
      ),
    )
    .join(' '),
);
