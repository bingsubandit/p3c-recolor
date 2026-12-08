import { it } from 'vitest';
import { FAMILY_DESIGN } from '../src/lib/calibration/v3/synth';
import { buildJointWindows } from '../src/lib/calibration/v3/jointWindows';
import { JointEngine, jointLayout } from '../src/lib/calibration/fitv2/joint';
import { startVector } from '../src/lib/calibration/fitv2/params';
import { evalRequest } from '../src/lib/calibration/fitv2/evalcore';
import { makeScene } from './jointFitLib';
it('oracle', () => {
  const sc = makeScene(Number(process.env.SEED ?? 101), FAMILY_DESIGN, {
    frames: 1,
    size: { width: 1200, height: 900 },
    truthPhotons: 20000,
  });
  const jw = buildJointWindows(sc.plan, sc.frames);
  const opts = { windows: jw.windows, innerIter: 6 };
  const lt = jointLayout(
    sc.truth,
    { blackModel: 'patch', free: [0, 1, 2, 3, 4] },
    opts,
  );
  const eng = new JointEngine(sc.truth, lt, opts);
  const gen = eng.evaluate(startVector(lt), 20000, 0, true, true);
  let s = gen.next();
  while (!s.done) s = gen.next(evalRequest(s.value));
  const ev = s.value;
  const by: Record<string, number[]> = {};
  jw.windows.forEach((w, i) => (by[`${w.cls}`] ??= []).push(ev.dE00[i]));
  const q = (v: number[], p: number) =>
    [...v].sort((a, b) => a - b)[Math.floor(p * v.length)];
  for (const [k, v] of Object.entries(by))
    console.log(
      'oracle',
      k,
      'n',
      v.length,
      'dE00 median',
      q(v, 0.5).toFixed(2),
      'p90',
      q(v, 0.9).toFixed(2),
    );
  console.log('tau est', JSON.stringify(eng.updateTau(ev.diag)));
  const wts = Array.from(ev.diag.weights);
  console.log(
    'weights median',
    q(wts, 0.5).toFixed(2),
    'min',
    Math.min(...wts).toFixed(2),
  );
  const bad = jw.windows
    .map((w, i) => ({
      id: w.photoKey + ':' + w.id,
      d: ev.dE00[i],
      w: ev.diag.weights[i],
    }))
    .sort((a, b) => b.d - a.d)
    .slice(0, 12);
  console.log(JSON.stringify(bad));
  for (const cls of ['pinK', 'wall', 'top']) {
    let shown = 0;
    jw.windows.forEach((w, i) => {
      if (
        w.cls !== cls ||
        w.photoKey !== (cls === 'top' ? 'T0.0' : 'F0.0') ||
        shown++ > 5
      )
        return;
      const R = ev.values[eng.predOf[i]][1];
      console.log(
        'dbg',
        cls,
        w.id,
        'raw',
        w.raw[1].toFixed(4),
        'R',
        R.toFixed(4),
        'field',
        ev.diag.field[3 * i + 1].toFixed(4),
        'add',
        ev.diag.add[3 * i + 1].toFixed(4),
        'F*R+add',
        (ev.diag.field[3 * i + 1] * R + ev.diag.add[3 * i + 1]).toFixed(4),
        'w',
        ev.diag.weights[i].toFixed(2),
        'dE',
        ev.dE00[i].toFixed(1),
      );
    });
  }
  console.log(
    'nuis F0 green',
    JSON.stringify(
      Object.fromEntries(
        Object.entries(ev.diag.nuisance).filter(([k]) => k.includes(':F0.0:1')),
      ),
    ),
  );
}, 3_000_000);
