import { afterEach, describe, expect, it } from 'vitest';
import { BUILTIN_SET, type FilamentSet, type SetFilament } from '../filaments';
import * as Sets from '../sets';
import { CARD_MIXES, planCard } from './card';
import {
  CARD_DESIGN_MATERIAL_V2,
  CARD_DESIGN_SLOT_V1,
  canonicalDesign,
  limitCells,
  roundRobinPairs,
} from './cardCanon';
import { filamentId } from './library';
import { opaqueDarkSlot, setRoles } from '../filaments';
import type { Recipe } from '../types';
import { solo } from './print';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};
afterEach(async () => {
  mem.clear();
  await Sets.resetSetupForTests();
});

const F = (
  name: string,
  hex: string,
  td?: number,
  extra: Partial<SetFilament> = {},
): SetFilament => ({ slot: 0, name, hex, ...(td ? { td } : {}), ...extra });
const K = F('Jet Black', '#101010', 0.6, { brand: 'Overture' });
const W = F('Snow White', '#f2f2f2', 4, { brand: 'Bambu' });
const [C0, M0, Y0] = BUILTIN_SET.filaments;
const SETS: Record<string, SetFilament[]> = {
  cmykw: BUILTIN_SET.filaments.map((f) => ({ ...f })),
  // the first three filaments are unrelated to CMY
  'orange green violet K W': [
    F('Orange', '#e8761a', 3),
    F('Leaf', '#2fa04a', 3),
    F('Violet', '#6a2fa0', 2),
    K,
    W,
  ],
  '3 filaments': [F('Red', '#d02020', 3), K, W],
  '8 filaments': [
    F('Red', '#d02020', 3),
    F('Orange', '#e8761a', 3),
    F('Yellow', '#e8d020', 3),
    F('Green', '#2fa04a', 3),
    F('Blue', '#2040d0', 3),
    F('Violet', '#6a2fa0', 2),
    K,
    W,
  ],
  '8 colours, no K or W': [
    F('A Red', '#d02020', 3),
    F('B Orange', '#e8761a', 3),
    F('C Yellow', '#e8d020', 3),
    F('D Green', '#2fa04a', 3),
    F('E Teal', '#20a0a0', 3),
    F('F Blue', '#2040d0', 3),
    F('G Violet', '#6a2fa0', 3),
    F('H Pink', '#e060a0', 3),
  ],
};
void C0;
void M0;
void Y0;

// a seeded shuffle (mulberry32), so the sampled permutations are the same on every run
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
function permutations(n: number, max: number, seed: number): number[][] {
  const out: number[][] = [];
  const idx = Array.from({ length: n }, (_, i) => i);
  const all = (a: number[], k: number) => {
    if (k === a.length) return void out.push([...a]);
    for (let i = k; i < a.length; i++) {
      [a[k], a[i]] = [a[i], a[k]];
      all(a, k + 1);
      [a[k], a[i]] = [a[i], a[k]];
    }
  };
  if (n <= 5) {
    all(idx, 0);
    return out;
  }
  const r = rng(seed);
  out.push(idx);
  while (out.length < max) {
    const p = [...idx];
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [p[i], p[j]] = [p[j], p[i]];
    }
    out.push(p);
  }
  return out;
}
const placed = (fs: SetFilament[], perm: number[]): SetFilament[] =>
  perm.map((src, i) => ({ ...fs[src], slot: i + 1 }));

/** (material identity, ratio) of a recipe, parts sorted by identity */
const materialKey = (fs: SetFilament[], r: Recipe): string =>
  r.slots
    .map(
      (s, i) =>
        `${filamentId(fs.find((f) => f.slot === s)!)}@${r.ratios[i].toFixed(4)}`,
    )
    .sort()
    .join(' + ');
const multiset = (keys: string[]): string => [...keys].sort().join('\n');

describe('card design in material space', () => {
  for (const [name, base] of Object.entries(SETS)) {
    it(`${name}: every slot permutation gives the same multiset of (material, ratio) recipes`, () => {
      let ref: string | undefined;
      let refCands: string | undefined;
      const perms = permutations(base.length, 40, 3);
      for (const perm of perms) {
        const fs = placed(base, perm);
        const set: FilamentSet = { id: 't', name: 't', filaments: fs };
        const roles = setRoles(set);
        const d = canonicalDesign(
          {
            filaments: fs,
            dark: opaqueDarkSlot(set),
            white: roles.white,
          },
          CARD_MIXES,
        );
        const cells = multiset(d.cells.map((c) => materialKey(fs, c.recipe)));
        const cands = multiset(
          d.candidates.map((c) => materialKey(fs, c.recipe)),
        );
        ref ??= cells;
        refCands ??= cands;
        expect(cells).toBe(ref);
        expect(cands).toBe(refCands);
      }
      expect(perms.length).toBeGreaterThan(1);
    });
  }

  it('the standard CMYKW set keeps its Dec 12 / Dec 13 cells', () => {
    const p = planCard();
    expect(p.design).toBe(CARD_DESIGN_MATERIAL_V2);
    const v1 = planCard(undefined, CARD_DESIGN_SLOT_V1);
    expect(v1.design).toBe(CARD_DESIGN_SLOT_V1);
    expect(p.nubs.map((n) => [n.key, n.row, n.col, n.slot])).toEqual(
      v1.nubs.map((n) => [n.key, n.row, n.col, n.slot]),
    );
    expect(p.planId).not.toBe(v1.planId);
  });

  it('planCard on the active set: slot permutations give the same recipes (the physical plan)', async () => {
    for (const name of ['cmykw', 'orange green violet K W', '3 filaments']) {
      const base = SETS[name];
      let ref: string | undefined;
      for (const perm of permutations(base.length, 6, 5).slice(0, 6)) {
        const fs = placed(base, perm);
        await Sets.saveSet({ id: `perm-${name}`, name, filaments: fs });
        const p = planCard();
        const m = multiset(p.nubs.map((n) => materialKey(fs, n.recipe)));
        ref ??= m;
        expect(m).toBe(ref);
        expect(p.cells).toBeLessThanOrEqual(16);
      }
    }
  });
});

describe('cell limit', () => {
  it('round-robin pairs: every round uses each index once, all pairs appear once', () => {
    for (const n of [2, 3, 4, 7, 8]) {
      const ps = roundRobinPairs(n);
      expect(ps).toHaveLength((n * (n - 1)) / 2);
      expect(new Set(ps.map((p) => p.join('-'))).size).toBe(ps.length);
    }
  });
  it('an eight-colour limit keeps every material in a mixture (plain truncation: 7,2,2,1,1,1,1,1)', () => {
    const solos = [1, 2, 3, 4, 5, 6, 7, 8].map((s) => solo(s));
    const mixes = roundRobinPairs(8).map(([a, b]) => ({
      recipe: { slots: [a + 1, b + 1], ratios: [0.5, 0.5] },
      role: 'pair' as const,
    }));
    const kept = limitCells(solos, mixes, 16);
    expect(kept).toHaveLength(16);
    const count = new Array(9).fill(0);
    for (const it of kept)
      if (it.recipe.slots.length > 1)
        for (const s of it.recipe.slots) count[s]++;
    expect(Math.min(...count.slice(1))).toBeGreaterThanOrEqual(1);
  });
});
