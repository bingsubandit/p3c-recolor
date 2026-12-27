// "Same card, different light" (preregistration Amendment 9, item 8) and the per-cell tables behind the results note of
// the Dec 27 photos. IT DECIDES NOTHING and runs after the one scoring, outside the pinned files. It writes data files:
// readings.json (colour values: data and ledger only), cells.json (per cell, per method: predicted minus measured) and
// samecard.json.
// Env: FREEZE_DIR, PLATE_DIR, PHOTO_DIR as for job1_score.sim.ts; PRIMARY (job1_score.json); SETTINGS; CHECK_LOG (the
// status check's log, for the black strips); OUT.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { rebuildCardPlan } from '../src/lib/calibration/card';
import { measureCard, type Corners } from '../src/lib/calibration/cardMeasure';
import {
  decodeDngPhoto,
  intakePhoto,
  MEASURE_VERSION,
  type PhotoReading,
} from '../src/lib/benchmark/intake';
import { job1Measure } from '../src/lib/benchmark/job1Reader';
import {
  loadJob1Photos,
  verifyFreeze,
  type JobScore,
  type PlateRecord,
} from '../src/lib/benchmark/job1Score';
import {
  display,
  sideOfReading,
  sidePlan,
} from '../src/lib/benchmark/job1Side';
import { memoryCache, sha256Hex } from '../src/lib/benchmark/registrationCache';
import { relativeTo } from '../src/lib/benchmark/score';
import { buildTargetsV2 } from '../src/lib/benchmark/targetsV2';
import { deltaE00, linToLab } from '../src/lib/color';

/** two-sided normal limit at 5 % / 3 channels */
const Z = 2.393979;
const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
};
const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
const ranks = (a: number[]) =>
  a.map(
    (v) =>
      a.filter((x) => x < v).length + (a.filter((x) => x === v).length - 1) / 2,
  );
/** Spearman rank correlation; null when either side is constant */
const spearman = (a: number[], b: number[]) => {
  const x = ranks(a);
  const y = ranks(b);
  const mx = mean(x);
  const my = mean(y);
  const sxy = x.reduce((s, v, i) => s + (v - mx) * (y[i] - my), 0);
  const d = Math.sqrt(
    x.reduce((s, v) => s + (v - mx) ** 2, 0) *
      y.reduce((s, v) => s + (v - my) ** 2, 0),
  );
  return d > 0 ? sxy / d : null;
};
const labOf = (rel: number[]) =>
  linToLab(display(rel as [number, number, number]));
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

it.skipIf(!process.env.CHECK_LOG)(
  'job 1 same card, different light',
  () => {
    const env = (n: string) => {
      expect(process.env[n], `${n} is required`).toBeTruthy();
      return resolve(process.env[n]!);
    };
    const read =
      (dir: string) =>
      (f: string) =>
        readFileSync(join(dir, f), 'utf8');
    const primary = JSON.parse(
      readFileSync(env('PRIMARY'), 'utf8'),
    ) as JobScore;
    const freeze = verifyFreeze(read(env('FREEZE_DIR')));
    const plateDir = env('PLATE_DIR');
    const plate = JSON.parse(read(plateDir)('plate.json')) as PlateRecord;
    const settings = new Map(
      readFileSync(env('SETTINGS'), 'utf8')
        .split(/\r?\n/)
        .slice(1)
        .filter((l) => l.trim())
        .map((l) => l.split(',').map((x) => x.trim()) as [string, string]),
    );
    const strips = new Map<string, number[]>();
    let name = '';
    for (const l of readFileSync(env('CHECK_LOG'), 'utf8').split('\n')) {
      name = /^\s+(\S+\.dng):/.exec(l)?.[1] ?? name;
      const m = /black strips, % of white: (.*)$/.exec(l);
      if (m) strips.set(name, m[1].split(',').map(Number));
    }
    const photos = loadJob1Photos(env('PHOTO_DIR'));
    const out = env('OUT');
    mkdirSync(out, { recursive: true });

    const estimateRef = freeze.manifest.references.find(
      (r) => r.arm === 'estimate',
    )!;
    const estimate = freeze.predictions.get(estimateRef.file)!;
    const cache = memoryCache();
    const cardOf = (card: 'A' | 'B') => {
      const plan = rebuildCardPlan(
        read(plateDir)(plate.cards.find((x) => x.name === card)!.planFile),
      );
      const piece = {
        pieceId: `eval2b-job1-${card}`,
        design: { file: `plan_${card}.json`, sha256: plan.planId },
        regions: plan.nubs.slice(0, plan.cells).map((n) => ({
          regionId: `cell${n.index + 1}`,
          kind: 'cell' as const,
          surface: 'wall' as const,
          angleDeg: 90,
          recipeIntended: {
            comps: [...n.recipe.slots],
            ratios: [...n.recipe.ratios],
          },
          recipeSliced: null,
          slicedSource: null,
          assignedRefs: null,
          eligibility: {
            estimate: 'confirmation' as const,
            calibrated: 'confirmation' as const,
          },
        })),
      };
      return { plan, piece };
    };
    const cards = { A: cardOf('A'), B: cardOf('B') };

    // ---- the readings, by the scoring's own reader and side check ---------------------------------------------------
    const info: Record<string, Record<string, number>> = {};
    const readings = photos.map((p) => {
      const { plan, piece } = cards[p.card];
      const decoded = decodeDngPhoto(p.bytes);
      const r: PhotoReading = intakePhoto(
        piece,
        { name: p.name, storedSha256: sha256Hex(p.bytes) },
        p.bytes,
        {
          plan,
          cache,
          decode: () => decoded,
          measure: job1Measure(measureCard),
          measureVersion: MEASURE_VERSION,
        },
      );
      let status = r.status;
      if (status === 'accepted') {
        const side = sidePlan(plan, primary.cellRecipe[p.card], estimate);
        if (sideOfReading(r, side).side !== 'front') status = 'refused';
      }
      const corners = r.registration.corners as Corners | null;
      if (status === 'accepted' && corners) {
        const [tl, tr, br, bl] = corners;
        const at = [tl, tr, br, bl].map((c) => [c.x, c.y]);
        const w = (dist(at[0], at[1]) + dist(at[3], at[2])) / 2;
        const h = (dist(at[0], at[3]) + dist(at[1], at[2])) / 2;
        const { image } = decoded;
        const xs = at.map((c) => c[0]);
        const ys = at.map((c) => c[1]);
        const luma = (x: number, y: number) => {
          const i = (y * image.width + x) * 4;
          return image.data[i] + image.data[i + 1] + image.data[i + 2];
        };
        const lap: number[] = [];
        const val: number[] = [];
        for (
          let y = Math.ceil(Math.min(...ys)) + 1;
          y < Math.max(...ys) - 1;
          y++
        )
          for (
            let x = Math.ceil(Math.min(...xs)) + 1;
            x < Math.max(...xs) - 1;
            x++
          ) {
            const v = luma(x, y);
            val.push(v);
            lap.push(
              4 * v -
                luma(x - 1, y) -
                luma(x + 1, y) -
                luma(x, y - 1) -
                luma(x, y + 1),
            );
          }
        const variance = (a: number[]) => {
          const m = mean(a);
          return a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length;
        };
        const white = r.cells.map((c) => mean([...c.refW]));
        info[p.name] = {
          // weak perspective: how much shorter the face looks than it is
          angleDeg:
            (Math.acos(Math.min(1, h / w / (plan.height / plan.width))) * 180) /
            Math.PI,
          yaw: Math.abs(Math.log(dist(at[0], at[3]) / dist(at[1], at[2]))),
          blackStripMean: mean(strips.get(p.name)!),
          blackStripMax: Math.max(...strips.get(p.name)!),
          unevenWhite: Math.max(...white) / Math.min(...white),
          sharpness: variance(lap) / variance(val),
          brightness: median(white),
          widthPx: w,
        };
      }
      return { ...r, status, card: p.card };
    });
    const accepted = readings.filter((r) => r.status === 'accepted');
    for (const card of ['A', 'B'] as const)
      expect(accepted.filter((r) => r.card === card)).toHaveLength(
        primary.cards[card].photos.filter(
          (p) => p.status === 'accepted',
        ).length,
      );

    // ---- predicted minus measured per cell (scorer's primary convention) --------------------------------------------
    const combined = {} as Record<
      'A' | 'B',
      ReturnType<typeof buildTargetsV2>['targets']
    >;
    for (const card of ['A', 'B'] as const)
      combined[card] = buildTargetsV2(
        cards[card].piece,
        readings.filter((r) => r.card === card),
      ).targets;
    const recipes = [
      ...freeze.recipesV2.unseen,
      ...freeze.recipesV2.repeats,
      ...freeze.recipesV2.slots.filter((s) => s.c && s.r),
    ];
    const chroma = (l: number[]) => Math.hypot(l[1], l[2]);
    const cells = (['A', 'B'] as const).flatMap((card) =>
      cards[card].piece.regions.map((g, i) => {
        const idx = primary.cellRecipe[card][i];
        const t = combined[card].regions.find(
          (x) => x.regionId === g.regionId,
        )!;
        const meas = labOf(t.combined!.rel);
        const diff = (file: string) => {
          const p = freeze.predictions.get(file)!;
          const rel = relativeTo(p.lin[idx], p.refK, p.refW)!;
          const pred = labOf(rel);
          let dh =
            ((Math.atan2(pred[2], pred[1]) - Math.atan2(meas[2], meas[1])) *
              180) /
            Math.PI;
          dh -= 360 * Math.round(dh / 360);
          return [
            deltaE00(pred, meas),
            pred[0] - meas[0],
            chroma(pred) - chroma(meas),
            dh,
          ];
        };
        const over = (files: string[]) => {
          const d = files.map(diff);
          return Object.fromEntries(
            ['dE00', 'dL', 'dC', 'dhDeg'].map((k, j) => [
              k,
              mean(d.map((x) => x[j])),
            ]),
          );
        };
        const methods = Object.fromEntries(
          (['coord', 'lmeb', 'lmmap'] as const).map((a) => [
            a,
            over(
              freeze.manifest.calibrations
                .filter((c) => c.arm === `cal-${a}`)
                .map((c) => c.file),
            ),
          ]),
        );
        // the table is the score's own: the same numbers
        for (const a of ['coord', 'lmeb', 'lmmap'] as const)
          expect(methods[a].dE00).toBeCloseTo(
            mean(primary.errors[a][idx]?.flat() ?? [methods[a].dE00]),
            6,
          );
        return {
          card,
          cell: g.regionId,
          recipe: idx,
          slots: recipes[idx].c,
          ratios: recipes[idx].r,
          measuredLab: meas,
          estimate: over([estimateRef.file]),
          ...methods,
        };
      }),
    );

    // ---- item 8 -----------------------------------------------------------------------------------------------------
    const typical = new Map<string, number[]>();
    for (const card of ['A', 'B'] as const)
      for (const g of cards[card].piece.regions) {
        const se = accepted
          .filter((r) => r.card === card)
          .flatMap((r) =>
            r.cells
              .filter((c) => c.regionId === g.regionId)
              .map((c) => c.relSe),
          );
        typical.set(
          card + g.regionId,
          [0, 1, 2].map((k) => median(se.map((s) => s[k]))),
        );
      }
    const loo = accepted.flatMap((r) => {
      const others = buildTargetsV2(
        cards[r.card].piece,
        accepted.filter((x) => x.card === r.card && x !== r),
      ).targets;
      return r.cells.flatMap((c) => {
        const o = others.regions.find(
          (x) => x.regionId === c.regionId,
        )?.combined;
        if (!o) return [];
        const typ = typical.get(r.card + c.regionId)!;
        const beyond = (se: readonly number[]) =>
          [0, 1, 2].some(
            (k) =>
              Math.abs(c.rel[k] - o.rel[k]) / Math.hypot(se[k], o.se[k]) > Z,
          );
        const off = beyond(typ);
        return [
          {
            photo: r.photo,
            setting: settings.get(r.photo)!,
            card: r.card,
            cell: c.regionId,
            dE00: deltaE00(labOf(c.rel), labOf(o.rel)),
            off,
            miss: off && beyond(c.relSe),
            statedOverTypical: mean([...c.relSe]) / mean(typ),
          },
        ];
      });
    });
    const summary = (rows: typeof loo) => ({
      n: rows.length,
      medianDE: median(rows.map((x) => x.dE00)),
      meanDE: mean(rows.map((x) => x.dE00)),
      maxDE: Math.max(...rows.map((x) => x.dE00)),
      off: rows.filter((x) => x.off).length,
      hits: rows.filter((x) => x.off && !x.miss).length,
      misses: rows.filter((x) => x.miss).length,
    });
    const group = (key: (x: (typeof loo)[number]) => string) =>
      Object.fromEntries(
        [...new Set(loo.map(key))].map((k) => [
          k,
          summary(loo.filter((x) => key(x) === k)),
        ]),
      );
    const perPhoto = group((x) => x.photo);
    const names = Object.keys(perPhoto);
    const missShare = names.map((n) => perPhoto[n].misses / perPhoto[n].n);
    const correlations = Object.fromEntries(
      Object.keys(info[names[0]]).map((k) => [
        k,
        {
          withMissShare: spearman(
            names.map((n) => info[n][k]),
            missShare,
          ),
          withMedianDE: spearman(
            names.map((n) => info[n][k]),
            names.map((n) => perPhoto[n].medianDE),
          ),
        },
      ]),
    );
    const report = {
      schema: 'job1-samecard-v1',
      decides: 'nothing',
      zLimit: Z,
      all: summary(loo),
      perSetting: group((x) => x.setting),
      perPatch: group((x) => x.card + x.cell),
      perPhoto,
      unreadInAccepted: accepted.flatMap((r) =>
        cards[r.card].piece.regions
          .filter((g) => !r.cells.some((c) => c.regionId === g.regionId))
          .map((g) => ({ photo: r.photo, cell: g.regionId })),
      ),
      refusedWithValues: readings.filter(
        (r) => r.status !== 'accepted' && r.cells.length,
      ).length,
      statedVsDifference: spearman(
        loo.map((x) => x.statedOverTypical),
        loo.map((x) => x.dE00),
      ),
      info,
      correlations,
    };
    const put = (f: string, v: unknown) =>
      writeFileSync(join(out, f), `${JSON.stringify(v, null, 1)}\n`, {
        flag: 'wx',
      });
    put('samecard.json', report);
    put('cells.json', cells);
    put('readings.json', {
      note: 'rel: 0 = the own black strip, 1 = the own white strip; job 1 photos of Dec 27, backing assumed dark',
      photos: readings.map((r) => ({
        photo: r.photo,
        sha256: r.storedSha256,
        card: r.card,
        status: r.status,
        reasons: r.status === 'accepted' ? [] : r.reasons,
        cells:
          r.status === 'accepted'
            ? r.cells.map((c) => ({
                cell: c.regionId,
                rel: c.rel,
                relSe: c.relSe,
              }))
            : [],
      })),
      combined: Object.fromEntries(
        (['A', 'B'] as const).map((card) => [
          card,
          combined[card].regions.map((g) => ({
            cell: g.regionId,
            rel: g.combined?.rel,
            se: g.combined?.se,
            status: g.status,
          })),
        ]),
      ),
    });
  },
  3_600_000,
);
