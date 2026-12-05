// Scores the photos of plate v3 geometry A' against the pre-registered rule (project/test-prints/plate-v3-A/predictions.md).
// Input: MEASURED=<json {F: MeasuredV3[], T: MeasuredV3[]}> (the output of measureV3 per photo, readings only; for the paper path
//   the photos measured with reference 'paper' and PAPER=1), PAPER_STRIPS=<json {F: {piece: cells}, T: ...}> optional (paper cells
//   [{x, lin:[r,g,b]}] for the evenness control). OUT=<dir>. The prediction uses the measured camera psi, the same model, seeds
//   and photons as plate_a_predict.sim.ts (PHOTONS default 200000; about 40 CPU-minutes: run on GitHub, app/sims/README.md).
// Nothing is tuned: thresholds are the constants below, copied from predictions.md before any photo existed.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import {
  PHOTONS,
  classOf,
  pinItems,
  pinLoo,
  plateAPlan,
  plateObservations,
  predKeyOf,
  predictUnique,
  quantile,
  safeLab,
  scoreObservations,
  shippedV2,
  summary,
} from './plateALib';
import { deltaE00, type RGB } from '../src/lib/color';
import { PIN_OF } from '../src/lib/calibration/v3/layout';
import type { MeasuredV3 } from '../src/lib/calibration/v3/types';

/** Pre-registered constants (predictions.md, section "Thresholds"). */
export const THRESH = {
  /** class explained band E_c: median dE00 that the photo floor (1.0) and the 1D bias explain without model error */
  band: {
    wall: 2.0,
    roof: 2.0,
    top: 2.2,
    'skin over K': 1.2,
    'skin over W': 3.6,
    wedge: 2.1,
    pinW: 3.3,
    pinK: 1.5,
  },
  overallConsistent: 2.5,
  overallMisfit: 4.0,
  classMisfitFactor: 1.5,
  minReadable: 100,
  kOverW: 0.08,
  paperResidual: 0.03,
  pinLumMedian: 0.03,
  pinLumMax: 0.07,
} as const;

const read = (p: string | undefined) =>
  p ? JSON.parse(readFileSync(p, 'utf8')) : undefined;

it('score', () => {
  const measured = read(process.env.MEASURED) as
    { F: MeasuredV3[]; T: MeasuredV3[] } | undefined;
  if (!measured) return;
  const photons = Number(process.env.PHOTONS ?? PHOTONS);
  const plan = plateAPlan();
  const obs = plateObservations(plan, measured);
  const items = obs.flatMap((o) => [o, ...(o.ref ? [o.ref.k, o.ref.w] : [])]);
  const { map } = predictUnique(shippedV2(), items, photons);
  const scored = scoreObservations(obs, map);
  const classes = [
    'wall',
    'roof',
    'top',
    'skin over K',
    'skin over W',
    'wedge',
  ] as const;
  const byClass = Object.fromEntries(
    classes.map((c) => [
      c,
      summary(scored.filter((s) => s.cls === c).map((s) => s.dE00)),
    ]),
  );
  const labels = [
    ...new Set(
      scored
        .filter((s) => s.unit !== undefined && s.cls !== 'wedge')
        .map((s) => s.unit!),
    ),
  ];
  const byRecipe = Object.fromEntries(
    labels.map((u) => [
      u,
      summary(
        scored
          .filter((s) => s.unit === u && s.cls !== 'wedge')
          .map((s) => s.dE00),
      ),
    ]),
  );
  const all = scored.map((s) => s.dE00);
  // pins: leave-one-out, on the model's footing
  const readings = new Map<string, RGB>();
  for (const m of [...measured.F, ...measured.T])
    for (const r of m.readings) if (r.n > 0) readings.set(r.id, r.lin);
  const pins = pinItems(plan);
  const featGeom = new Map<string, { K: RGB; W: RGB }>();
  for (const o of obs) {
    const pf = PIN_OF[o.feature];
    if (pf && o.ref && !featGeom.has(pf))
      featGeom.set(pf, {
        K: map.get(predKeyOf(o.ref.k))!.value,
        W: map.get(predKeyOf(o.ref.w))!.value,
      });
  }
  featGeom.set('pinMid', featGeom.get('pinMid') ?? featGeom.get('pinLow')!);
  const pinScores = pins.flatMap((p) => {
    const loo = pinLoo(pins, (id) => readings.get(id), p);
    const g = featGeom.get(p.feature);
    if (!loo || !g) return [];
    const v = [0, 1, 2].map(
      (c) => g.K[c] + loo.q[c] * (g.W[c] - g.K[c]),
    ) as RGB;
    const pred = p.colour === 'K' ? g.K : g.W;
    return [
      {
        id: p.id,
        colour: p.colour,
        feature: p.feature,
        dE00: deltaE00(safeLab(pred), safeLab(v)),
        lumErr: loo.lumErr,
      },
    ];
  });
  const pinW = pinScores.filter((p) => p.colour === 'W'),
    pinK = pinScores.filter((p) => p.colour === 'K');
  // controls
  const rawMean = (id: string) => {
    const v = readings.get(id);
    return v ? (v[0] + v[1] + v[2]) / 3 : NaN;
  };
  const kOverW = ['pinMid', 'pinTop'].map((f) => {
    const ks = pins
      .filter((p) => p.feature === f && p.colour === 'K')
      .map((p) => rawMean(p.id));
    const ws = pins
      .filter((p) => p.feature === f && p.colour === 'W')
      .map((p) => rawMean(p.id));
    const m = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    return { feature: f, ratio: m(ks) / m(ws) };
  });
  const wLum = pinW
    .filter((p) => p.feature === 'pinMid' || p.feature === 'pinTop')
    .map((p) => Math.abs(p.lumErr));
  const strips = read(process.env.PAPER_STRIPS) as
    Record<string, Record<string, { x: number; lin: RGB }[]>> | undefined;
  const paperRes: { photo: string; piece: string; maxResidual: number }[] = [];
  for (const [photo, pcs] of Object.entries(strips ?? {}))
    for (const [piece, cells] of Object.entries(pcs)) {
      const ys = cells.map((c) => (c.lin[0] + c.lin[1] + c.lin[2]) / 3),
        xs = cells.map((c) => c.x);
      const n = xs.length,
        mx = xs.reduce((a, b) => a + b, 0) / n,
        my = ys.reduce((a, b) => a + b, 0) / n;
      const b =
        xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) /
        xs.reduce((s, x) => s + (x - mx) ** 2, 0);
      paperRes.push({
        photo,
        piece,
        maxResidual: Math.max(
          ...xs.map((x, i) => Math.abs(ys[i] - (my + b * (x - mx))) / my),
        ),
      });
    }
  const controls = {
    kOverW: kOverW.map((k) => ({ ...k, ok: k.ratio <= THRESH.kOverW })),
    paper: paperRes.map((p) => ({
      ...p,
      ok: p.maxResidual <= THRESH.paperResidual,
    })),
    wPinLoo: {
      median: quantile(wLum, 0.5),
      max: Math.max(...wLum),
      ok:
        quantile(wLum, 0.5) <= THRESH.pinLumMedian &&
        Math.max(...wLum) <= THRESH.pinLumMax,
    },
  };
  const unusable =
    controls.kOverW.some((k) => !k.ok) || controls.paper.some((p) => !p.ok);
  const inconclusive =
    unusable || !controls.wPinLoo.ok || scored.length < THRESH.minReadable;
  const o = summary(all);
  const classOver = classes.filter((c) => byClass[c].median > THRESH.band[c]);
  const classMisfit = classes.filter(
    (c) => byClass[c].median > THRESH.classMisfitFactor * THRESH.band[c],
  );
  const verdict = unusable
    ? 'PRINT UNUSABLE (control failed; not a verdict)'
    : inconclusive
      ? 'INCONCLUSIVE'
      : o.median <= THRESH.overallConsistent && !classOver.length
        ? 'SHIPPED MODEL CONSISTENT WITH THE PLATE (no model error detectable above the geometry and photo floor)'
        : o.median > THRESH.overallMisfit || classMisfit.length
          ? `SHIPPED MODEL MISFIT (${classMisfit.join(', ') || 'overall'})`
          : `SHIPPED MODEL PARTLY OFF (classes above band: ${classOver.join(', ')})`;
  const out = {
    photons,
    paper: process.env.PAPER === '1',
    overall: o,
    byClass,
    byRecipe,
    pinW: summary(pinW.map((p) => p.dE00)),
    pinK: summary(pinK.map((p) => p.dE00)),
    controls,
    verdict,
    scored,
    pinScores,
  };
  const dir = process.env.OUT ?? 'scratch_tmp';
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'score.json'), JSON.stringify(out, null, 1));
  console.log(
    'RESULT ' +
      JSON.stringify({
        overall: o,
        byClass,
        pinW: out.pinW,
        pinK: out.pinK,
        controls,
        verdict,
      }),
  );
  void classOf;
}, 21_600_000);
