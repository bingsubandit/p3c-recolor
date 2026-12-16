// Table of the repeat-floor sim: node sims/repeat_floor_table.mjs DIR [SEARCH] > table.md
// DIR holds floor-<set>-<search>.json of the six capture sets. dE00 is taken between predictions (linear model scale
// -> Lab, as calibratedArm.dE00Lin) of two fits per recipe, summarised over the 80 recipes.
// Split (squared dE00, treated as a squared Euclidean distance): a seed pair of one set has E d^2 = 2 w (w = within-set
// seed variance), a cross-set pair has E d^2 = 2 w + b (b = between-set variance, includes the 1/K share of w left in a
// seed-mean). Reported: median dE00 of seed pairs, of cross-set pairs, and the shares w' = (mean d2_seed) / (mean d2_cross).
import { readFileSync } from 'node:fs';
import { deltaE00, linToLab } from '../src/lib/color.ts';

const dir = process.argv[2];
const search = process.argv[3] ?? 'coord';
const ids = ['pairA', 'pairB', 's0056', 's0060', 's0057', 's0059'];
const data = Object.fromEntries(
  ids.map((id) => [
    id,
    JSON.parse(readFileSync(`${dir}/floor-${id}-${search}.json`, 'utf8')),
  ]),
);
const de = (a, b) =>
  a.lin.map((x, i) => deltaE00(linToLab(x), linToLab(b.lin[i])));
const q = (v, p) => {
  const s = [...v].sort((a, b) => a - b);
  const x = (s.length - 1) * p;
  const i = Math.floor(x);
  return s[i] + (s[Math.min(i + 1, s.length - 1)] - s[i]) * (x - i);
};
const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const f = (x) => x.toFixed(2);
const seedPairs = (id) => {
  const fs = data[id].fits;
  const out = [];
  for (let i = 0; i < fs.length; i++)
    for (let j = i + 1; j < fs.length; j++) out.push(de(fs[i], fs[j]));
  return out;
};
const crossPairs = (a, b) =>
  data[a].fits.flatMap((x) => data[b].fits.map((y) => de(x, y)));
const rows = [];
const d2 = (pairs) => mean(pairs.flat().map((x) => x * x));
const comps = [
  ['pairA', 'pairB'],
  ['s0056', 's0057'],
  ['s0056', 's0059'],
  ['s0060', 's0057'],
  ['s0060', 's0059'],
];
console.log(
  `# Noise floor of the ${search} search on the Dec 13 card (descriptive)\n`,
);
console.log(
  'Fit only, 5 seeds per capture set; predictions on the 80 recipes of recipes-v1 at 90 degrees.\n',
);
console.log('## within-set seed spread (all seed pairs of one set)\n');
console.log('| set | pairs | median | p90 | rms |\n|---|---|---|---|---|');
const within = {};
for (const id of ids) {
  const p = seedPairs(id);
  within[id] = d2(p);
  const all = p.flat();
  console.log(
    `| ${id} | ${p.length} | ${f(q(all, 0.5))} | ${f(q(all, 0.9))} | ${f(Math.sqrt(d2(p)))} |`,
  );
}
console.log(
  '\n## between sets (all seed pairs across the two sets) and the split\n',
);
console.log(
  '| comparison | median cross | p90 cross | rms cross | rms seed (mean of the two sets) | seed share of d2 | between-set rms |\n|---|---|---|---|---|---|---|',
);
for (const [a, b] of comps) {
  const p = crossPairs(a, b);
  const all = p.flat();
  const cross = d2(p);
  const w = (within[a] + within[b]) / 2;
  const between = Math.max(0, cross - w);
  console.log(
    `| ${a} vs ${b} | ${f(q(all, 0.5))} | ${f(q(all, 0.9))} | ${f(Math.sqrt(cross))} | ${f(Math.sqrt(w))} | ${f(w / cross)} | ${f(Math.sqrt(between))} |`,
  );
}
console.log(
  '\nSeed share of d2 = (mean squared seed-pair dE00) / (mean squared cross-set dE00); between-set rms = sqrt(cross d2 - seed d2).',
);
console.log(
  'The seed-pair d2 estimates 2w for each set, the cross-pair d2 estimates 2w + b, so the subtraction leaves b.',
);
