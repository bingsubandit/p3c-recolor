import { it } from 'vitest';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../tests/helpers/simObsV3';
import { Engine } from '../src/lib/calibration/fitv2/engine';
import {
  evalRequest,
  type EvalRequest,
} from '../src/lib/calibration/fitv2/evalcore';
import { buildLayout, startVector } from '../src/lib/calibration/fitv2/params';
import { buildKernelInput } from '../src/lib/lightmodel/v2/predict';
import { runKernel } from '../src/lib/lightmodel/v2/kernel';
import { writeFileSync } from 'node:fs';
it('prof', () => {
  const photons = Number(process.env.PH ?? 4000);
  const bm = (process.env.BM ?? 'patch') as 'patch' | 'physical';
  const prior = priorModel();
  let t = performance.now();
  const truth = anchorWhite(drawTruth(prior, 5));
  const sim = simulateObs({ truth, photons: 4000, noise: 0.004 });
  console.log(
    'simulate s',
    ((performance.now() - t) / 1000).toFixed(1),
    'obs',
    sim.obs.length,
  );
  const layout = buildLayout(prior, sim.obs, { blackModel: bm });
  const eng = new Engine(prior, sim.obs, layout);
  console.log(
    'unique predictions',
    eng.preds.length,
    'params',
    layout.defs.length,
    'residual rows',
    eng.m,
  );
  const x0 = startVector(layout);
  // capture the request
  const gen = eng.evaluate(x0, photons, 0, true);
  const req = gen.next().value as EvalRequest;
  console.log('blackModel', req.model.blackModel, 'photons', photons);
  // structured clone cost of the request
  t = performance.now();
  const rc = structuredClone(req);
  const tReqClone = performance.now() - t;
  // full evalRequest in thread
  t = performance.now();
  const res = evalRequest(req);
  const tEval = performance.now() - t;
  t = performance.now();
  structuredClone(res);
  const tResClone = performance.now() - t;
  let steps = 0;
  for (const r of res) steps += r.steps;
  // kernel-only: rebuild inputs (timed separately) then run kernel
  let tBuild = 0,
    tKern = 0,
    kSteps = 0,
    nRuns = 0;
  const flags = {
    mut: true,
    alb: true,
    g: true,
    ri: true,
    rback: req.model.interior.kind === 'mirror',
    lambert: true,
  };
  const perPred: number[] = [];
  for (const it of req.items) {
    let tp = 0;
    for (let ch = 0; ch < 3; ch++) {
      let a = performance.now();
      const b = buildKernelInput(
        req.model,
        it.recipe,
        it.geometry,
        ch,
        photons,
        it.seed,
        flags,
      );
      tBuild += performance.now() - a;
      a = performance.now();
      const o = runKernel(b.input);
      const d = performance.now() - a;
      tKern += d;
      tp += d;
      kSteps += o.steps;
      nRuns++;
    }
    perPred.push(tp);
  }
  t = performance.now();
  const tEnd = gen.next(res);
  const tPost = performance.now() - t;
  perPred.sort((a, b) => a - b);
  const jsonBytes = JSON.stringify(req).length + JSON.stringify(res).length;
  const out = {
    photons,
    blackModel: bm,
    preds: req.items.length,
    evalRequest_s: tEval / 1000,
    steps,
    stepsPerSec: steps / (tEval / 1000),
    kernelOnly_s: tKern / 1000,
    kernelRuns: nRuns,
    kernelSteps: kSteps,
    buildInput_s: tBuild / 1000,
    reqClone_ms: tReqClone,
    resClone_ms: tResClone,
    jsonKB: jsonBytes / 1024,
    engineResidualJacobian_ms: tPost,
    perPredChannelTriple_ms: {
      median: perPred[perPred.length >> 1],
      p90: perPred[Math.floor(perPred.length * 0.9)],
      max: perPred[perPred.length - 1],
    },
  };
  console.log(JSON.stringify(out, null, 1));
  writeFileSync(
    `${process.env.SIM_OUT ?? '.'}/fitpass_${bm}_${photons}.json`,
    JSON.stringify(out),
  );
});
