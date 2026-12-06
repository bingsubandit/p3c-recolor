// Scores measured photo sets of plate v3 geometry A' against the pre-registered predictions (predictions.md), as
// plate_a_score.sim.ts does (same model, seeds, photons, thresholds, scoring formula from plateALib), for several photo
// sets in one run, both normalisations (pair = primary, paper = secondary), per-observation Rx and v written out.
// Input: SETS=<json {name: {F:[keys], T:[keys]}}> keys name <MDIR>/<key>.json written by plate_a_measure.sim.ts;
// ONLY=<name> to run one set; OUT=<dir>; PHOTONS (default 200000). Nothing is tuned: THRESH is copied from the registered scorer.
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
  measuredOnModelFooting,
  shippedV2,
  summary,
} from './plateALib';
import { deltaE00, type RGB } from '../src/lib/color';
import { PIN_OF } from '../src/lib/calibration/v3/layout';
import {
  paperNormalise,
  type PaperCell,
} from '../src/lib/calibration/v3/paper';
import { CLIP_WARN, CRUSH_WARN } from '../src/lib/calibration/v3/observations';
import { MAX_NUB_BLACK } from '../src/lib/calibration/measure';
import type {
  MeasuredV3,
  ObservationV2,
} from '../src/lib/calibration/v3/types';
import { THRESH } from './plate_a_score.sim';

const classes = [
  'wall',
  'roof',
  'top',
  'skin over K',
  'skin over W',
  'wedge',
] as const;
const mean3 = (v: RGB) => (v[0] + v[1] + v[2]) / 3;

it('score-multi', () => {
  const sets = JSON.parse(readFileSync(process.env.SETS!, 'utf8')) as Record<
    string,
    { F: string[]; T: string[]; label?: string }
  >;
  const mdir = process.env.MDIR!;
  const photons = Number(process.env.PHOTONS ?? PHOTONS);
  const out = process.env.OUT ?? 'scratch_tmp';
  mkdirSync(out, { recursive: true });
  const plan = plateAPlan();
  const model = shippedV2();
  for (const [name, set] of Object.entries(sets)) {
    if (process.env.ONLY && process.env.ONLY !== name) continue;
    const load = (k: string) =>
      JSON.parse(readFileSync(join(mdir, k + '.json'), 'utf8'));
    const jF = set.F.map(load),
      jT = set.T.map(load);
    const toM = (j: {
      piece: number;
      camera: never;
      readings: never;
      features: never;
      issues: never;
    }): MeasuredV3 =>
      ({
        piece: j.piece,
        camera: j.camera,
        readings: j.readings,
        features: j.features,
        issues: j.issues,
        raw: true,
      }) as MeasuredV3;
    const pairPhotos = { F: jF.map(toM), T: jT.map(toM) };
    const obsPair = plateObservations(plan, pairPhotos);
    // paper path: A and B pieces (the wedge piece has no W pin to anchor: stays out of the paper secondary)
    const anchorOf = (
      obs: ObservationV2[],
      photo: 'F' | 'T',
      piece: number,
    ) => {
      const f = photo === 'F' ? 'wall' : 'top';
      const o = obs.find((x) => x.feature === f && x.piece === piece && x.ref);
      return o?.ref?.w;
    };
    const items0 = obsPair.flatMap((o) => [
      o,
      ...(o.ref ? [o.ref.k, o.ref.w] : []),
    ]);
    const { map, seedSpread } = predictUnique(model, items0, photons);
    void seedSpread;
    const paperPhotos: { F: MeasuredV3[]; T: MeasuredV3[] } = { F: [], T: [] };
    const paperNotes: string[] = [];
    for (const [ph, js] of [
      ['F', jF],
      ['T', jT],
    ] as const)
      for (const j of js) {
        const m = toM(j);
        const isWedge = plan.pieces[j.piece].kind === 'wedge';
        if (isWedge || !j.paper?.length) {
          paperNotes.push(`${ph} piece ${j.piece}: not on the paper path`);
          continue;
        }
        const w = anchorOf(obsPair, ph, j.piece);
        if (!w) {
          paperNotes.push(`${ph} piece ${j.piece}: no anchor geometry`);
          continue;
        }
        const pf = ph === 'F' ? 'pinMid' : 'pinTop';
        const ids = m.readings
          .filter((r) => r.id.startsWith(`${ph}:${pf}:`) && r.n > 0)
          .map((r) => r.id)
          .filter((id) => {
            const k = Number(id.split(':')[2]);
            return plan.units && (jF[0] ? true : true) && k >= 0;
          });
        // W pins only
        const wIds = ids.filter((id) => {
          const k = Number(id.split(':')[2]);
          const pl = (
            j.features as { id: string; feature: string; unit: number }[]
          ).find((f) => f.id === id);
          void pl;
          return isWPin(plan, k);
        });
        const predicted = map.get(predKeyOf(w))!.value;
        paperPhotos[ph].push(
          paperNormalise(m, j.paper as PaperCell[], { ids: wIds, predicted }),
        );
      }
    const havePaper = paperPhotos.F.length + paperPhotos.T.length > 0;
    // wedge piece and anything not paper-normalised stay out of paperObs
    const obsPaper = havePaper
      ? plateObservations(plan, paperPhotos).filter(
          (o) => o.feature !== 'wedgeK' && o.feature !== 'wedgeW',
        )
      : [];
    const itemsP = obsPaper.flatMap((o) => [
      o,
      ...(o.ref ? [o.ref.k, o.ref.w] : []),
    ]);
    const { map: mapP } = predictUnique(model, itemsP, photons);
    for (const [k, v] of mapP) if (!map.has(k)) map.set(k, v);
    const scoreOf = (obs: ObservationV2[]) =>
      obs.map((o) => {
        const Rx = map.get(predKeyOf(o))!.value;
        let v = o.raw;
        if (o.ref) {
          const RK = map.get(predKeyOf(o.ref.k))!.value,
            RW = map.get(predKeyOf(o.ref.w))!.value;
          v = measuredOnModelFooting(o.raw, o.ref.k.raw, o.ref.w.raw, RK, RW);
        }
        return {
          id: o.id,
          cls: classOf(o),
          unit: o.unit,
          piece: o.piece,
          raw: o.raw,
          Rx,
          v,
          psi: o.geometry.psi,
          dE00: deltaE00(safeLab(Rx), safeLab(v)),
        };
      });
    const scored = scoreOf(obsPair),
      scoredP = scoreOf(obsPaper);
    const stats = (sc: typeof scored) => ({
      overall: summary(sc.map((s) => s.dE00)),
      byClass: Object.fromEntries(
        classes.map((c) => [
          c,
          summary(sc.filter((s) => s.cls === c).map((s) => s.dE00)),
        ]),
      ),
      byRecipe: Object.fromEntries(
        [
          ...new Set(
            sc
              .filter((s) => s.unit !== undefined && s.cls !== 'wedge')
              .map((s) => s.unit!),
          ),
        ].map((u) => [
          u,
          summary(
            sc
              .filter((s) => s.unit === u && s.cls !== 'wedge')
              .map((s) => s.dE00),
          ),
        ]),
      ),
    });
    // pins and controls (pair photos)
    const readings = new Map<string, RGB>();
    for (const m of [...pairPhotos.F, ...pairPhotos.T])
      for (const r of m.readings) if (r.n > 0) readings.set(r.id, r.lin);
    const pins = pinItems(plan);
    const featGeom = new Map<string, { K: RGB; W: RGB }>();
    for (const o of obsPair) {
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
    const rawMean = (id: string) => {
      const v = readings.get(id);
      return v ? mean3(v) : NaN;
    };
    const kOverW = (['pinMid', 'pinTop'] as const).map((f) => {
      const m = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
      const ks = pins
        .filter((p) => p.feature === f && p.colour === 'K')
        .map((p) => rawMean(p.id))
        .filter(Number.isFinite);
      const ws = pins
        .filter((p) => p.feature === f && p.colour === 'W')
        .map((p) => rawMean(p.id))
        .filter(Number.isFinite);
      return {
        feature: f,
        ratio: m(ks) / m(ws),
        ok: m(ks) / m(ws) <= THRESH.kOverW,
      };
    });
    // control 2: usable pins per piece, photo and pin feature
    const usable: {
      photo: string;
      piece: number;
      feature: string;
      W: number;
      K: number;
      ok: boolean;
    }[] = [];
    for (const [ph, js] of [
      ['F', jF],
      ['T', jT],
    ] as const)
      for (const j of js) {
        if (plan.pieces[j.piece].kind !== 'row') continue;
        for (const f of ph === 'F'
          ? ['pinLow', 'pinMid', 'pinRoofF']
          : ['pinTop', 'pinRoofT']) {
          let W = 0,
            K = 0;
          for (const r of j.readings as {
            id: string;
            n: number;
            clipFrac: number;
            crushFrac: number;
            lin: RGB;
          }[]) {
            const parts = r.id.split(':');
            if (parts[1] !== f) continue;
            const isW = isWPin(plan, Number(parts[2]));
            if (!r.n || r.clipFrac > CLIP_WARN) continue;
            if (isW) {
              if (r.crushFrac <= CRUSH_WARN) W++;
            } else if (mean3(r.lin) <= MAX_NUB_BLACK) K++;
          }
          usable.push({
            photo: ph,
            piece: j.piece,
            feature: f,
            W,
            K,
            ok: W >= 3 && K >= 3,
          });
        }
      }
    // control 3: paper evenness (straight line in x through the paper cells), per photo and piece
    const paperRes: {
      photo: string;
      piece: number;
      maxResidual: number;
      falloff: number;
    }[] = [];
    for (const [ph, js] of [
      ['F', jF],
      ['T', jT],
    ] as const)
      for (const j of js) {
        const cells = (j.paper ?? []) as PaperCell[];
        if (cells.length < 3) continue;
        const ys = cells.map((c) => mean3(c.reading.lin)),
          xs = cells.map((c) => c.x);
        const n = xs.length,
          mx = xs.reduce((a, b) => a + b, 0) / n,
          my = ys.reduce((a, b) => a + b, 0) / n;
        const b =
          xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) /
          xs.reduce((s, x) => s + (x - mx) ** 2, 0);
        paperRes.push({
          photo: ph,
          piece: j.piece,
          cells: n,
          maxResidual: Math.max(
            ...xs.map((x, i) => Math.abs(ys[i] - (my + b * (x - mx))) / my),
          ),
          falloff: Math.max(...ys) / Math.min(...ys),
        } as never);
      }
    const wLum = pinW
      .filter((p) => p.feature === 'pinMid' || p.feature === 'pinTop')
      .map((p) => Math.abs(p.lumErr));
    const expectedIds = new Set(
      ['F', 'T'].flatMap((ph) =>
        (ph === 'F'
          ? ['wall', 'skinK', 'skinW', 'roofF']
          : ['top', 'roofT']
        ).flatMap((f) => plan.units.map((u) => `${ph}:${f}:${u.index}`)),
      ),
    );
    const haveIds = new Set(scored.map((s) => s.id));
    const wedgeExpected = jT.some((j) => plan.pieces[j.piece].kind === 'wedge')
      ? 32
      : 0;
    const unreadable = [...expectedIds].filter((id) => !haveIds.has(id));
    const controls = {
      kOverW,
      usablePins: usable,
      paper: paperRes.map((p) => ({
        ...p,
        ok: p.maxResidual <= THRESH.paperResidual,
      })),
      wPinLoo: {
        median: quantile(wLum, 0.5),
        max: Math.max(...wLum),
        n: wLum.length,
        ok:
          quantile(wLum, 0.5) <= THRESH.pinLumMedian &&
          Math.max(...wLum) <= THRESH.pinLumMax,
      },
    };
    const st = stats(scored);
    const unusable =
      controls.kOverW.some((k) => !k.ok) ||
      controls.usablePins.some((u) => !u.ok) ||
      controls.paper.some((p) => !p.ok);
    const missingPhoto = set.F.length < 2 || set.T.length < 3;
    const inconclusive =
      unusable ||
      !controls.wPinLoo.ok ||
      scored.length < THRESH.minReadable ||
      missingPhoto;
    const classOver = classes.filter(
      (c) => st.byClass[c].median > THRESH.band[c],
    );
    const classMisfit = classes.filter(
      (c) => st.byClass[c].median > THRESH.classMisfitFactor * THRESH.band[c],
    );
    const verdictRule = unusable
      ? 'PRINT UNUSABLE'
      : st.overall.median <= THRESH.overallConsistent && !classOver.length
        ? 'SHIPPED MODEL CONSISTENT WITH THE PLATE'
        : st.overall.median > THRESH.overallMisfit || classMisfit.length
          ? `SHIPPED MODEL MISFIT (${classMisfit.join(', ') || 'overall'})`
          : `SHIPPED MODEL PARTLY OFF (classes above band: ${classOver.join(', ')})`;
    // the registered scorer's own order: control failure -> UNUSABLE; INCONCLUSIVE next; then the words
    const verdict = unusable
      ? 'PRINT UNUSABLE (control failed; not a verdict)'
      : inconclusive
        ? `INCONCLUSIVE (rule outcome if all conditions held: ${verdictRule})`
        : verdictRule;
    const res = {
      name,
      label: set.label,
      photons,
      set,
      wedgeExpected,
      nObs: scored.length,
      unreadable,
      pair: {
        ...st,
        pinW: summary(pinW.map((p) => p.dE00)),
        pinK: summary(pinK.map((p) => p.dE00)),
      },
      paper: havePaper ? { ...stats(scoredP), notes: paperNotes } : null,
      controls,
      verdict,
      verdictRule,
      classOver,
      classMisfit,
      scored,
      scoredPaper: scoredP,
      pinScores,
      gates: [...jF, ...jT].map((j) => ({
        key: j.key,
        rmsPx: j.rmsPx,
        gate: j.gate,
        issues: j.issues.map((i: { code: string }) => i.code),
      })),
    };
    writeFileSync(join(out, `score_${name}.json`), JSON.stringify(res));
    console.log(
      'SCORED',
      name,
      JSON.stringify({
        overall: st.overall,
        byClass: st.byClass,
        verdict,
        nObs: scored.length,
      }),
    );
  }
}, 21_600_000);

function isWPin(plan: ReturnType<typeof plateAPlan>, k: number): boolean {
  return pinColourOf(plan, k) === 'W';
}
import { pinPlace } from '../src/lib/calibration/v3/pins';
function pinColourOf(plan: ReturnType<typeof plateAPlan>, k: number) {
  return pinPlace(plan, k).colour;
}
