// Diagnosis of one joint-fit scene: the fit, then the joint cost and per-class residuals at the truth (true bleed and
// prior bleed) and at the fit, all with the same model-error scales. Env: FAMILY, SEED, PHOTONS, WORKERS.
import { appendFileSync, mkdirSync } from 'node:fs';
import { it } from 'vitest';
import {
  FAMILY_DESIGN,
  FAMILY_VALIDATION,
} from '../src/lib/calibration/v3/synth';
import { buildJointWindows } from '../src/lib/calibration/v3/jointWindows';
import { JointEngine, jointLayout } from '../src/lib/calibration/fitv2/joint';
import { startVector } from '../src/lib/calibration/fitv2/params';
import { evalRequest } from '../src/lib/calibration/fitv2/evalcore';
import { fitScene, makeScene, paramErrors } from './jointFitLib';
const FAM = process.env.FAMILY === 'design' ? FAMILY_DESIGN : FAMILY_VALIDATION;
const OUT = process.env.SIM_OUT ?? 'sims-out';
mkdirSync(OUT, { recursive: true });
const log = (...a: unknown[]) => {
  const t = a.map((x) => (typeof x === 'string' ? x : String(x))).join(' ');
  console.log(t);
  appendFileSync(
    `${OUT}/joint_diag_${process.env.SEED ?? 623}_${process.env.TAG ?? ''}.txt`,
    t + '\n',
  );
};
const JOINT = process.env.JOINT ? JSON.parse(process.env.JOINT) : {};
const q = (v: number[], p: number) =>
  [...v].sort((a, b) => a - b)[Math.floor(p * v.length)];
it('diag', async () => {
  const seed = Number(process.env.SEED ?? 623);
  const sc = makeScene(seed, FAM, {
    frames: 3,
    truthPhotons: 20000,
    off: {
      psf: !!process.env.NOPSF,
      veil: !!process.env.NOVEIL,
      bleed: !!process.env.NOBLEED,
      hot: !!process.env.NOHOT,
      jitter: !!process.env.NOJIT,
      glare: !!process.env.NOGLARE,
      baseline: !!process.env.NOBASE,
    },
  });
  const jw = buildJointWindows(sc.plan, sc.frames);
  log(
    'scene',
    seed,
    'bleed',
    sc.spec.bleed.toFixed(3),
    'veil',
    sc.spec.veil.toFixed(3),
    'psf',
    sc.spec.psf.toFixed(2),
    'glare',
    JSON.stringify(sc.spec.glare),
  );
  const res = await fitScene(sc, 'joint', {
    photons: Number(process.env.PHOTONS ?? 4000),
    workers: Number(process.env.WORKERS ?? 4),
    joint: JOINT,
  });
  log(
    'fit it',
    res.iterations,
    'cost',
    res.cost.toFixed(1),
    'beta',
    res.params?.bleed,
    'tau',
    JSON.stringify(res.joint?.tau),
    'ridgeSd',
    JSON.stringify(res.joint?.ridgeSd),
  );
  const pe = paramErrors(res, sc.truth)
    .sort((a, b) => Math.abs(b.z) - Math.abs(a.z))
    .slice(0, 8);
  log(
    'worst z',
    pe
      .map((p) => `${p.key} e${p.err.toFixed(2)} z${p.z.toFixed(1)}`)
      .join(' | '),
  );
  const zq = (sdOf: Record<string, number>) => {
    const out: string[] = [];
    for (const cls of ['mut', 'alb', 'ri']) {
      const zs = paramErrors({ ...res, posteriorSd: sdOf }, sc.truth)
        .filter((p) => p.cls === cls)
        .map((p) => Math.abs(p.z));
      out.push(`${cls} q68 ${q(zs, 0.68).toFixed(2)}`);
    }
    return out.join(' ');
  };
  log(
    'z full-MC',
    zq(res.posteriorSd),
    '| diag-MC',
    zq(res.joint?.sdDiagonalMc ?? {}),
  );
  const opts = { windows: jw.windows, innerIter: 6, ...JOINT };
  const lay = jointLayout(
    sc.truth,
    { blackModel: 'patch', free: [0, 1, 2, 3, 4] },
    opts,
  );
  const layFit = jointLayout(
    res.model,
    { blackModel: 'patch', free: [0, 1, 2, 3, 4] },
    opts,
  );
  const bi = lay.index.get('bleed')!;
  const at = (
    label: string,
    L: typeof lay,
    model: typeof sc.truth,
    beta: number,
    photons: number,
    seedOffset: number,
  ) => {
    const eng = new JointEngine(model, L, opts);
    eng.setRidge(res.joint?.ridgeSd ?? {});
    for (const [k, v] of Object.entries(res.joint?.tau ?? {}))
      eng.tau.set(k as never, v);
    const x = startVector(L);
    x[bi] = beta;
    const gen = eng.evaluate(x, photons, seedOffset, false, true);
    let s = gen.next();
    while (!s.done) s = gen.next(evalRequest(s.value));
    const ev = s.value;
    const by: Record<string, number[]> = {};
    const rho: Record<string, number> = {};
    jw.windows.forEach((w, i) => {
      (by[w.cls] ??= []).push(ev.dE00[i]);
      const wt = ev.diag.weights[i];
      const m2 =
        (ev.r[3 * i] ** 2 + ev.r[3 * i + 1] ** 2 + ev.r[3 * i + 2] ** 2) / wt;
      rho[w.cls] = (rho[w.cls] ?? 0) + 7 * Math.log1p(m2 / 4);
    });
    log(
      label,
      'cost',
      ev.cost.toFixed(1),
      Object.entries(by)
        .map(
          ([k, v]) =>
            `${k} dE ${q(v, 0.5).toFixed(2)} rho ${rho[k].toFixed(0)}`,
        )
        .join(' ; '),
    );
  };
  const hi = Number(process.env.HI ?? 20000);
  const fb = res.params?.bleed ?? 0.05;
  at('truth@4000 s0', lay, sc.truth, fb, 4000, 0);
  at('fit@4000 s0', layFit, res.model, fb, 4000, 0);
  at('truth@hi', lay, sc.truth, fb, hi, 5);
  at('fit@hi', layFit, res.model, fb, hi, 5);
  at('truth@hi trueBleed', lay, sc.truth, sc.spec.bleed, hi, 5);
}, 3_000_000);
