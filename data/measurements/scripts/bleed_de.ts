// dE00 helper for the bleed coupon analysis: reads [[linA, linB], ...] (linear RGB triples) from a JSON file and writes
// the dE00 of each pair (Lab as app/src/lib/color.ts).  Usage (from app/): npx tsx ../data/measurements/scripts/bleed_de.ts IN.json OUT.json
import { readFileSync, writeFileSync } from 'node:fs';
import { deltaE00, linToLab, type RGB } from '../../../app/src/lib/color';

const [inp, out] = process.argv.slice(2);
if (!inp || !out) throw new Error('usage: bleed_de.ts IN.json OUT.json');
const pairs: [RGB, RGB][] = JSON.parse(readFileSync(inp, 'utf8'));
writeFileSync(
  out,
  JSON.stringify(pairs.map(([a, b]) => deltaE00(linToLab(a), linToLab(b)))),
);
