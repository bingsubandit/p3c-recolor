import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { deltaE00, linToLab } from '../src/lib/color';
import { predictObs } from '../src/lib/lightmodel/v2/predict';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../tests/helpers/simObsV3';
import { Engine } from '../src/lib/calibration/fitv2/engine';
import {
  buildLayout,
  startVector,
  unconstrained,
  dNatural,
} from '../src/lib/calibration/fitv2/params';
import { crossNormal, invertSPD } from '../src/lib/calibration/fitv2/lm';
import { nodeWorkerPool } from '../src/lib/calibration/fitv2/nodepool';
const log = (...a: unknown[]) =>
  appendFileSync(
    process.env.OUT ?? 'scratch_tmp/ident.log',
    a.join(' ') + '\n',
  );
const FIT_UNITS = [1, 7, 0, 10, 3, 12],
  HELD_UNITS = [2, 13, 14];
const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];
it('ident', async () => {
  const mini = process.env.KIND !== 'full';
  const prior = priorModel();
  const truth = anchorWhite(drawTruth(prior, 5));
  const NU = {
    gain: { F: [1.05, 1, 0.95], T: [1, 1.02, 0.98] },
    offset: { F: [0.004, 0.003, 0.002] },
  } as any;
  const sim = simulateObs({
    truth,
    photons: 8000,
    noise: 0.004,
    nuisance: NU,
    ...(mini ? { units: [...FIT_UNITS, ...HELD_UNITS], groups: [0, 3] } : {}),
  });
  const fitObs = mini
    ? sim.obs.filter((o) => o.unit === undefined || FIT_UNITS.includes(o.unit))
    : sim.obs;
  const wall = sim.obs.find((o) => o.feature === 'wall')!;
  const held: any[] = mini
    ? sim.obs.filter(
        (o) => o.feature === 'wall' && HELD_UNITS.includes(o.unit!),
      )
    : [];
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
    const g: any = wall.geometry;
    held.push({
      recipe,
      geometry: {
        ...g,
        backing: { ...g.backing, farWall: { ...g.backing.farWall, recipe } },
      },
    });
  }
  const lay = buildLayout(prior, fitObs, {
    blackModel: 'patch',
    raw: { F: true, T: true },
    free: mini ? [0, 2, 3, 4] : [0, 1, 2, 3, 4],
  });
  const eng = new Engine(prior, fitObs, lay);
  const x0 = startVector(lay);
  const xt = Float64Array.from(x0);
  lay.defs.forEach((d, j) => {
    const [, a, b] = d.key.split(':');
    let v: number | undefined;
    if (d.kind === 'mut') v = truth.filaments[d.filament!].mut[d.channel];
    else if (d.kind === 'alb') v = truth.filaments[d.filament!].alb[d.channel];
    else if (d.kind === 'ri') v = truth.ri;
    else if (d.kind === 'gain') v = NU.gain[a[0]]?.[Number(b)] ?? 1;
    else if (d.kind === 'offset') v = NU.offset[a[0]]?.[Number(b)] ?? 0;
    else if (d.kind === 'paper') v = 0.9;
    if (v !== undefined) xt[j] = unconstrained(d, v);
  });
  const pool = await nodeWorkerPool(4);
  const run = async (ph: number, off: number, split: boolean) => {
    const g = eng.evaluate(xt, ph, off, true, split);
    let s = g.next();
    while (!s.done) s = g.next(await pool.run(s.value));
    return s.value;
  };
  const n = lay.defs.length;
  const a = await run(16000, 11, false),
    b = await run(16000, 12, false);
  const H = crossNormal(a.J, b.J, a.r.length, n, eng.priorRows);
  const Hinv = invertSPD(H, n);
  const e4 = await run(4000, 0, true);
  const M = e4.mcInfo!;
  // H^-1 M H^-1
  const HM = new Float64Array(n * n);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < n; k++) {
      const h = Hinv[i * n + k];
      for (let j = 0; j < n; j++) HM[i * n + j] += h * M[k * n + j];
    }
  const covMC = Float64Array.from(Hinv);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < n; k++) {
      const v = HM[i * n + k];
      for (let j = 0; j < n; j++) covMC[i * n + j] += v * Hinv[k * n + j];
    }
  // actual data noise variance relative to sigma: residual at truth at 16000 minus MC part
  let r2 = 0,
    d2 = 0;
  const m3 = 3 * fitObs.length;
  for (let i = 0; i < m3; i++) {
    r2 += ((a.r[i] + b.r[i]) / 2) ** 2;
    d2 += (a.r[i] - b.r[i]) ** 2 / 4;
  }
  const dataVar = (r2 - d2) / m3;
  log(
    mini ? 'MINI' : 'FULL',
    'obs',
    fitObs.length,
    'params',
    n,
    'data noise var / sigma^2',
    dataVar.toFixed(3),
  );
  const predSd = (cov: Float64Array, scale = 1) =>
    held.map((o) => {
      const p = predictObs(truth, o.recipe, o.geometry, {
        photons: 40000,
        seed: 99,
        grad: true,
      });
      const l0 = linToLab(p.value);
      const dL = [0, 1, 2].map((c) => {
        const v = [...p.value] as any;
        v[c] += 1e-5;
        const l = linToLab(v);
        return [0, 1, 2].map((k) => (l[k] - l0[k]) / 1e-5);
      });
      const G = [0, 1, 2].map((k) =>
        lay.defs.map((d, j) => {
          let s = 0;
          for (let c = 0; c < 3; c++) {
            const t: any = p.grad![c];
            let dv = 0;
            if (d.kind === 'mut' || d.kind === 'alb')
              dv = d.channel === c ? (t[d.gradKey] ?? 0) : 0;
            else if (d.kind === 'ri') dv = t.ri ?? 0;
            s += dL[c][k] * dv;
          }
          return s * dNatural(d, xt[j]);
        }),
      );
      let tr = 0;
      for (let k = 0; k < 3; k++)
        for (let i = 0; i < n; i++)
          for (let j = 0; j < n; j++) tr += G[k][i] * cov[i * n + j] * G[k][j];
      return Math.sqrt(tr * scale);
    });
  const p1 = predSd(Hinv),
    p2 = predSd(covMC);
  log(
    ' held-out predictive sd, nominal sigma, exact predictions:',
    median(p1).toFixed(2),
    '[',
    p1.map((v) => v.toFixed(2)).join(' '),
    ']',
  );
  log(
    ' same, plus MC error of 4000-photon fit predictions:',
    median(p2).toFixed(2),
    '[',
    p2.map((v) => v.toFixed(2)).join(' '),
    ']',
  );
  const p3 = predSd(Hinv, dataVar);
  log(
    ' same at the simulated data noise (exact predictions):',
    median(p3).toFixed(2),
    '[',
    p3.map((v) => v.toFixed(2)).join(' '),
    ']',
  );
  log(
    ' mu_t sd (log) nominal:',
    lay.defs
      .map((d, j) =>
        d.kind === 'mut'
          ? `${d.key} ${Math.sqrt(Hinv[j * n + j]).toFixed(2)}`
          : '',
      )
      .filter(Boolean)
      .join(' '),
  );
  pool.close();
});
