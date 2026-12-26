import { describe, expect, it } from 'vitest';
import { deltaE00, hexToLab } from './color';
import { assignmentFor, candidateRecipes, recipeLab } from './optimizer';
import {
  activeGamut,
  getMappingMode,
  mapLab,
  setMappingMode,
} from './onestep/solve';
import type { Recipe } from './types';
import {
  type PaletteState,
  buildGroups,
  distinctMixed,
  editTarget,
  emptyState,
  errorCurve,
  mappedGroups,
  meanTarget,
  mergeManual,
  mergeMany,
  restoreTargets,
  setCustomMix,
  setTransparency,
  solve,
  summarize,
  surfaceAreas,
  toggleLock,
  unmerge,
} from './palette';

const TARGETS: Record<number, string> = {
  1: '#D8402A',
  2: '#DB4630',
  3: '#3A7BC8',
  4: '#3B7FCB',
  5: '#E8C23A',
  6: '#7A3E9D',
  7: '#2E8B57',
  8: '#F0A6C0',
  9: '#8B5A2B',
  10: '#444C55',
};
const areas = (): Record<number, number> => {
  const a: Record<number, number> = {};
  Object.keys(TARGETS).forEach((k, i) => {
    a[+k] = 1 + (i % 4);
  });
  const t = Object.values(a).reduce((s, v) => s + v, 0);
  for (const k of Object.keys(a)) a[+k] /= t;
  return a;
};
const st = () => emptyState(Object.keys(TARGETS).map(Number), TARGETS);

describe('surfaceAreas', () => {
  it('computes area shares per state, state 0 -> fallback', () => {
    // tri A: area 0.5 (state 1); tri B: area 2 (state 2); tri C: area 0.5 (state 0 -> 1)
    const pos = new Float32Array([
      0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 0, 1, 0, 0, 0,
      1, 0,
    ]);
    const a = surfaceAreas(pos, [1, 2, 0], 1);
    expect(a[1]).toBeCloseTo(0.333, 2);
    expect(a[2]).toBeCloseTo(0.667, 2);
  });
});

describe('merging', () => {
  it('there is no automatic merge; a manual merge groups colours with the area-weighted mean', () => {
    const s = st();
    expect(buildGroups(s, areas())).toHaveLength(10);
    const g = buildGroups(mergeManual(mergeManual(s, 1, 2), 3, 4), areas());
    expect(g).toHaveLength(8);
    const reds = g.find((x) => x.members.includes(1))!;
    expect(reds.members).toEqual([1, 2]);
    const blues = g.find((x) => x.members.includes(3))!;
    expect(blues.members).toEqual([3, 4]);
    const m = hexToLab(reds.target),
      a = hexToLab(TARGETS[1]),
      b = hexToLab(TARGETS[2]);
    expect(m[0]).toBeGreaterThan(Math.min(a[0], b[0]) - 0.6);
    expect(m[0]).toBeLessThan(Math.max(a[0], b[0]) + 0.6);
  });
  it('merged colours share one recipe; manual merge and unmerge work', () => {
    let s = mergeManual(mergeManual(st(), 1, 2), 3, 4);
    let sol = solve(s, areas());
    expect(sol.recipes[1]).toEqual(sol.recipes[2]);
    s = { ...s, recipes: sol.recipes };
    s = unmerge(s, buildGroups(s, areas()), 1);
    expect(
      buildGroups(s, areas()).find((x) => x.members.includes(1))!.members,
    ).toEqual([1]);
    s = mergeManual(s, 6, 7);
    const g = buildGroups(s, areas());
    expect(g.find((x) => x.members.includes(6))!.members).toEqual([6, 7]);
    sol = solve(s, areas());
    expect(sol.recipes[6]).toEqual(sol.recipes[7]);
    s = unmerge(s, g, 6);
    expect(
      buildGroups(s, areas()).find((x) => x.members.includes(6))!.members,
    ).toEqual([6]);
  });
});

describe('palette size (at most N mixed recipes)', () => {
  const base = solve(st(), areas(), {}, { force: true });
  it('uncapped solution uses several mixes', () => {
    expect(base.mixedCount).toBeGreaterThan(3);
  });
  for (const size of [0, 1, 2, 3, 5]) {
    it(`size ${size}: respects the size and never beats the unlimited optimum`, () => {
      const r = solve({ ...st(), size }, areas());
      expect(r.mixedCount).toBeLessThanOrEqual(size);
      expect(r.cost).toBeGreaterThanOrEqual(r.uncappedCost - 1e-9);
      expect(r.cost).toBeGreaterThanOrEqual(base.cost - 1e-6 - 0 * 1); // free choice can only be better
    });
  }
  it('cost decreases (weakly) as the size grows', () => {
    const c = [0, 2, 4, 8].map(
      (size) => solve({ ...st(), size }, areas()).cost,
    );
    for (let i = 1; i < c.length; i++)
      expect(c[i]).toBeLessThanOrEqual(c[i - 1] + 1e-6);
  });
  it('a size above the number of groups gives every group its closest printable recipe', () => {
    const r = solve({ ...st(), size: 64 }, areas());
    // the closest to the colour the gamut map sends the target to (the one-step design), for every group, not
    // only for the one target that happened to be inside the gamut of one default table
    const g = activeGamut();
    for (const k of Object.keys(TARGETS).map(Number)) {
      const t = g.map(hexToLab(TARGETS[k]));
      const mine = deltaE00(t, recipeLab(r.recipes[k]));
      const best = Math.min(...g.cands.map((c) => deltaE00(t, c.lab)));
      expect(mine).toBeLessThanOrEqual(best + 1e-6);
    }
  });
  it('a per-component cost lambda gives simpler mixes and a higher error', () => {
    const a = solve({ ...st(), lambda: 0 }, areas());
    const b = solve({ ...st(), lambda: 2 }, areas());
    const comps = (r: Record<number, Recipe>) =>
      Object.values(r).reduce((s, x) => s + x.slots.length, 0);
    expect(comps(b.recipes)).toBeLessThan(comps(a.recipes));
    expect(b.cost).toBeGreaterThanOrEqual(a.cost - 1e-9);
  });
  it('the error curve falls with each recipe opened and ends at the unlimited error', () => {
    const c = errorCurve(st(), areas());
    for (let i = 1; i < c.length; i++)
      expect(c[i]).toBeLessThanOrEqual(c[i - 1] + 1e-9);
    expect(c.length).toBeGreaterThan(3);
    // it is the error against the original colours: the value at the solved size is the shown total
    const full = solve(st(), areas(), {}, { force: true });
    expect(c[c.length - 1]).toBeCloseTo(full.cost, 6);
    const two = solve({ ...st(), size: 2 }, areas());
    expect(c[2]).toBeCloseTo(two.cost, 6);
  });
  it('locked recipes are open for free and kept', () => {
    let s: PaletteState = { ...st(), size: 2 };
    const locked = { slots: [1, 2, 3], ratios: [0.3, 0.3, 0.4] };
    s = { ...s, recipes: { ...s.recipes, 8: locked } };
    s = toggleLock(s, buildGroups(s, areas()), 8);
    const r = solve(s, areas());
    expect(r.recipes[8]).toEqual(locked);
    expect(distinctMixed(Object.values(r.recipes)).length).toBeLessThanOrEqual(
      3,
    );
  });
});

describe('lock', () => {
  it('re-optimize skips locked groups', () => {
    let s = st();
    s = { ...s, recipes: solve(s, areas()).recipes };
    const [r1, r5] = [s.recipes[1], s.recipes[5]];
    s = toggleLock(s, buildGroups(s, areas()), 1);
    s = toggleLock(s, buildGroups(s, areas()), 5);
    s = { ...s, recipes: { ...s.recipes, 1: r5, 5: r1 } };
    const again = solve(s, areas(), {}, { force: true });
    expect(again.recipes[1]).toEqual(r5);
    expect(again.recipes[5]).toEqual(r1);
    // the free group takes the printable recipe closest to its gamut-mapped target
    const t3 = mapLab(hexToLab(TARGETS[3]));
    expect(deltaE00(t3, recipeLab(again.recipes[3]))).toBeLessThanOrEqual(
      Math.min(...candidateRecipes().map((c) => deltaE00(t3, c.lab))) + 1e-6,
    );
    expect(assignmentFor(1, again.recipes[1]).recipe).toEqual(r5);
  });
});

describe('setTransparency', () => {
  const st = emptyState([1, 2, 3], {
    1: '#FF0000',
    2: '#FF0001',
    3: '#0000FF',
  });
  const kinds = { 1: 'part', 2: 'part', 3: 'paint' } as const;
  const groups = buildGroups(mergeManual(st, 1, 2), {});
  const t = { kind: 'clear' as const, attenuationMm: 5 };
  it('sets on a part group, shared by its members, and clears again', () => {
    const merged = mergeManual(st, 1, 2);
    const r = setTransparency(merged, groups, kinds, 2, t);
    expect(r.ok && r.state.transparency).toEqual({ 1: t, 2: t });
    if (!r.ok) throw new Error('unreachable');
    const c = setTransparency(r.state, groups, kinds, 1, undefined);
    expect(c.ok && c.state.transparency).toBeUndefined();
    expect(c.ok && c.state).toEqual(merged);
  });
  it('rejects paint groups, unknown extruders and invalid input with a typed result', () => {
    expect(setTransparency(st, groups, kinds, 3, t)).toEqual({
      ok: false,
      reason: 'paint-group',
    });
    expect(setTransparency(st, groups, undefined, 1, t)).toEqual({
      ok: false,
      reason: 'paint-group',
    });
    expect(setTransparency(st, groups, kinds, 7, t)).toEqual({
      ok: false,
      reason: 'unknown-extruder',
    });
    expect(
      setTransparency(st, groups, kinds, 1, {
        kind: 'clear',
        attenuationMm: -1,
      }),
    ).toEqual({ ok: false, reason: 'invalid' });
  });
});

describe('mergeMany', () => {
  it('links every extruder to the first, so three colours become one group', () => {
    const st = mergeMany(emptyState([1, 3, 5], TARGETS), [1, 3, 5]);
    const g = buildGroups(st, {});
    expect(g).toHaveLength(1);
    expect(g[0].members).toEqual([1, 3, 5]);
  });
  it('fewer than two ids changes nothing', () => {
    const st = emptyState([1, 3], TARGETS);
    expect(mergeMany(st, [1]).links).toEqual([]);
  });
});

describe('restoreTargets (Back to model colour)', () => {
  it('a pinned row takes its model colour back, is unpinned and loses its recipe for a re-solve', () => {
    const base = emptyState([1, 3], TARGETS);
    const solved = {
      ...base,
      recipes: solve(base, areas(), undefined).recipes,
    };
    const edited = editTarget(solved, [1], '#00FF00');
    expect(edited.targets[1]).toBe('#00FF00');
    expect(edited.separated).toContain(1);
    const back = restoreTargets(edited, [1], TARGETS);
    expect(back.targets[1]).toBe(TARGETS[1]);
    expect(back.targets[3]).toBe(TARGETS[3]); // other rows untouched
    expect(back.separated).not.toContain(1);
    expect(back.recipes[1]).toBeUndefined();
    expect(back.recipes[3]).toEqual(solved.recipes[3]);
  });
  it('a merged row gets each member its own colour; a hand-set mix keeps its recipe', () => {
    const base = emptyState([1, 2], TARGETS);
    const recipes = solve(base, areas(), undefined).recipes;
    const custom = setCustomMix(
      { ...base, recipes },
      buildGroups(base, areas()),
      1,
      {
        slots: [1, 5],
        ratios: [0.5, 0.5],
      },
    );
    const edited = editTarget(custom, [1, 2], '#123456');
    const back = restoreTargets(edited, [1, 2], TARGETS);
    expect(back.targets[1]).toBe(TARGETS[1]);
    expect(back.targets[2]).toBe(TARGETS[2]);
    expect(back.recipes[1]).toEqual({ slots: [1, 5], ratios: [0.5, 0.5] });
  });
});

describe('meanTarget', () => {
  it('is the common colour, or the area-weighted Lab mean of different ones', () => {
    expect(meanTarget([1], TARGETS, {})).toBe(TARGETS[1]);
    expect(meanTarget([1, 1], { 1: '#102030' }, {})).toBe('#102030');
    const m = meanTarget([1, 3], TARGETS, { 1: 0.5, 3: 0.5 });
    expect(m).not.toBe(TARGETS[1]);
    expect(m).not.toBe(TARGETS[3]);
  });
});

describe('see-through groups and the optimiser', () => {
  const t = { kind: 'clear' as const };
  const slotOf = (x: { kind: string }) => (x.kind === 'clear' ? 5 : undefined);
  const withSee = (): PaletteState => ({
    ...st(),
    transparency: { 3: t, 4: t },
  });
  it('a see-through group takes its one slot and is not optimised', () => {
    const base = solve(st(), areas(), {}, { force: true });
    const r = solve(
      withSee(),
      areas(),
      {},
      { force: true, seeThroughSlot: slotOf },
    );
    for (const e of [3, 4])
      expect(r.recipes[e]).toEqual({ slots: [5], ratios: [1] });
    // every other group is solved exactly as without see-through
    for (const e of [1, 2, 5, 6, 7, 8, 9, 10])
      expect(r.recipes[e]).toEqual(base.recipes[e]);
  });
  it('a locked group that is see-through still takes the slot', () => {
    const s = {
      ...withSee(),
      locked: [3],
      recipes: { 3: { slots: [1], ratios: [1] } },
    };
    const r = solve(s, areas(), {}, { seeThroughSlot: slotOf });
    expect(r.recipes[3]).toEqual({ slots: [5], ratios: [1] });
  });
  it('without a slot (no clear filament) the group is optimised like an opaque one', () => {
    const base = solve(st(), areas(), {}, { force: true });
    const r = solve(
      withSee(),
      areas(),
      {},
      { force: true, seeThroughSlot: () => undefined },
    );
    expect(r.recipes).toEqual(base.recipes);
    // and without the option at all
    expect(solve(withSee(), areas(), {}, { force: true }).recipes).toEqual(
      base.recipes,
    );
  });
  it('the size counts only the other groups and the see-through slot is no mix', () => {
    const s = { ...withSee(), size: 1 };
    const r = solve(s, areas(), {}, { seeThroughSlot: slotOf });
    expect(distinctMixed(Object.values(r.recipes)).length).toBeLessThanOrEqual(
      1,
    );
    expect(r.recipes[3]).toEqual({ slots: [5], ratios: [1] });
  });
  it('the cost leaves see-through groups out', () => {
    const r = solve(
      withSee(),
      areas(),
      {},
      { force: true, seeThroughSlot: slotOf },
    );
    const all = summarize({ ...withSee(), recipes: r.recipes }, areas(), {});
    // counted as opaque colours the clear recipe would add its large distance to the targets
    expect(r.cost).toBeLessThan(all.cost);
  });
});

describe('match mode (params.matchMode)', () => {
  it('reaches the solver, and no mode in the params leaves the default', () => {
    setMappingMode('baseline');
    solve(st(), areas(), {}, { force: true });
    expect(getMappingMode()).toBe('baseline');
    try {
      solve(st(), areas(), { matchMode: 'none' }, { force: true });
      expect(getMappingMode()).toBe('none');
    } finally {
      setMappingMode('baseline');
    }
  });

  // a colour well outside what the CMYK + white set can print
  const OUT = { 1: '#00FF30', 2: '#FF00C8', 3: '#3A7BC8' };
  const outState = () => emptyState([1, 2, 3], OUT);
  const outAreas = { 1: 0.4, 2: 0.4, 3: 0.2 };

  it('the gamut-map readouts take the mode as an argument and leave the solver mode alone', () => {
    setMappingMode('baseline');
    const groups = buildGroups(outState(), outAreas);
    const keep = mappedGroups(groups, 'baseline');
    const near = mappedGroups(groups, 'none');
    expect(getMappingMode()).toBe('baseline');
    expect(near[1]).toBe(0);
    expect(near[2]).toBe(0);
    expect(keep[1]).toBeGreaterThan(1.3);
    // the default argument is the solver's own mode
    expect(mappedGroups(groups)).toEqual(keep);
    const c = errorCurve(outState(), outAreas, undefined, 'none');
    expect(getMappingMode()).toBe('baseline');
    expect(c).toEqual(errorCurve(outState(), outAreas, undefined, 'none'));
    expect(c).not.toEqual(
      errorCurve(outState(), outAreas, undefined, 'baseline'),
    );
  });

  it('switching the mode re-solves: the recipes follow the mode, and back again gives the first ones', () => {
    try {
      const base = solve(
        outState(),
        outAreas,
        { matchMode: 'baseline' },
        { force: true },
      );
      const none = solve(
        { ...outState(), recipes: base.recipes },
        outAreas,
        { matchMode: 'none' },
        { force: true },
      );
      const back = solve(
        { ...outState(), recipes: none.recipes },
        outAreas,
        { matchMode: 'baseline' },
        { force: true },
      );
      expect(none.recipes).not.toEqual(base.recipes);
      expect(back.recipes).toEqual(base.recipes);
      // closest colour is never further from the original targets than keep hue
      expect(none.cost).toBeLessThanOrEqual(base.cost + 1e-9);
    } finally {
      setMappingMode('baseline');
    }
  });

  it('a hand-set mix survives a switch of the mode, in both directions', () => {
    try {
      const st0 = outState();
      const mix: Recipe = { slots: [1, 5], ratios: [0.5, 0.5] };
      const custom = setCustomMix(st0, buildGroups(st0, outAreas), 1, mix);
      for (const m of ['none', 'baseline', 'none'] as const) {
        const r = solve(custom, outAreas, { matchMode: m }, { force: true });
        expect(r.recipes[1]).toEqual(mix);
        expect(r.recipes[2]).toBeDefined();
      }
    } finally {
      setMappingMode('baseline');
    }
  });
});

describe('the file limit of mixed filaments', () => {
  it('many colours (several objects) share at most 64 mixes', () => {
    const ids = Array.from({ length: 160 }, (_, i) => i + 1);
    const hex = (i: number) =>
      '#' +
      [(i * 37) % 256, (i * 101) % 256, (i * 173) % 256]
        .map((v) => v.toString(16).padStart(2, '0'))
        .join('');
    const state = emptyState(
      ids,
      Object.fromEntries(ids.map((i) => [i, hex(i)])),
    );
    const shares = Object.fromEntries(ids.map((i) => [i, 1 / ids.length]));
    const out = solve(state, shares);
    expect(Object.keys(out.recipes)).toHaveLength(160);
    expect(out.mixedCount).toBeLessThanOrEqual(64);
    expect(out.mixedCount).toBeGreaterThan(30);
  });
});
