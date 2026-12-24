// Identifiability decomposition of the full plate: linearised posterior predictive sd at the truth.
// Phase 1 (cached per GEO): cross-J pair at 16000 photons. Phase 2: variants of nuisance sharing, metric, held-out set,
// parameter set. env GEO = new | pins15 | tall | old ; OUT log path.
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { it } from 'vitest';
import { linToLab } from '../src/lib/color';
import { predictObs } from '../src/lib/lightmodel/v2/predict';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
  cmykwPlan,
} from '../tests/helpers/simObsV3';
import { Engine } from '../src/lib/calibration/fitv2/engine';
import {
  buildLayout,
  startVector,
  unconstrained,
  dNatural,
  priorTerm,
} from '../src/lib/calibration/fitv2/params';
import { crossNormal, invertSPD } from '../src/lib/calibration/fitv2/lm';
import { nodeWorkerPool } from '../src/lib/calibration/fitv2/nodepool';

const GEO = process.env.GEO ?? 'new';
const log = (...a: unknown[]) =>
  appendFileSync(
    process.env.OUT ?? 'scratch_tmp/ident2.log',
    a.join(' ') + '\n',
  );

// deterministic random
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

it('noise', async () => {
  const prior = priorModel();
  const truth = anchorWhite(drawTruth(prior, 5));
  const NU = {
    gain: { F: [1.05, 1, 0.95], T: [1, 1.02, 0.98] },
    offset: { F: [0.004, 0.003, 0.002] },
  } as any;
  let plan: any;
  if (GEO === 'pins15')
    plan = cmykwPlan(0.42, { pinw: 1.5, pinLayout: 'pairs' });
  else if (GEO === 'tall') {
    plan = cmykwPlan();
    plan.geometry = { ...plan.geometry, zK1: 8, zW1: 8, zRF: 12, zTop: 16 };
  } else plan = GEO === 'old' ? undefined : cmykwPlan();
  const sim = simulateObs({
    truth,
    photons: 8000,
    noise: 0.004,
    nuisance: NU,
    ...(plan ? { plan } : {}),
  });
  const fitObs = sim.obs;
  const lay = buildLayout(prior, fitObs, {
    blackModel: 'patch',
    raw: { F: true, T: true },
    free: [0, 1, 2, 3, 4],
  });
  const n = lay.defs.length;
  const eng = new Engine(prior, fitObs, lay);
  const xt = Float64Array.from(startVector(lay));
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
  const m = eng.m;
  const cache = `scratch_tmp/ident2_J_${GEO}.json`;
  let Ja: Float64Array, Jb: Float64Array;
  if (existsSync(cache)) {
    const c = JSON.parse(readFileSync(cache, 'utf8'));
    Ja = Float64Array.from(c.a);
    Jb = Float64Array.from(c.b);
  } else {
    const pool = await nodeWorkerPool(4);
    const run = async (ph: number, off: number) => {
      const g = eng.evaluate(xt, ph, off, true);
      let s = g.next();
      while (!s.done) s = g.next(await pool.run(s.value));
      return s.value;
    };
    const ea = await run(16000, 11),
      eb = await run(16000, 12);
    pool.close();
    Ja = ea.J;
    Jb = eb.J;
    writeFileSync(
      cache,
      JSON.stringify({ a: Array.from(Ja), b: Array.from(Jb) }),
    );
  }
  const nObs = fitObs.length;
  const feats = [...new Set(fitObs.map((o) => o.feature))];
  const colSets: [string, (k: string) => boolean][] = [
    ['all', () => true],
    ['mut:4', (k) => k.startsWith('mut:4')],
    ['alb:4', (k) => k.startsWith('alb:4')],
    ['mut:3', (k) => k.startsWith('mut:3')],
    ['ri', (k) => k === 'ri'],
    ['mut other', (k) => /^mut:[012]/.test(k)],
  ];
  const keys = lay.defs.map((d) => d.key);
  for (const f of feats) {
    const parts = colSets.map(([nm, sel]) => {
      let dd = 0,
        ss = 0;
      fitObs.forEach((o, i) => {
        if (o.feature !== f || o.recipe.comps.includes(4)) return;
        for (let r = 3 * i; r < 3 * i + 3; r++)
          for (let j = 0; j < n; j++)
            if (sel(keys[j])) {
              const a = Ja[r * n + j],
                b = Jb[r * n + j];
              dd += (a - b) ** 2;
              ss += (a + b) ** 2;
            }
      });
      return `${nm} ${Math.sqrt(dd / Math.max(ss, 1e-30)).toFixed(2)} (|J| ${Math.sqrt(ss / 4).toFixed(1)})`;
    });
    log(`${GEO} ${f}: noW-sample rows noise/signal ${parts.join(' | ')}`);
  }
});
