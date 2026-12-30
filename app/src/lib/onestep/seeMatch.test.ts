// The match of transparent parts (design section 3) on a stand-in for the sheet table: a mix with a transparent
// filament shows more of what is behind it the larger that filament's share and the thinner the part. The five bad
// cases of the design need the real table and are tested with it.
import { afterEach, describe, expect, it } from 'vitest';
import { checkerDark } from '../checker';
import { hexToLab, hexToLin, linToLab, type RGB } from '../color';
import {
  errorCurve,
  setTransparency,
  buildGroups,
  solve,
  summarize,
  type PaletteState,
  type SeeMatch,
} from '../palette';
import {
  resetTable,
  seeCandidates,
  setReservedSlots,
  usesHandOnly,
} from '../optimizer';
import type { Recipe } from '../types';
import {
  seeOptions,
  seeRow,
  sheetPercent,
  wantedPair,
  type SheetOf,
} from './seeMatch';

/** The default table's slot 5 (white) stands for a colourless clear. */
const CLEAR = 5;
const share = (r: Recipe) =>
  r.slots.reduce((s, x, i) => s + (x === CLEAR ? r.ratios[i] : 0), 0);
const sheet: SheetOf = (recipe, mm) => {
  const clear = share(recipe);
  const colour = hexToLin(
    clear === 1
      ? '#f0f0f0'
      : ['#0086d6', '#ec008c', '#f4ee2a', '#111111'][
          recipe.slots.find((s) => s !== CLEAR)! - 1
        ],
  );
  const through = (0.8 * clear) / Math.max(1, mm / 1.2);
  const white = colour.map((v) => v + through * (0.85 - v)) as RGB;
  return { white, black: white.map((v) => v * (1 - through)) as RGB };
};

const state = (extra: Partial<PaletteState> = {}): PaletteState => ({
  targets: { 1: '#4f8fd0', 2: '#7a2e22' },
  recipes: {},
  locked: [],
  separated: [],
  links: [],
  ...extra,
});
const areas = { 1: 1, 2: 1 };
const see: SeeMatch = { sheet, of: () => ({ mm: 1.2, chord: 2 }) };
const glass = (percent: number, thicknessMm?: number) => ({
  1: { kind: 'clear' as const, percent, thicknessMm },
});

afterEach(() => {
  setReservedSlots([], []);
  resetTable();
});

describe('sheetPercent and seeRow', () => {
  it('is 100 less the contrast ratio', () => {
    expect(
      sheetPercent({ white: [0.5, 0.5, 0.5], black: [0.1, 0.1, 0.1] }),
    ).toBeCloseTo(80, 6);
    expect(sheetPercent({ white: [0, 0, 0], black: [0, 0, 0] })).toBe(0);
  });

  it('moves the wish into the range the mixes reach', () => {
    const lin = hexToLin('#4f8fd0');
    const pairs = [
      { white: lin, black: lin.map((v) => v * 0.5) as RGB },
      { white: lin, black: lin },
    ];
    const row = seeRow(linToLab(lin), lin, 90, pairs);
    expect([row.lo, row.hi]).toEqual([0, 50]);
    // at the far end of the range nothing is left to differ
    expect(row.d[0]).toBeCloseTo(row.colour[0], 9);
    expect(row.d[1]).toBeGreaterThan(5);
  });
});

describe('solve with a transparent part', () => {
  it('matches the part by percentage and keeps clear out of opaque colours', () => {
    setReservedSlots([], [CLEAR]);
    const clearOf = (percent: number) =>
      share(
        solve(state({ transparency: glass(percent) }), areas, {}, { see })
          .recipes[1],
      );
    expect(clearOf(70)).toBeGreaterThan(clearOf(20));
    const out = solve(
      state({ transparency: glass(70) }),
      areas,
      {},
      {
        see,
      },
    );
    expect(usesHandOnly(out.recipes[2])).toBe(false);
  });

  it('matches two parts of different thickness each at its own', () => {
    setReservedSlots([], [CLEAR]);
    const two = state({
      targets: { 1: '#4f8fd0', 2: '#4f8fd1' },
      transparency: {
        1: { kind: 'clear', percent: 30, thicknessMm: 1.2 },
        2: { kind: 'clear', percent: 30, thicknessMm: 3 },
      },
    });
    const out = solve(two, areas, {}, { see });
    expect(share(out.recipes[2])).toBeGreaterThan(share(out.recipes[1]));
  });

  it('holds the palette size for all parts together and keeps a locked mix', () => {
    setReservedSlots([], [CLEAR]);
    const kept: Recipe = { slots: [1, CLEAR], ratios: [0.5, 0.5] };
    const locked = solve(
      state({
        transparency: glass(70),
        recipes: { 1: kept },
        locked: [1],
      }),
      areas,
      {},
      { see, force: true },
    );
    expect(locked.recipes[1]).toEqual(kept);
    const one = solve(
      state({ transparency: glass(70), size: 0 }),
      areas,
      {},
      {
        see,
      },
    );
    for (const r of Object.values(one.recipes)) expect(r.slots).toHaveLength(1);
    expect(usesHandOnly(one.recipes[2])).toBe(false);
  });

  it('counts the part in the summary and the error curve', () => {
    setReservedSlots([], [CLEAR]);
    const s = state({ transparency: glass(70) });
    const out = solve(s, areas, {}, { see });
    const solved = { ...s, recipes: out.recipes };
    expect(out.cost).toBeGreaterThan(
      summarize(solved, areas, {}, undefined, undefined).cost,
    );
    const curve = errorCurve(solved, areas, undefined, undefined, see);
    expect(curve).toHaveLength(3);
    expect(curve[2]).toBeCloseTo(out.cost, 4);
  });

  it('leaves a part with a percentage as it is when there is nothing to match it with', () => {
    const recipes = {
      1: { slots: [1], ratios: [1] },
      2: { slots: [2], ratios: [1] },
    };
    const out = solve(
      state({ transparency: glass(70), recipes }),
      areas,
      {},
      {
        force: true,
      },
    );
    expect(out.recipes[1]).toEqual(recipes[1]);
  });

  it('changes nothing for a model without transparent parts', () => {
    const plain = solve(state(), areas);
    expect(solve(state(), areas, {}, { see }).recipes).toEqual(plain.recipes);
  });

  it('an opaque colour left with a colourless clear is solved again', () => {
    const left: Recipe = { slots: [1, CLEAR], ratios: [0.7, 0.3] };
    const s = state({ recipes: { 1: left, 2: left } });
    // without the rule the consistent recipe is kept
    expect(solve(s, areas).recipes[1]).toEqual(left);
    setReservedSlots([], [CLEAR]);
    for (const r of Object.values(solve(s, areas).recipes))
      expect(usesHandOnly(r)).toBe(false);
    // a mix the user keeps stays
    expect(solve({ ...s, locked: [1] }, areas).recipes[1]).toEqual(left);
  });

  it('a mix the user set by hand with clear is not taken by another colour', () => {
    setReservedSlots([], [CLEAR]);
    const hand: Recipe = { slots: [2, CLEAR], ratios: [0.5, 0.5] };
    const out = solve(
      state({
        targets: { 1: '#ec80c0', 2: '#ec80c1' },
        recipes: { 1: hand },
        locked: [1],
        custom: [1],
      }),
      areas,
    );
    expect(out.recipes[1]).toEqual(hand);
    expect(usesHandOnly(out.recipes[2])).toBe(false);
  });
});

describe('seeOptions', () => {
  it('offers the closest, the most transparent and the best coloured mix', () => {
    setReservedSlots([], [CLEAR]);
    const lin = hexToLin('#4f8fd0');
    const options = seeOptions(
      linToLab(lin),
      lin,
      { percent: 50, mm: 1.2, chord: 2 },
      sheet,
      3,
    );
    const all = seeCandidates().map((c) =>
      sheetPercent(sheet(c.recipe, 1.2, 2)),
    );
    expect(Math.max(...options.map((o) => o.percent))).toBeCloseTo(
      Math.max(...all),
      9,
    );
    expect(options.length).toBeGreaterThanOrEqual(3);
    expect(options.length).toBeLessThanOrEqual(5);
  });
});

describe('the setting', () => {
  it('0 percent is no setting', () => {
    const s = state({ transparency: glass(40) });
    const r = setTransparency(
      s,
      buildGroups(s, areas),
      { 1: 'part', 2: 'part' },
      1,
      { kind: 'clear', percent: 0 },
    );
    expect(r.ok && r.state.transparency).toBeFalsy();
  });
});

describe('the wanted pane', () => {
  const lin = hexToLin('#4F8FD0');
  it('is the colour over white, and reaches the percentage exactly', () => {
    for (const p of [0, 10, 50, 90, 100]) {
      const pair = wantedPair(lin, p);
      expect(pair.white).toEqual(lin);
      expect(sheetPercent(pair)).toBeCloseTo(p, 9);
    }
    expect(wantedPair(lin, 0).black).toEqual(lin);
  });
  it('darkens monotonically with the percentage, over black and over the checker', () => {
    const at = [0, 10, 50, 90, 100].map((p) => wantedPair(lin, p));
    for (let k = 1; k < at.length; k++)
      for (let c = 0; c < 3; c++) {
        expect(at[k].black[c]).toBeLessThan(at[k - 1].black[c]);
        expect(checkerDark(at[k])[c]).toBeLessThan(checkerDark(at[k - 1])[c]);
      }
  });
  it('is what the match measures a mix against', () => {
    const row = seeRow(hexToLab('#4F8FD0'), lin, 50, [wantedPair(lin, 50)], {
      lo: 0,
      hi: 100,
    });
    expect(row.d[0]).toBeCloseTo(0, 9);
  });
});
