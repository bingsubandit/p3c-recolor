// Merge of the calibrated arm (stage 1 step 9): reads the runs of every capture set and photon level from SHARDS,
// each prediction file by its recorded hash, and writes the descriptive repeatability report and the run manifest.
// Descriptive, n = 2 independent capture sets: no prediction-error claim; the card is fit data. No target colour is read.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import {
  CAPTURE_SETS,
  dE00Lin,
  summarize,
  type PredictionRecipe,
  type Summary,
} from '../src/lib/benchmark/calibratedArm';
import { sha256Hex } from '../src/lib/benchmark/registrationCache';
import { canonicalJson } from '../src/lib/benchmark/targets';
import { REFERENCE_WORKERS } from '../src/lib/benchmark/photons';

const SHARDS = resolve(process.env.SHARDS ?? 'benchmark/out-cal');
const OUT = resolve(process.env.SIM_OUT ?? SHARDS);
const LEVELS = (process.env.LEVELS ?? '2800,2000').split(',').map(Number);

interface Run {
  set: string;
  group: string;
  photons: number;
  status: string;
  free: number[];
  cellsRead: number[];
  predictionsFile?: string;
  predictionsSha256?: string;
  msFitAndBake?: number;
  msTotal?: number;
  fitSearch?: string;
  [k: string]: unknown;
}
interface Preds {
  nCard: number;
  calibrated: PredictionRecipe[];
  generic: PredictionRecipe[];
}

const fmt = (x: number) => x.toFixed(2);
const row = (s: Summary) =>
  `${s.n} | ${fmt(s.mean)} | ${fmt(s.median)} | ${fmt(s.p90)} | ${fmt(s.max)}`;

it('calibrated arm: repeatability report and manifest', () => {
  mkdirSync(OUT, { recursive: true });
  const runs = readdirSync(SHARDS)
    .filter((f) => /^run-.*\.json$/.test(f))
    .sort()
    .map((f) => JSON.parse(readFileSync(resolve(SHARDS, f), 'utf8')) as Run);
  const ok = runs.filter((r) => r.status === 'ok');
  const preds = new Map<string, Preds>();
  for (const r of ok) {
    const text = readFileSync(resolve(SHARDS, r.predictionsFile!), 'utf8');
    expect(
      sha256Hex(text),
      `${r.predictionsFile} differs from its recorded hash`,
    ).toBe(r.predictionsSha256);
    preds.set(`${r.set}-${r.photons}`, JSON.parse(text) as Preds);
  }
  const get = (set: string, photons: number) => preds.get(`${set}-${photons}`);

  type Cmp = { label: string; a: string; b: string; pa: number; pb: number };
  const groups: { title: string; note: string; cmps: Cmp[] }[] = [];
  const sets = CAPTURE_SETS;
  const single = sets.filter((s) => s.photos.length === 1);
  for (const p of LEVELS) {
    groups.push({
      title: `independent pairs, ${p} photons`,
      note: 'pairA (APC_0056 + APC_0060) against pairB (APC_0057 + APC_0059): the n = 2 comparison',
      cmps: [{ label: 'pairA vs pairB', a: 'pairA', b: 'pairB', pa: p, pb: p }],
    });
    groups.push({
      title: `independent single photos, ${p} photons`,
      note: 'one photo of each capture group; the four cross-group pairs',
      cmps: single.flatMap((x) =>
        single
          .filter((y) => x.id < y.id && x.group !== y.group)
          .map((y) => ({
            label: `${x.id} vs ${y.id}`,
            a: x.id,
            b: y.id,
            pa: p,
            pb: p,
          })),
      ),
    });
    groups.push({
      title: `same capture set, two photos, ${p} photons (not independent)`,
      note: 'two photos of one capture set',
      cmps: single.flatMap((x) =>
        single
          .filter((y) => x.id < y.id && x.group === y.group)
          .map((y) => ({
            label: `${x.id} vs ${y.id}`,
            a: x.id,
            b: y.id,
            pa: p,
            pb: p,
          })),
      ),
    });
  }
  groups.push({
    title: `Monte Carlo reference: same capture set, ${LEVELS[0]} against ${LEVELS[1]} photons`,
    note: 'what the photon budget alone moves; same readings, same fit options',
    cmps: sets.map((s) => ({
      label: s.id,
      a: s.id,
      b: s.id,
      pa: LEVELS[0],
      pb: LEVELS[1],
    })),
  });

  const perRecipe: Record<string, number[]> = {};
  const lines: string[] = [];
  lines.push(
    '# Calibrated arm: repeatability of independent calibrations',
    '',
    'Descriptive, n = 2 independent capture sets. delta E00 between the table predictions (model scale, 90 degrees) of two',
    'calibrations, per recipe, then summarised over the recipes. The Dec 13 card is fit data: nothing here is a prediction-error',
    'claim, and no measurement is compared with a prediction.',
    '',
  );
  const cell = (cmp: Cmp, which: 'calibrated' | 'generic' = 'calibrated') => {
    const a = get(cmp.a, cmp.pa);
    const b = get(cmp.b, cmp.pb);
    if (!a || !b) return null;
    return a[which].map((x, i) => dE00Lin(x.lin, b[which][i].lin));
  };
  for (const g of groups) {
    lines.push(`## ${g.title}`, '', g.note, '');
    lines.push(
      '| comparison | stratum | n | mean | median | p90 | max |',
      '|---|---|---|---|---|---|---|',
    );
    for (const c of g.cmps) {
      const d = cell(c);
      if (!d) {
        lines.push(
          `| ${c.label} | unknown (run missing or not fitted) | | | | | |`,
        );
        continue;
      }
      perRecipe[`${g.title} | ${c.label}`] = d;
      const nCard = get(c.a, c.pa)!.nCard;
      lines.push(
        `| ${c.label} | card recipes | ${row(summarize(d.slice(0, nCard)))} |`,
      );
      lines.push(
        `| ${c.label} | unprinted recipes | ${row(summarize(d.slice(nCard)))} |`,
      );
      lines.push(`| ${c.label} | all | ${row(summarize(d))} |`);
    }
    lines.push('');
  }
  lines.push(
    '## Distance of each calibration from the generic estimate (context, not an error)',
    '',
    '| set | photons | stratum | n | mean | median | p90 | max |',
    '|---|---|---|---|---|---|---|---|',
  );
  for (const p of LEVELS)
    for (const s of sets) {
      const a = get(s.id, p);
      if (!a) continue;
      const d = a.calibrated.map((x, i) => dE00Lin(x.lin, a.generic[i].lin));
      lines.push(
        `| ${s.id} | ${p} | card recipes | ${row(summarize(d.slice(0, a.nCard)))} |`,
      );
      lines.push(
        `| ${s.id} | ${p} | unprinted recipes | ${row(summarize(d.slice(a.nCard)))} |`,
      );
    }
  lines.push(
    '',
    '## Runs',
    '',
    '| set | photons | cells read | free filaments | fit + bake (s) | predictions sha256 |',
    '|---|---|---|---|---|---|',
  );
  for (const r of runs)
    lines.push(
      `| ${r.set} | ${r.photons} | ${r.cellsRead.length} | ${JSON.stringify(r.free)} | ${r.msFitAndBake ? (r.msFitAndBake / 1000).toFixed(0) : 'n/a'} | ${r.predictionsSha256 ?? r.status} |`,
    );
  lines.push('');
  writeFileSync(`${OUT}/repeatability.md`, lines.join('\n'));
  writeFileSync(`${OUT}/repeatability.json`, `${canonicalJson(perRecipe)}\n`);

  const first = runs[0];
  const manifest = {
    schema: 'calibrated-manifest-v1',
    status:
      'descriptive repeatability, n = 2 independent capture sets; no prediction-error claim (the card is fit data)',
    route:
      'local decode + Actions fit (end-to-end with recorded chain of custody): frozen targets-v2 (per-photo rel of four DNGs, decoded locally), calibration/fit.fitAndBake from the clean generic estimate',
    workers: REFERENCE_WORKERS,
    photonLevels: LEVELS,
    seed: first?.seed,
    recipeListSha256: first?.recipeListSha256,
    targetsSha256: first?.targetsSha256,
    maskSha256: first?.maskSha256,
    commit: first?.commit,
    node: first?.node,
    fitSearch: first?.fitSearch ?? null,
    runs: runs.map((r) => ({
      set: r.set,
      photons: r.photons,
      status: r.status,
      free: r.free,
      cells: r.cellsRead.length,
      predictionsSha256: r.predictionsSha256 ?? null,
      startSnapshotId: r.startSnapshotId ?? null,
      fitSearch: r.fitSearch ?? null,
      predict: r.predict ?? null,
      fitPredict: r.fitPredict ?? null,
      msFitAndBake: r.msFitAndBake ?? null,
      msTotal: r.msTotal ?? null,
    })),
    repeatabilitySha256: sha256Hex(`${canonicalJson(perRecipe)}\n`),
  };
  writeFileSync(
    `${OUT}/manifest.json`,
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  expect(ok.length).toBeGreaterThan(0);
});
