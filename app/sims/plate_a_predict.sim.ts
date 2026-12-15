// Pre-registered predictions of plate v3 geometry A' as the shipped model gives them (see plateALib.ts).
// PMODE=shard (default): PSI=nominal|alt, SHARD=i/n, PHOTONS (default 200000): predicts the unique (recipe, geometry) pairs
//   with index % n == i, two seeds each, prints one `PRED {json}` line per pair (artifact downloads are blocked, so the log carries the numbers).
// PMODE=windows: OUT=<dir>: writes windows.json (the app's sample boxes in mm, with their statistic).
// PMODE=merge: PRED_FILE=<concatenated PRED lines of all shards, both PSI values>, OUT=<dir>: writes predictions.json and
//   predictions-tables.md (the numbers of project/test-prints/plate-v3-A/predictions.md).
// Run: npx vitest run -c sims/vitest.sims.config.ts sims/plate_a_predict.sim.ts
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { deltaE00, linToHex, type RGB } from '../src/lib/color';
import {
  PHOTONS,
  PHOTON_SEEDS,
  PSI,
  classOf,
  pinItems,
  plateAPlan,
  plateObservations,
  predKeyOf,
  predictUnique,
  safeLab,
  scoreObservations,
  shippedV2,
  summary,
  syntheticPhotos,
  type Pred,
} from './plateALib';
import { PIN_OF, layoutBoxes } from '../src/lib/calibration/v3/layout';
import type { ObservationV2 } from '../src/lib/calibration/v3/types';

const MODE = process.env.PMODE ?? 'shard';
const PSI_NAME = (process.env.PSI ?? 'nominal') as 'nominal' | 'alt';
const sha = (s: string) =>
  createHash('sha1').update(s).digest('hex').slice(0, 12);

function build(psi: 'nominal' | 'alt') {
  const plan = plateAPlan();
  const photos = syntheticPhotos(plan);
  const obs = plateObservations(plan, photos, PSI[psi]);
  const items = obs.flatMap((o) => [o, ...(o.ref ? [o.ref.k, o.ref.w] : [])]);
  const uniq: Pick<ObservationV2, 'recipe' | 'geometry'>[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    const k = predKeyOf(it);
    if (!seen.has(k)) {
      seen.add(k);
      uniq.push(it);
    }
  }
  return { plan, obs, uniq };
}

it('shard', () => {
  if (MODE !== 'shard') return;
  const [si, sn] = (process.env.SHARD ?? '0/1').split('/').map(Number);
  const photons = Number(process.env.PHOTONS ?? PHOTONS);
  const { uniq } = build(PSI_NAME);
  const m = shippedV2();
  uniq.forEach((u, idx) => {
    if (idx % sn !== si) return;
    const t = Date.now();
    const { map, seedSpread } = predictUnique(m, [u], photons);
    const key = predKeyOf(u);
    const p = map.get(key)!;
    console.log(
      'PRED ' +
        JSON.stringify({
          psi: PSI_NAME,
          idx,
          h: sha(key),
          photons,
          seeds: PHOTON_SEEDS,
          value: p.value,
          sd: p.sd,
          spread: seedSpread.get(key),
          ms: Date.now() - t,
        }),
    );
  });
}, 21_600_000);

// ---- merge -------------------------------------------------------------------------------------------------------

const SLOT = ['C', 'M', 'Y', 'K', 'W'];
const label = (o: Pick<ObservationV2, 'recipe'>) =>
  o.recipe.comps
    .map((c, i) => `${SLOT[c]}${Math.round(o.recipe.ratios[i] * 100)}`)
    .join('')
    .replace(/^([CMYKW])100$/, '$1');

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (r: () => number) =>
  Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());

it('merge', () => {
  if (MODE !== 'merge') return;
  const lines = readFileSync(process.env.PRED_FILE!, 'utf8').split('\n');
  const byPsi: Record<string, Map<string, Pred & { spread: number }>> = {
    nominal: new Map(),
    alt: new Map(),
  };
  let photonsSeen = new Set<number>();
  for (const l of lines) {
    const mm = l.match(/PRED (\{.*\})/);
    if (!mm) continue;
    const r = JSON.parse(mm[1]);
    byPsi[r.psi].set(r.h, { value: r.value, sd: r.sd, spread: r.spread });
    photonsSeen.add(r.photons);
  }
  const preds = (psi: 'nominal' | 'alt') => {
    const { plan, obs, uniq } = build(psi);
    const map = new Map<string, Pred>();
    const spread = new Map<string, number>();
    for (const u of uniq) {
      const k = predKeyOf(u);
      const p = byPsi[psi].get(sha(k));
      if (!p) throw new Error(`missing prediction ${psi} ${sha(k)}`);
      map.set(k, p);
      spread.set(k, p.spread);
    }
    return { plan, obs, uniq, map, spread };
  };
  const nom = preds('nominal'),
    alt = preds('alt');
  const R = rng(12345);
  const DRAWS = 400;
  const rows = nom.obs.map((o, i) => {
    const Rx = nom.map.get(predKeyOf(o))!,
      K = nom.map.get(predKeyOf(o.ref!.k))!,
      W = nom.map.get(predKeyOf(o.ref!.w))!;
    const q = [0, 1, 2].map(
      (c) => (Rx.value[c] - K.value[c]) / (W.value[c] - K.value[c]),
    ) as RGB;
    const draws: number[] = [];
    for (let d = 0; d < DRAWS; d++) {
      const ex = Rx.value.map((v, c) => v + gauss(R) * Rx.sd[c]) as RGB;
      const ek = K.value.map((v, c) => v + gauss(R) * K.sd[c]) as RGB;
      const ew = W.value.map((v, c) => v + gauss(R) * W.sd[c]) as RGB;
      const vm = [0, 1, 2].map((c) => ek[c] + q[c] * (ew[c] - ek[c])) as RGB;
      draws.push(deltaE00(safeLab(ex), safeLab(vm)));
    }
    const a = alt.obs[i];
    const Ra = alt.map.get(predKeyOf(a))!.value,
      Ka = alt.map.get(predKeyOf(a.ref!.k))!.value,
      Wa = alt.map.get(predKeyOf(a.ref!.w))!.value;
    // alt-psi sample on the same footing (references moved with psi too)
    const qa = [0, 1, 2].map((c) => (Ra[c] - Ka[c]) / (Wa[c] - Ka[c])) as RGB;
    const vAlt = [0, 1, 2].map(
      (c) => K.value[c] + qa[c] * (W.value[c] - K.value[c]),
    ) as RGB;
    return {
      id: o.id,
      class: classOf(o),
      feature: o.feature,
      photo: o.photo,
      piece: o.piece,
      unit: o.unit,
      label: o.unit !== undefined ? label(o) : label(o),
      orient: o.orient,
      sigma: o.sigma,
      psi: o.geometry.psi,
      sample: {
        lin: Rx.value.map((x) => +x.toFixed(5)),
        sd: Rx.sd.map((x) => +x.toExponential(2)),
        lab: safeLab(Rx.value).map((x) => +x.toFixed(2)),
        hex: linToHex(Rx.value),
      },
      refK: K.value.map((x) => +x.toFixed(5)),
      refW: W.value.map((x) => +x.toFixed(5)),
      qPred: q.map((x) => +x.toFixed(4)),
      noiseFloorDE00: +summary(draws).median.toFixed(3),
      seedSpreadDE00: +(nom.spread.get(predKeyOf(o)) ?? NaN).toFixed(3),
      psiAltShiftDE00: +deltaE00(safeLab(Rx.value), safeLab(vAlt)).toFixed(3),
    };
  });
  // pins: predicted reading of each pin feature = the K or W reference prediction of that feature
  const featPred = new Map<string, { K: Pred; W: Pred }>();
  for (const o of nom.obs) {
    const pf = PIN_OF[o.feature];
    if (!pf || !o.ref) continue;
    if (!featPred.has(pf))
      featPred.set(pf, {
        K: nom.map.get(predKeyOf(o.ref.k))!,
        W: nom.map.get(predKeyOf(o.ref.w))!,
      });
  }
  featPred.set('pinMid', featPred.get('pinMid')!);
  featPred.set('pinLow', featPred.get('pinLow')!);
  const items = pinItems(nom.plan);
  const pins = items.map((p) => {
    const f = featPred.get(p.feature)!;
    const R = p.colour === 'K' ? f.K : f.W;
    const interior =
      items.some(
        (x) =>
          x.piece === p.piece &&
          x.feature === p.feature &&
          x.colour === p.colour &&
          x.x < p.x &&
          x.pin !== p.pin,
      ) &&
      items.some(
        (x) =>
          x.piece === p.piece &&
          x.feature === p.feature &&
          x.colour === p.colour &&
          x.x > p.x &&
          x.pin !== p.pin,
      );
    return {
      id: p.id,
      photo: p.photo,
      piece: p.piece,
      pin: p.pin,
      colour: p.colour,
      feature: p.feature,
      xMm: +p.x.toFixed(2),
      qPred: p.colour === 'K' ? 0 : 1,
      lin: R.value.map((x) => +x.toFixed(5)),
      hex: linToHex(R.value),
      looScored: interior,
    };
  });
  // wedge references (bare tiles) are part of the observation refs: list them once
  const classes = [
    'wall',
    'roof',
    'top',
    'skin over K',
    'skin over W',
    'wedge',
  ];
  const stats = Object.fromEntries(
    classes.map((c) => {
      const r = rows.filter((x) => x.class === c);
      return [
        c,
        {
          n: r.length,
          noiseFloorMedian: +summary(
            r.map((x) => x.noiseFloorDE00),
          ).median.toFixed(3),
          noiseFloorMax: +Math.max(...r.map((x) => x.noiseFloorDE00)).toFixed(
            3,
          ),
          seedSpreadMedian: +summary(
            r.map((x) => x.seedSpreadDE00),
          ).median.toFixed(3),
          seedSpreadMax: +Math.max(...r.map((x) => x.seedSpreadDE00)).toFixed(
            3,
          ),
          psiAltShiftMedian: +summary(
            r.map((x) => x.psiAltShiftDE00),
          ).median.toFixed(3),
          psiAltShiftMax: +Math.max(...r.map((x) => x.psiAltShiftDE00)).toFixed(
            3,
          ),
        },
      ];
    }),
  );
  // plumbing check of the scorer: raw readings built from the predicted q must score 0
  const probe = nom.obs.map((o) => {
    const K = nom.map.get(predKeyOf(o.ref!.k))!.value,
      Rx = nom.map.get(predKeyOf(o))!.value,
      W = nom.map.get(predKeyOf(o.ref!.w))!.value;
    const rk: RGB = [0.02, 0.02, 0.02],
      rw: RGB = [0.8, 0.8, 0.8];
    const raw = [0, 1, 2].map(
      (c) => rk[c] + ((Rx[c] - K[c]) / (W[c] - K[c])) * (rw[c] - rk[c]),
    ) as RGB;
    return {
      ...o,
      raw,
      ref: { k: { ...o.ref!.k, raw: rk }, w: { ...o.ref!.w, raw: rw } },
    };
  });
  const probeMax = Math.max(
    ...scoreObservations(probe, nom.map).map((s) => s.dE00),
  );
  const sh = (c: string) => execSync(c).toString().trim();
  const modelPath = join(
    import.meta.dirname,
    '..',
    'src',
    'assets',
    'model_cone.json',
  );
  const meta = {
    title:
      "P3C calibration plate v3, geometry A': pre-registered predictions of the shipped model",
    written: process.env.WRITTEN ?? '2026-12-05',
    statement:
      'Written before any photo of this print exists. Fresh test set: nothing may be tuned or edited after the first photo is seen.',
    appCommit: process.env.APP_COMMIT ?? sh('git rev-parse HEAD'),
    modelFile: 'app/tests/fixtures/historical/model_cone.json',
    modelSha256: createHash('sha256')
      .update(readFileSync(modelPath))
      .digest('hex'),
    model:
      'v1ToV2(modelFromJson(model_cone.json)) with interior cavity, blackModel patch (DEFAULT_BLACK_MODEL), as the app predicts before calibration',
    photons: [...photonsSeen],
    seeds: PHOTON_SEEDS,
    psiNominal: PSI.nominal,
    psiAlt: PSI.alt,
    noiseDraws: DRAWS,
    uniquePredictions: nom.uniq.length,
    scorerPlumbingMaxDE00: +probeMax.toFixed(6),
    plan: {
      units: nom.plan.units.length,
      pieces: nom.plan.pieces.map((p) => ({
        id: p.id,
        kind: p.kind,
        units: p.units.length,
        pins: p.pinCount,
      })),
      geometry: nom.plan.geometry,
    },
  };
  const outDir = process.env.OUT ?? 'scratch_tmp';
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    join(outDir, 'predictions.json'),
    JSON.stringify(
      { meta, classStats: stats, observations: rows, pins },
      null,
      1,
    ),
  );
  // tables
  const f = (v: { lab: number[]; hex: string }) =>
    `${v.lab.join(' ')} ${v.hex}`;
  let md =
    '## Predicted value of every observation (shipped model, nominal camera)\n\n';
  md +=
    "Value = the sample on the model's footing (what the measured value is compared with after pair normalisation). Lab D65, hex; q = (sample - K ref) / (W ref - K ref), r g b. Floor = median kernel-noise dE00 of the prediction pipeline; spread = dE00 between the two seeds; psi-alt = dE00 shift when the camera is 10 deg above (F) / 5 deg tilted (T) instead of level.\n\n";
  for (const cls of classes) {
    const r = rows.filter((x) => x.class === cls);
    md += `### ${cls} (${r.length})\n\n| Id | Recipe | psi | Lab, hex | q r g b | floor | spread | psi-alt |\n|---|---|---|---|---|---|---|---|\n`;
    for (const x of r)
      md += `| ${x.id} | ${x.label} | ${x.psi} | ${f(x.sample)} | ${x.qPred.join(' ')} | ${x.noiseFloorDE00} | ${x.seedSpreadDE00} | ${x.psiAltShiftDE00} |\n`;
    md += '\n';
  }
  md +=
    '### pins (90 readings; leave-one-out scored where marked)\n\n| Id | Colour | Feature | x (mm) | Predicted q | hex | LOO scored |\n|---|---|---|---|---|---|---|\n';
  for (const p of pins)
    md += `| ${p.id} | ${p.colour} | ${p.feature} | ${p.xMm} | ${p.qPred} | ${p.hex} | ${p.looScored ? 'yes' : 'no'} |\n`;
  writeFileSync(join(outDir, 'predictions-tables.md'), md + '\n');
  writeFileSync(
    join(outDir, 'classStats.json'),
    JSON.stringify({ stats, probeMax }, null, 1),
  );
  console.log(
    JSON.stringify({ stats, probeMax, n: rows.length, pins: pins.length }),
  );
}, 3_600_000);

it('windows', () => {
  if (MODE !== 'windows') return;
  const plan = plateAPlan();
  const rows = plan.pieces.flatMap((pc, piece) =>
    (['F', 'T'] as const)
      .filter((photo) => pc.photos.includes(photo))
      .flatMap((photo) =>
        layoutBoxes(plan, photo, undefined, piece).map((b) => ({
          id: b.id,
          piece: b.piece,
          photo,
          feature: b.feature,
          stat: b.stat,
          widthMm: +Math.hypot(
            b.corners3d[1][0] - b.corners3d[0][0],
            b.corners3d[1][1] - b.corners3d[0][1],
          ).toFixed(2),
          corners3dMm: b.corners3d.map((c) => c.map((v) => +v.toFixed(2))),
          refs: b.refs,
        })),
      ),
  );
  const dir = process.env.OUT ?? 'scratch_tmp';
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'windows.json'), JSON.stringify(rows, null, 1));
  console.log('windows', rows.length);
});
