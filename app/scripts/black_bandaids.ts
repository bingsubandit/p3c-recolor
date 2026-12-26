// NOTE (Dec 12): the black-in-colours rule (blackInColors/maxBlack) and the opaqueDark flag were removed from the app; the
// toggle variants B/B2 are gone and A now equals the former B2/C (black is an ordinary filament).
// Behaviour of the two black band-aids on the shipped table (measurement only, changes nothing).
//   npx tsx scripts/black_bandaids.ts
// Variants: A = shipped default (dark role on, blackInColors off); B = toggle on (<= maxBlack 5%);
// C = dark role off (roles.dark = []: no recipe counts as black, so no restriction at all) = neither band-aid.
import {
  optimizeColor,
  table,
  setTable,
  resetTable,
  recipeFeasible,
  type Table,
} from '../src/lib/optimizer.ts';
import '../tests/helpers/oldTable.ts';

const targets: [string, string][] = [
  ['navy', '#1F2A55'],
  ['maroon', '#6B1E2E'],
  ['dark green', '#1B4D2E'],
  ['brown', '#5C3A21'],
  ['dark purple', '#3B1F4D'],
  ['teal', '#0E6B6B'],
  ['olive', '#5A5A1E'],
  ['pastel pink', '#F4C2D7'],
  ['pastel blue', '#BFD9F2'],
];
const name = (r: { slots: number[]; ratios: number[] }) =>
  r.slots
    .map((s, i) => `${Math.round(r.ratios[i] * 100)}%${'CMYKW'[s - 1]}`)
    .join('+');
const noDark: Table = { ...table, roles: { dark: [], white: 5 } };
const variants: [string, Table, Parameters<typeof optimizeColor>[1]][] = [
  ['A default', table, {}],
  ['C no dark role', noDark, {}],
];
const des: Record<string, number[]> = {};
for (const [tn, hex] of targets) {
  const row: string[] = [];
  for (const [vn, t, p] of variants) {
    setTable(t);
    const b = optimizeColor(hex, p).best;
    (des[vn] ??= []).push(b.de);
    row.push(`${vn}: ${name(b.recipe)} dE ${b.de.toFixed(2)}`);
  }
  console.log(`${tn} ${hex}\n  ` + row.join('\n  '));
}
for (const [vn] of variants) {
  const a = des[vn];
  console.log(
    vn,
    'mean dE',
    (a.reduce((x, y) => x + y, 0) / a.length).toFixed(2),
  );
}
setTable(table);
const feas = table.recipes.filter((r) =>
  recipeFeasible({ slots: r.c, ratios: r.r }),
);
const kc = feas.filter((r) => r.c.includes(4) && r.c.some((c) => c <= 3));
console.log(
  'feasible recipes',
  feas.length,
  'black+colour',
  kc.length,
  'of which K<=5%',
  kc.filter((r) => r.r[r.c.indexOf(4)] <= 0.05 + 1e-9).length,
);
resetTable();
