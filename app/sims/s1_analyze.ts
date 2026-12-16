// Merge of the S1 variants (sims/s1_estimate_mc.sim.ts) into the tables of the pre-declaration
// (project/research/s1-estimate-mc-prereg-2026-12-16.md). Usage: npx tsx sims/s1_analyze.ts DIR [OUT.md]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deltaE00, linToLab, type RGB } from '../src/lib/color.ts';

interface Run {
  seed: number;
  entries: number[][];
  alb: number[][];
  ms: number;
}
interface Job {
  fixture: string;
  kernel: 'v1' | 'engine';
  filaments: { name: string }[];
  specs: { comps: number[]; ratios: number[] }[];
  configs: Record<string, Run[]>;
  solo: Record<
    string,
    { albedo: number[][]; solo: number[][] } | number[][] | undefined
  >;
}

const dir = process.argv[2];
const jobs: Job[] = readdirSync(dir)
  .filter((f) => /^s1_.*\.json$/.test(f))
  .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as Job);
const get = (fx: string, k: string) =>
  jobs.find((j) => j.fixture === fx && j.kernel === k);

const de = (a: number[], b: number[]) =>
  deltaE00(linToLab(a as RGB), linToLab(b as RGB));
const mean = (xs: number[][]) =>
  xs[0].map((_, j) => xs.reduce((s, x) => s + x[j], 0) / xs.length);
const med = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
};
const q = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};
const f2 = (x: number) => x.toFixed(2);

/** per-entry sd (rms dE00 about the seed mean, df-corrected) and mean of a config */
function entryStats(runs: Run[], r: number) {
  const vals = runs.map((x) => x.entries[r]);
  const m = mean(vals);
  const k = vals.length;
  const sd = Math.sqrt(
    (vals.reduce((s, v) => s + de(v, m) ** 2, 0) / k) * (k / (k - 1)),
  );
  return { mean: m, sd, k };
}

const lines: string[] = [];
const out = (s = '') => lines.push(s);
const fixtures = [...new Set(jobs.map((j) => j.fixture))];
const kernels = ['v1', 'engine'] as const;
const cfgNames = ['N2000', 'N3000', 'N4000', 'N6000', 'Nplanned'];

out('# S1 results (s1_analyze.ts)');
out();
out(
  'Entries pooled over fixtures: sd = per-entry rms dE00 about the seed mean (8 seeds); bias raw = dE00(seed mean, reference), corrected = sqrt(max(0, raw^2 - sd^2/8 - sdref^2/3)).',
);
out();
out(
  '| kernel | photons | median sd | p90 sd | median bias raw | median bias corr | p90 bias corr | median solo inv bias | max solo inv bias |',
);
out('|---|---|---|---|---|---|---|---|---|');
const perFixSd: Record<string, Record<string, number>> = {};
for (const k of kernels) {
  for (const c of cfgNames) {
    const sds: number[] = [];
    const raws: number[] = [];
    const cors: number[] = [];
    const solos: number[] = [];
    for (const fx of fixtures) {
      const j = get(fx, k);
      if (!j || !j.configs[c]) continue;
      const refRuns = j.configs.ref;
      const fs: number[] = [];
      for (let r = 0; r < j.specs.length; r++) {
        const s = entryStats(j.configs[c], r);
        const rs = entryStats(refRuns, r);
        const raw = de(s.mean, rs.mean);
        sds.push(s.sd);
        fs.push(s.sd);
        raws.push(raw);
        cors.push(
          Math.sqrt(
            Math.max(0, raw ** 2 - s.sd ** 2 / s.k - rs.sd ** 2 / rs.k),
          ),
        );
      }
      (perFixSd[`${k}/${c}`] ??= {})[fx] = med(fs);
      const sc = j.solo[c] as { solo: number[][] } | undefined;
      const rf = j.solo.refSolo as unknown as number[][];
      if (sc) sc.solo.forEach((v, i) => solos.push(de(v, rf[i])));
    }
    if (!sds.length) continue;
    out(
      `| ${k} | ${c.replace('N', '')} | ${f2(med(sds))} | ${f2(q(sds, 0.9))} | ${f2(med(raws))} | ${f2(med(cors))} | ${f2(q(cors, 0.9))} | ${solos.length ? f2(med(solos)) : '-'} | ${solos.length ? f2(Math.max(...solos)) : '-'} |`,
    );
  }
}
out();
out('Median entry sd per fixture:');
out();
out(`| config | ${fixtures.join(' | ')} |`);
out(`|---|${fixtures.map(() => '---').join('|')}|`);
for (const [cfg, row] of Object.entries(perFixSd))
  out(
    `| ${cfg} | ${fixtures.map((f) => (f in row ? f2(row[f]) : '-')).join(' | ')} |`,
  );

out();
out(
  '## Kernel discrepancy at converged photons (whole pipeline, each kernel its own inversion)',
);
out();
out(
  'Tolerance (declared): pooled median and every fixture median at most 1.1.',
);
out();
out(
  '| fixture | entries | median D | p90 D | max D | median D corrected | median solo D | median albedo diff (abs) |',
);
out('|---|---|---|---|---|---|---|---|');
const all: number[] = [];
const allC: number[] = [];
let fail = false;
for (const fx of fixtures) {
  const a = get(fx, 'v1');
  const b = get(fx, 'engine');
  if (!a || !b) continue;
  const ds: number[] = [];
  const dc: number[] = [];
  const solo: number[] = [];
  a.specs.forEach((sp, r) => {
    const sa = entryStats(a.configs.ref, r);
    const sb = entryStats(b.configs.ref, r);
    const d = de(sa.mean, sb.mean);
    ds.push(d);
    dc.push(
      Math.sqrt(Math.max(0, d ** 2 - sa.sd ** 2 / sa.k - sb.sd ** 2 / sb.k)),
    );
    if (sp.comps.length === 1) solo.push(d);
  });
  const alb: number[] = [];
  const ra = mean(a.configs.ref.map((x) => x.alb.flat()));
  const rb = mean(b.configs.ref.map((x) => x.alb.flat()));
  ra.forEach((v, i) => alb.push(Math.abs(v - rb[i])));
  all.push(...ds);
  allC.push(...dc);
  if (med(ds) > 1.1) fail = true;
  out(
    `| ${fx} | ${ds.length} | ${f2(med(ds))} | ${f2(q(ds, 0.9))} | ${f2(Math.max(...ds))} | ${f2(med(dc))} | ${f2(med(solo))} | ${med(alb).toFixed(4)} |`,
  );
}
if (all.length) {
  if (med(all) > 1.1) fail = true;
  out(
    `| pooled | ${all.length} | ${f2(med(all))} | ${f2(q(all, 0.9))} | ${f2(Math.max(...all))} | ${f2(med(allC))} | | |`,
  );
  out();
  out(
    fail
      ? 'VERDICT: tolerance exceeded -> model change (L2); do not switch.'
      : 'VERDICT: within the declared tolerance -> precision change (N).',
  );
}
out();
out(
  '## Time (single thread, s per pipeline run: inversion + entries of the sample)',
);
out();
out('| config | ' + fixtures.join(' | ') + ' |');
out('|---|' + fixtures.map(() => '---').join('|') + '|');
for (const k of kernels)
  for (const c of cfgNames) {
    const cells = fixtures.map((fx) => {
      const r = get(fx, k)?.configs[c];
      return r ? (med(r.map((x) => x.ms)) / 1000).toFixed(1) : '-';
    });
    if (cells.some((x) => x !== '-'))
      out(`| ${k}/${c} | ${cells.join(' | ')} |`);
  }
const text = lines.join('\n') + '\n';
if (process.argv[3]) writeFileSync(process.argv[3], text);
console.log(text);
