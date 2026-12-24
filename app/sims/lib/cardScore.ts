/**
 * Scoring of the pre-registered Dec 13 card predictions (arms E0, E2, H, E2c, E2c-rb1) against the opened card
 * measurements; the body of sims/card_score.sim.ts, importable by the test (tests/unit/cardScoreReproduces.test.ts).
 * The photos are combined by the FROZEN registered rule (combineRegistered2026-12-13.ts), never by the app's
 * evolving combine.ts. Rule and arms: project/test-prints/card-2026-12-13/predictions/README.md.
 * `currentRule: true` instead combines by the app's present combine.ts (labelled in the output; not the registered rule).
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { deltaE00, linToLab, type Lab, type RGB } from '../../src/lib/color';
import { combineMeasurementsRegistered } from './combineRegistered2026-12-13';
import { combineMeasurements as combineMeasurementsCurrent } from '../../src/lib/calibration/combine';
import type { MeasuredNub } from '../../src/lib/calibration/measure';

const ARMS = ['E0', 'E2', 'H', 'E2c', 'E2c-rb1'] as const;
type Arm = (typeof ARMS)[number];
const GROUPS: Record<string, number[]> = {
  solos: [1, 2, 9],
  'black mixes': [3, 4, 6, 7, 8, 11],
  others: [5, 10, 12, 13, 14, 15, 16],
  all: Array.from({ length: 16 }, (_, i) => i + 1),
};

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const q = (xs: number[], p: number) => {
  // linear interpolation between order statistics (numpy default)
  const s = [...xs].sort((a, b) => a - b);
  const h = (s.length - 1) * p;
  const lo = Math.floor(h);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (h - lo);
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const renorm = (lin: RGB, oldK: RGB, oldW: RGB, newK: RGB, newW: RGB): RGB =>
  // normalizeLin's floor (1e-5) is applied as measureCard does, so this equals a measureCard re-run on the new bases
  [0, 1, 2].map((c) =>
    Math.max(
      1e-5,
      ((lin[c] - oldK[c]) / (oldW[c] - oldK[c])) * (newW[c] - newK[c]) +
        newK[c],
    ),
  ) as RGB;

export interface ScoreOptions {
  /** the card directory (project/test-prints/card-2026-12-13) */
  dir: string;
  measuredFile?: string;
  rerunFile?: string;
  /** photo names joined by +, one array entry per further combination */
  combos?: string[];
  /** combine by the app's present combine.ts instead of the registered rule */
  currentRule?: boolean;
}

export function scoreCard(opts: ScoreOptions): { scores: unknown; md: string } {
  const dir = opts.dir;
  const combineMeasurements = opts.currentRule
    ? combineMeasurementsCurrent
    : combineMeasurementsRegistered;
  const rd = (f: string) => readFileSync(`${dir}/${f}`);
  const pBuf = rd('predictions/predictions.json');
  const cBuf = rd('predictions/predictions-clean.json');
  const measuredFile = opts.measuredFile ?? 'intake/measured.json';
  const mBuf = rd(measuredFile);
  const rerunFile = opts.rerunFile ?? 'intake/measured-e2c-bases.json';
  const hashes = {
    [rerunFile]: sha(rd(rerunFile)),
    'predictions.json': sha(pBuf),
    'predictions-clean.json': sha(cBuf),
    [measuredFile]: sha(mBuf),
  };
  if (
    hashes['predictions.json'] !==
      '423a2086b40bd19d1d5bc1b3d400029e4d2c319d362a24fa7b57c33f8428ef61' ||
    hashes['predictions-clean.json'] !==
      'c31ea2cf609077da12114a614cba92ac8d14ef783d27ddacaf7eb22d0b444077'
  )
    throw new Error('prediction hash mismatch');
  if (
    measuredFile === 'intake/measured.json' &&
    hashes[measuredFile] !==
      '87d4a6506a19f3925354ec35f5f26db28f5faca026d56f2324a6d6540ab35346'
  )
    throw new Error('measured.json hash mismatch');
  const P = JSON.parse(pBuf.toString());
  const C = JSON.parse(cBuf.toString());
  const M: { photo: string; nubs: MeasuredNub[] }[] = JSON.parse(
    mBuf.toString(),
  );
  const photoNames = M.map((p) => p.photo);
  const combos = (opts.combos ?? []).map((c) => c.split('+'));
  const PHOTOS = [
    ...photoNames,
    'combined',
    ...combos.map((c) => `combined(${c.join('+')})`),
  ];
  const bases = C.scoringBases as Record<string, { bK: RGB; bW: RGB }>;
  const predLab = (arm: Arm, cell: number): Lab => {
    const src = arm === 'E2c' || arm === 'E2c-rb1' ? C : P;
    const row = src.cells.find((c: { index: number }) => c.index === cell);
    return row[arm].lab as Lab;
  };

  // measure index i (0-based, colour cells first) = layout cell i + 1 (card.ts: nubs = cells then K, W refs)
  const lin = (arm: Arm, n: MeasuredNub): RGB => {
    const b = bases[arm];
    return renorm(
      n.lin as RGB,
      n.blackBase as RGB,
      n.whiteBase as RGB,
      b.bK,
      b.bW,
    );
  };
  let agreement: unknown = null;
  const cells: Record<string, unknown>[] = [];
  const per: Record<string, Record<string, Record<number, Lab>>> = {};
  for (const arm of ARMS) {
    per[arm] = {};
    const asNub = (n: MeasuredNub): MeasuredNub => ({ ...n, lin: lin(arm, n) });
    const sets = M.map((p) => p.nubs.filter((n) => n.index < 16).map(asNub));
    sets.forEach((s, k) => {
      per[arm][photoNames[k]] = {};
      for (const n of s) per[arm][photoNames[k]][n.index + 1] = linToLab(n.lin);
    });
    // the pipeline's rule (combine.ts): the mean of two photos, one photo where only one read the cell
    const comb = combineMeasurements(sets, [...Array(16).keys()]);
    if (arm === 'E0')
      agreement = {
        disagreeCells: [...comb.disagree]
          .map((i) => i + 1)
          .sort((a, b) => a - b),
        spreadDE00: Object.fromEntries(
          [...comb.spread].map(([i, d]) => [i + 1, d]),
        ),
      };
    per[arm].combined = {};
    for (const n of comb.nubs) per[arm].combined[n.index + 1] = linToLab(n.lin);
    for (const c of combos) {
      const sub = combineMeasurements(
        c.map((name) => sets[photoNames.indexOf(name)]),
        [...Array(16).keys()],
      );
      const key = `combined(${c.join('+')})`;
      per[arm][key] = {};
      for (const n of sub.nubs) per[arm][key][n.index + 1] = linToLab(n.lin);
    }
  }
  const stats: Record<string, Record<string, Record<string, unknown>>> = {};
  for (const arm of ARMS) {
    stats[arm] = {};
    for (const ph of PHOTOS) {
      stats[arm][ph] = {};
      for (const [g, ids] of Object.entries(GROUPS)) {
        const rows = ids
          .filter((c) => per[arm][ph][c])
          .map((c) => {
            const m = per[arm][ph][c];
            const p = predLab(arm, c);
            return {
              c,
              de: deltaE00(p, m),
              d: [p[0] - m[0], p[1] - m[1], p[2] - m[2]],
            };
          });
        const de = rows.map((r) => r.de);
        stats[arm][ph][g] = {
          n: rows.length,
          of: ids.length,
          median: rows.length ? q(de, 0.5) : null,
          p90: rows.length ? q(de, 0.9) : null,
          worst: rows.length ? Math.max(...de) : null,
          meanDL: rows.length ? mean(rows.map((r) => r.d[0])) : null,
          meanDa: rows.length ? mean(rows.map((r) => r.d[1])) : null,
          meanDb: rows.length ? mean(rows.map((r) => r.d[2])) : null,
        };
      }
    }
  }
  for (let c = 1; c <= 16; c++) {
    const row: Record<string, unknown> = {
      cell: c,
      recipe: P.cells.find((x: { index: number }) => x.index === c).recipe,
    };
    for (const ph of PHOTOS)
      row[ph] = { measuredLabByArm: {} as Record<string, unknown> };
    for (const arm of ARMS)
      for (const ph of PHOTOS) {
        const m = per[arm][ph][c];
        const p = predLab(arm, c);
        (
          row[ph] as { measuredLabByArm: Record<string, unknown> }
        ).measuredLabByArm[arm] = m
          ? {
              measuredLab: m,
              predictedLab: p,
              dE00: deltaE00(p, m),
              dLab: [p[0] - m[0], p[1] - m[1], p[2] - m[2]],
            }
          : 'unreadable';
      }
    cells.push(row);
  }
  // cross-check: the affine route (floored) against a measureCard re-run on the E2c bases (sims/card_score_renorm.sim.ts)
  const rerun: { photo: string; nubs: MeasuredNub[] }[] = JSON.parse(
    rd(rerunFile).toString(),
  );
  let maxDiff = 0;
  for (const p of M)
    for (const n of p.nubs) {
      const r = rerun
        .find((x) => x.photo === p.photo)!
        .nubs.find((x) => x.index === n.index)!;
      const a2 = lin('E2c', n);
      for (let c = 0; c < 3; c++)
        maxDiff = Math.max(maxDiff, Math.abs(a2[c] - r.lin[c]));
    }
  const check = {
    maxAbsDiffAffineVsMeasureCardRerun: maxDiff,
    [M.length === 2 ? 'nub0APC_0060' : 'nub0LastPhoto']: {
      sealedLin: M[M.length - 1].nubs[0].lin,
      affine: lin('E2c', M[M.length - 1].nubs[0]),
      rerun: rerun[rerun.length - 1].nubs[0].lin,
    },
  };
  const scores = {
    hashes,
    predictionsCommits: {
      'predictions.json': 'e0c8b6b',
      'predictions-clean.json': '299d8f8',
    },
    convention:
      'dLab = predicted - measured; dE00 = deltaE00(predicted Lab, measured Lab); p90 and median by linear interpolation',
    combine: opts.currentRule
      ? 'current pipeline (not the registered rule): the app combine.ts as of this commit'
      : 'combine.ts rule via combineMeasurements: mean of two photos, one photo where only one read the cell',
    mapping: 'measure index i (0-based) = layout cell i + 1',
    groups: GROUPS,
    renormCheck: check,
    photoAgreementG6: agreement,
    stats,
    cells,
  };

  const f = (x: unknown, d = 2) => (typeof x === 'number' ? x.toFixed(d) : '-');
  let md = '';
  for (const ph of ['combined', ...PHOTOS.filter((p) => p !== 'combined')]) {
    md += `\n### ${ph}\n\n| arm | group | n | median | p90 | worst | mean dL | mean da | mean db |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |\n`;
    for (const arm of ARMS)
      for (const g of Object.keys(GROUPS)) {
        const s = stats[arm][ph][g] as Record<string, number>;
        md += `| ${arm} | ${g} | ${s.n}/${s.of} | ${f(s.median)} | ${f(s.p90)} | ${f(s.worst)} | ${f(s.meanDL)} | ${f(s.meanDa)} | ${f(s.meanDb)} |\n`;
      }
  }
  md += '\n### Per cell, combined: dE00 per arm\n\n';
  md +=
    '| cell | recipe | ' +
    ARMS.map((a) => `${a} dE`).join(' | ') +
    ' |\n| --- | --- | ' +
    ARMS.map(() => '---').join(' | ') +
    ' |\n';
  for (const r of cells) {
    md +=
      `| ${r.cell} | ${r.recipe} | ` +
      ARMS.map((a) => {
        const v = (
          r.combined as { measuredLabByArm: Record<string, { dE00?: number }> }
        ).measuredLabByArm[a];
        return typeof v === 'object' ? f(v.dE00) : 'unreadable';
      }).join(' | ') +
      ' |\n';
  }
  return { scores, md };
}
