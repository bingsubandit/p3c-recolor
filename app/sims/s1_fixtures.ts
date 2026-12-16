// Synthetic fixtures of S1 (project/research/s1-estimate-mc-prereg-2026-12-16.md): filament sets and sampled recipes.
// Reads only the filament list and the mix compositions of the Prusa fitting set (never its `lab` fields).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILTIN_SET, type FilamentSet } from '../src/lib/filaments';
import { planRecipes } from '../src/lib/lightmodel/model';
import type { RecipeSpec } from '../src/lib/lightmodel/bakeCore';

export const FIXTURE_SEED = 20261216;
export const FIXTURES = [
  'cmykw',
  'eight',
  'dark',
  'hightd',
  'prusa1',
  'prusa2',
  'prusa3',
  'prusa4',
] as const;
export type FixtureId = (typeof FIXTURES)[number];

const mk = (
  id: string,
  rows: [string, string, number | undefined][],
): FilamentSet => ({
  id,
  name: id,
  filaments: rows.map(([name, hex, td], i) => ({
    slot: i + 1,
    name,
    hex,
    ...(td !== undefined ? { td } : {}),
  })),
});

const PRUSA = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../data/benchmark/prusa',
);

/** mulberry32 */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Row {
  hex: string;
  note?: string;
  combinations: { hex: string; ratio: number }[];
}
function prusaName(note: string): string {
  let n = note.replace(/^\d+\s*-\s*/, '').trim();
  if (n.startsWith('Prusament') || n.startsWith('PLA'))
    n = n.replace('Prusament PLA ', '').replace('PLA ', '');
  return n;
}

function prusaFixture(group: string): {
  set: FilamentSet;
  specs: RecipeSpec[];
} {
  const rows = readFileSync(join(PRUSA, 'fitting-set.jsonl'), 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Row);
  const td = (
    JSON.parse(readFileSync(join(PRUSA, 'filament-td.json'), 'utf8')) as {
      td: Record<string, number>;
    }
  ).td;
  const fils: [string, string, number | undefined][] = [];
  const index = new Map<string, number>();
  for (const r of rows) {
    if (r.combinations.length !== 1 || !r.note) continue;
    if (r.note.split(' - ')[0] !== group) continue;
    const nm = prusaName(r.note);
    index.set(r.hex.toLowerCase(), fils.length);
    fils.push([nm, r.hex, nm in td ? td[nm] : undefined]);
  }
  const specs: RecipeSpec[] = fils.map((_, i) => ({
    comps: [i],
    ratios: [1],
  }));
  for (const r of rows) {
    if (r.combinations.length < 2) continue;
    const idx = r.combinations.map((c) => index.get(c.hex.toLowerCase()));
    if (idx.some((i) => i === undefined)) continue;
    const parts = r.combinations
      .map((c, k) => ({ i: idx[k]!, r: c.ratio }))
      .sort((a, b) => a.i - b.i);
    specs.push({ comps: parts.map((p) => p.i), ratios: parts.map((p) => p.r) });
  }
  return { set: mk(`prusa${group}`, fils), specs };
}

/** every solo plus `count` non-solo recipes of the 5 % plan drawn by the seeded generator */
function sampled(set: FilamentSet, count: number, salt: number): RecipeSpec[] {
  const plan = planRecipes(set.filaments.length, 3).specs;
  const solos = plan.filter((s) => s.comps.length === 1);
  const rest = plan.filter((s) => s.comps.length > 1);
  const r = rng(FIXTURE_SEED + salt);
  const pick: RecipeSpec[] = [];
  const pool = [...rest];
  for (let k = 0; k < count && pool.length; k++)
    pick.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
  return [...solos, ...pick];
}

export function fixture(id: FixtureId): {
  set: FilamentSet;
  specs: RecipeSpec[];
} {
  switch (id) {
    case 'cmykw':
      return { set: BUILTIN_SET, specs: sampled(BUILTIN_SET, 40, 1) };
    case 'eight': {
      const set = mk('eight', [
        ...BUILTIN_SET.filaments.map(
          (f) => [f.name, f.hex, f.td] as [string, string, number | undefined],
        ),
        ['Orange', '#F2811D', undefined],
        ['Green', '#2E9E4F', undefined],
        ['Blue', '#1F4FBF', undefined],
      ]);
      return { set, specs: sampled(set, 40, 2) };
    }
    case 'dark': {
      const set = mk('dark', [
        ['Black', '#0D110E', 0.3],
        ['Charcoal', '#2B2B2B', 0.5],
        ['Navy', '#14213D', 1.0],
        ['Dark Red', '#5A0F14', 0.8],
        ['White', '#FFFFFF', 5],
      ]);
      return { set, specs: sampled(set, 40, 3) };
    }
    case 'hightd': {
      const set = mk('hightd', [
        ['Clear', '#F4F4F4', 40],
        ['Tint Blue', '#9FC8F0', 12],
        ['Tint Red', '#F0A0A0', 9],
        ['Natural', '#E8E0D0', 7],
        ['White', '#FFFFFF', 5],
      ]);
      return { set, specs: sampled(set, 40, 4) };
    }
    default:
      return prusaFixture(id.slice(5));
  }
}
