// Factor harness for Prusa holdout uncal gap. Usage: tsx h.ts <set> <json cfg>
import { readFileSync } from 'node:fs';
import {
  skeletonModel,
  invertHexChannel,
  muPrior,
} from '/home/claude/fs-app/app/scripts/benchLib.ts';
import {
  predict,
  invertChannel,
  type Model,
} from '/home/claude/fs-app/app/src/lib/lightmodel/model.ts';
import {
  deltaE00,
  linToLab,
  hexToLin,
  type RGB,
} from '/home/claude/fs-app/app/src/lib/color.ts';
const set = process.argv[2] ?? 'holdout';
const cfg = {
  evalP: 2000,
  invP: 1000,
  iters: 14,
  geom: 'app',
  norm: 'abs',
  td: 'pub',
  rule: 'prior',
  seed: 7,
  lh: 0.15,
  theta: 90,
  order: 'bench',
  ...JSON.parse(process.argv[3] ?? '{}'),
};
const R = readFileSync(
  `/home/claude/fs-app/data/benchmark/prusa/${set}-set.jsonl`,
  'utf8',
)
  .trim()
  .split('\n')
  .map((l) => JSON.parse(l));
const TD = JSON.parse(
  readFileSync(
    '/home/claude/fs-app/data/benchmark/prusa/filament-td.json',
    'utf8',
  ),
).td;
const nm = (n: string) => {
  n = n.replace(/^\d+\s*-\s*/, '').trim();
  if (n.startsWith('Prusament') || n.startsWith('PLA'))
    n = n.replace('Prusament PLA ', '').replace('PLA ', '');
  return n;
};
const hexes: string[] = [
  ...new Set(
    (cfg.order === 'bench'
      ? R.filter((r: any) => r.combinations.length > 1)
      : R
    ).flatMap((r: any) => r.combinations.map((c: any) => c.hex.toLowerCase())),
  ),
] as string[];
const tdBy: Record<string, number> = {};
for (const r of R)
  if (r.note && r.combinations.length === 1 && TD[nm(r.note)] !== undefined)
    tdBy[r.hex.toLowerCase()] = TD[nm(r.note)];
const tds = hexes.map((h) => (cfg.td === 'pub' ? tdBy[h] : undefined));
const m: Model = skeletonModel(hexes, {
  rule: cfg.rule,
  td: cfg.rule === 'prior' ? tds : cfg.td === 'pub' ? tds : undefined,
});
if (cfg.rule === 'legacy')
  m.filaments.forEach((f, i) => {
    const mu = 14 / (tds[i] ?? 2.15);
    f.mut = [mu, mu, mu];
  });
const level = cfg.norm === 'abs' ? 1 : 0.85,
  cap = cfg.norm === 'abs' ? 0.97 : 1;
for (let i = 0; i < hexes.length; i++)
  for (let c = 0; c < 3; c++) {
    const target = Math.min(cap, Math.max(0.02, hexToLin(hexes[i])[c] * level));
    m.filaments[i].alb[c] = invertChannel(
      m,
      i,
      c,
      target,
      cfg.invP,
      7 + c,
      cfg.iters,
    );
  }
const den = (rs: number[]) => {
  let d = 1;
  for (const r of rs) {
    let q = 1;
    while (Math.abs(r * q - Math.round(r * q)) > 1e-6 && q < 12) q++;
    const g = (a: number, b: number): number => (b ? g(b, a % b) : a);
    d = (d * q) / g(d, q);
  }
  return d;
};
const mixes = R.filter((r: any) => r.combinations.length > 1);
const out: number[] = [];
const perFil: Record<string, number[]> = {};
for (const r of mixes) {
  const slots = r.combinations.map((c: any) =>
    hexes.indexOf(c.hex.toLowerCase()),
  );
  const ratios = r.combinations.map((c: any) => c.ratio);
  const mm = cfg.geom === 'app' ? m : { ...m, layer: den(ratios) * cfg.lh };
  const lin = predict(
    mm,
    slots,
    ratios,
    cfg.theta,
    cfg.evalP,
    cfg.seed,
    true,
  ).map((v) => v / level) as RGB;
  const e = deltaE00([r.lab.L, r.lab.a, r.lab.b], linToLab(lin));
  out.push(e);
}
const s = [...out].sort((a, b) => a - b);
const q = (p: number) => {
  const x = p * (s.length - 1),
    i = Math.floor(x);
  return s[i] + (s[Math.min(i + 1, s.length - 1)] - s[i]) * (x - i);
};
console.log(
  JSON.stringify({
    set,
    cfg,
    n: s.length,
    median: +q(0.5).toFixed(2),
    p90: +q(0.9).toFixed(2),
    mean: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(2),
    mu: m.filaments.map((f) => +f.mut[0].toFixed(2)),
    ntd: tds.filter((t) => t !== undefined).length,
    nfil: hexes.length,
  }),
);
if (process.env.DUMP)
  console.log(JSON.stringify(out.map((x) => +x.toFixed(2))));
