// Controls 1 to 4 of plate v3 A' (predictions.md) from measured photo JSONs (plate_a_measure.sim.ts), CONTROLS ONLY:
// no model, no prediction and no dE00 is computed or printed here. Same formulas as plate_a_score_multi.sim.ts
// (control 1 K/W pin ratio, 2 usable pins, 3 paper evenness, 4 W-pin neighbours); control 3 follows the erratum of
// Dec 6 (a strip needs >= 6 of its 8 cells, else "not evaluable -> retake").
// Input: SETS=<json {name:{F:[keys],T:[keys],label?}}>, MDIR=<dir of <key>.json>, OUT=<file>, ONLY=<name>,
// MIN_CELLS (default 6).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { pinItems, pinLoo, plateAPlan, quantile } from './plateALib';
import { pinPlace } from '../src/lib/calibration/v3/pins';
import { CLIP_WARN, CRUSH_WARN } from '../src/lib/calibration/v3/observations';
import { MAX_NUB_BLACK } from '../src/lib/calibration/measure';
import { THRESH } from './plate_a_score.sim';
import type { RGB } from '../src/lib/color';

const mean3 = (v: RGB) => (v[0] + v[1] + v[2]) / 3;
const NEED = Number(process.env.MIN_CELLS ?? 6);

it('controls', () => {
  const sets = JSON.parse(readFileSync(process.env.SETS!, 'utf8')) as Record<
    string,
    { F: string[]; T: string[]; label?: string }
  >;
  const mdir = process.env.MDIR!;
  const plan = plateAPlan();
  const result: Record<string, unknown> = {};
  for (const [name, set] of Object.entries(sets)) {
    if (process.env.ONLY && process.env.ONLY !== name) continue;
    const load = (k: string) =>
      JSON.parse(readFileSync(join(mdir, k + '.json'), 'utf8'));
    const jF = set.F.map(load),
      jT = set.T.map(load);
    const readings = new Map<string, RGB>();
    for (const j of [...jF, ...jT])
      for (const r of j.readings as { id: string; n: number; lin: RGB }[])
        if (r.n > 0) readings.set(r.id, r.lin);
    const pins = pinItems(plan);
    const rawMean = (id: string) => {
      const v = readings.get(id);
      return v ? mean3(v) : NaN;
    };
    const m = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    const kOverW = (['pinMid', 'pinTop'] as const).map((f) => {
      const ks = pins
        .filter((p) => p.feature === f && p.colour === 'K')
        .map((p) => rawMean(p.id))
        .filter(Number.isFinite);
      const ws = pins
        .filter((p) => p.feature === f && p.colour === 'W')
        .map((p) => rawMean(p.id))
        .filter(Number.isFinite);
      const ratio = m(ks) / m(ws);
      return { feature: f, ratio, ok: ratio <= THRESH.kOverW };
    });
    const usable: unknown[] = [];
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
            const isW = pinPlace(plan, Number(parts[2])).colour === 'W';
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
    const paper = [
      ['F', jF],
      ['T', jT],
    ].flatMap(([ph, js]) =>
      (js as never as any[]).map((j) => {
        const cells = (j.paper ?? []) as { x: number; reading: { lin: RGB } }[];
        const base = {
          key: j.key,
          photo: ph,
          piece: j.piece,
          cells: cells.length,
        };
        if (cells.length < NEED)
          return {
            ...base,
            status: 'not evaluable -> retake' as const,
            ok: false,
          };
        const ys = cells.map((c) => mean3(c.reading.lin)),
          xs = cells.map((c) => c.x);
        const n = xs.length,
          mx = m(xs),
          my = m(ys);
        const b =
          xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) /
          xs.reduce((s, x) => s + (x - mx) ** 2, 0);
        const maxResidual = Math.max(
          ...xs.map((x, i) => Math.abs(ys[i] - (my + b * (x - mx))) / my),
        );
        void n;
        return {
          ...base,
          maxResidual,
          falloff: Math.max(...ys) / Math.min(...ys),
          status: maxResidual <= THRESH.paperResidual ? 'pass' : 'FAIL',
          ok: maxResidual <= THRESH.paperResidual,
        };
      }),
    );
    const wLum = pins
      .filter(
        (p) =>
          p.colour === 'W' &&
          (p.feature === 'pinMid' || p.feature === 'pinTop'),
      )
      .flatMap((p) => {
        const l = pinLoo(pins, (id) => readings.get(id), p);
        return l ? [Math.abs(l.lumErr)] : [];
      });
    const wPinLoo = {
      median: quantile(wLum, 0.5),
      max: Math.max(...wLum),
      n: wLum.length,
      ok:
        quantile(wLum, 0.5) <= THRESH.pinLumMedian &&
        Math.max(...wLum) <= THRESH.pinLumMax,
    };
    result[name] = {
      label: set.label,
      control1: kOverW,
      control2: usable,
      control3: paper,
      control4: wPinLoo,
    };
    const p3 = paper as { ok: boolean; status: string }[];
    console.log(
      'CONTROLS',
      name,
      JSON.stringify({
        c1: kOverW.map(
          (k) => `${k.feature} ${k.ratio.toFixed(3)} ${k.ok ? 'ok' : 'FAIL'}`,
        ),
        c2: (usable as { ok: boolean }[]).every((u) => u.ok) ? 'pass' : 'FAIL',
        c3: p3.map((p) => JSON.stringify(p)),
        c4: wPinLoo,
      }),
    );
  }
  if (process.env.OUT)
    writeFileSync(process.env.OUT, JSON.stringify(result, null, 1));
});
