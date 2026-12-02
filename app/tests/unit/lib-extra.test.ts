import JSZip from 'jszip';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  deltaE00,
  hexToLab,
  hexToLin,
  labToHex,
  labToLin,
  labToXyz,
  linToHex,
  linToLab,
  linToXyz,
  linearToSrgb,
  srgbToLinear,
  xyzToLab,
} from '../../src/lib/color';
import * as C from '../../src/lib/corrections';
import {
  DEFAULT_PARAMS,
  OUT_OF_REACH,
  assignmentFor,
  candidateRecipes,
  deltaToHex,
  optimizeAll,
  optimizeColor,
  recipeKey,
  recipeText,
} from '../../src/lib/optimizer';
import {
  buildGroups,
  distinctMixed,
  emptyState,
  groupDe,
  isMixed,
  mergeManual,
  setRecipe,
  setTarget,
  solve,
  summarize,
  surfaceAreas,
  toggleLock,
  totalCost,
  unmerge,
} from '../../src/lib/palette';
import {
  STRIP,
  buildStrip,
  buildStripMesh,
  planStrip,
  stripLegendMarkdown,
} from '../../src/lib/strip';
import { load } from '../../src/lib/threemf/load';
import type { Recipe } from '../../src/lib/types';

afterEach(() => {
  C.clearAll();
  vi.unstubAllGlobals();
});

describe('color edge cases', () => {
  it('hex parsing: 3-digit, no hash, 8-digit alpha ignored', () => {
    expect(linToHex(hexToLin('#fff'))).toBe('#FFFFFF');
    expect(linToHex(hexToLin('00ff00'))).toBe('#00FF00');
    expect(linToHex(hexToLin('#11223344'))).toBe('#112233');
  });
  it('sRGB transfer is monotonic, clamps and round-trips', () => {
    expect(linearToSrgb(-1)).toBe(0);
    expect(linearToSrgb(2)).toBeCloseTo(1, 12);
    for (const v of [0, 0.002, 0.04, 0.5, 1])
      expect(srgbToLinear(linearToSrgb(v))).toBeCloseTo(v, 6);
  });
  it('Lab/XYZ round-trips', () => {
    for (const h of ['#000000', '#FFFFFF', '#E02020', '#2040E0', '#808080']) {
      const lin = hexToLin(h);
      const back = labToLin(linToLab(lin));
      for (let i = 0; i < 3; i++) expect(back[i]).toBeCloseTo(lin[i], 4);
      expect(labToHex(hexToLab(h))).toBe(h);
      const xyz = linToXyz(lin);
      const lab = xyzToLab(xyz);
      const x2 = labToXyz(lab);
      for (let i = 0; i < 3; i++) expect(x2[i]).toBeCloseTo(xyz[i], 5);
    }
  });
  it('deltaE00 is symmetric, zero for identical colors, and handles gray/neutral axis', () => {
    const a = hexToLab('#808080'),
      b = hexToLab('#818181');
    expect(deltaE00(a, a)).toBe(0);
    expect(deltaE00(a, b)).toBeCloseTo(deltaE00(b, a), 8);
    expect(deltaE00(hexToLab('#000000'), hexToLab('#000000'))).toBe(0);
    expect(
      Number.isFinite(deltaE00(hexToLab('#000000'), hexToLab('#FFFFFF'))),
    ).toBe(true);
  });
});

describe('optimizer: out-of-reach colors and helpers', () => {
  it('a saturated neon color is flagged out of reach', () => {
    const r = optimizeColor('#00FF00', DEFAULT_PARAMS);
    expect(r.alternatives.length).toBeGreaterThan(0);
    expect(r.best.de).toBeGreaterThan(OUT_OF_REACH);
  });
  it('a color made of the filaments themselves is an excellent match', () => {
    const r = optimizeColor('#FFFFFF', DEFAULT_PARAMS);
    expect(r.best.de).toBeLessThan(OUT_OF_REACH);
    expect(r.outOfReach).toBe(false);
    expect(r.best.recipe.slots).toContain(5);
  });
  it('black in colors is only allowed when enabled, and recipes are valid', () => {
    const off = candidateRecipes({ ...DEFAULT_PARAMS, blackInColors: false });
    const on = candidateRecipes({
      ...DEFAULT_PARAMS,
      blackInColors: true,
      maxBlack: 0.2,
    });
    expect(on.length).toBeGreaterThanOrEqual(off.length);
    for (const c of off) {
      expect(c.recipe.ratios.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 4);
    }
  });
  it('recipeText / recipeKey / deltaToHex / optimizeAll are consistent', () => {
    const r: Recipe = { slots: [1, 3], ratios: [0.5, 0.5] };
    expect(recipeText(r)).toMatch(/50%/);
    expect(recipeKey(r)).toBe(recipeKey({ slots: [1, 3], ratios: [0.5, 0.5] }));
    expect(
      deltaToHex(linToHex(hexToLin('#808080')), {
        slots: [4, 5],
        ratios: [0.5, 0.5],
      }),
    ).toBeGreaterThanOrEqual(0);
    const all = optimizeAll(
      [
        { sourceExtruder: 1, hex: '#FFFFFF' },
        { sourceExtruder: 2, hex: '#00FF00' },
      ],
      DEFAULT_PARAMS,
    );
    expect(all).toHaveLength(2);
    expect(all.map((a) => a.outOfReach)).toEqual([false, true]);
    expect(assignmentFor(3, r).sourceExtruder).toBe(3);
  });
});

describe('palette state transitions', () => {
  const T = { 1: '#E02020', 2: '#E12121', 3: '#2040E0' };
  const A = { 1: 0.5, 2: 0.25, 3: 0.25 };

  it('surfaceAreas of empty input is empty; zero-area faces contribute nothing', () => {
    expect(surfaceAreas(new Float32Array(0), [], 1)).toEqual({});
    const flat = new Float32Array([0, 0, 0, 1, 1, 1, 2, 2, 2]); // collinear
    expect(surfaceAreas(flat, [1], 1)).toEqual({ 1: 0 });
  });
  it('emptyState fills missing targets with gray; solve of no colors is empty', () => {
    const s = emptyState([1, 2], { 1: '#FF0000' });
    expect(s.targets).toEqual({ 1: '#FF0000', 2: '#808080' });
    const e = emptyState([], {});
    expect(solve(e, {}, DEFAULT_PARAMS).recipes).toEqual({});
    expect(buildGroups(e, {})).toEqual([]);
  });
  it('setTarget / setRecipe / toggleLock / unmerge are immutable and shared across a merged group', () => {
    let s = emptyState([1, 2, 3], T);
    s = { ...s, threshold: 5 };
    s = { ...s, recipes: solve(s, A, DEFAULT_PARAMS).recipes };
    const groups = buildGroups(s, A);
    expect(groups.map((g) => g.members)).toEqual([[1, 2], [3]]);
    const r: Recipe = { slots: [2], ratios: [1] };
    const s2 = setRecipe(s, groups, 2, r);
    expect(s2.recipes[1]).toBe(r);
    expect(s2.recipes[2]).toBe(r);
    expect(s.recipes[1]).not.toBe(r);
    const locked = toggleLock(s2, groups, 2);
    expect(locked.locked).toEqual([1]);
    expect(toggleLock(locked, groups, 1).locked).toEqual([]);
    const sep = unmerge(s2, groups, 1);
    expect(buildGroups(sep, A)).toHaveLength(3);
    expect(setTarget(s, 3, '#000000').targets[3]).toBe('#000000');
    expect(s.targets[3]).toBe('#2040E0');
  });
  it('manual merge of two colors yields one group; summarize reports cost and mix count', () => {
    let s = emptyState([1, 2, 3], T);
    s = mergeManual(s, 1, 3);
    s = { ...s, recipes: solve(s, A, DEFAULT_PARAMS, { force: true }).recipes };
    const groups = buildGroups(s, A);
    expect(groups).toHaveLength(2);
    const sum = summarize(s, A, DEFAULT_PARAMS);
    expect(sum.cost).toBeGreaterThanOrEqual(sum.uncappedCost - 1e-9);
    expect(sum.mixedCount).toBe(distinctMixed(Object.values(s.recipes)).length);
    expect(totalCost(groups, s, A, s.recipes)).toBeCloseTo(sum.cost, 8);
    expect(
      groupDe(groups[0], s, A, s.recipes[groups[0].id]),
    ).toBeGreaterThanOrEqual(0);
    expect(isMixed({ slots: [1, 2], ratios: [0.5, 0.5] })).toBe(true);
    expect(isMixed({ slots: [1], ratios: [1] })).toBe(false);
  });
  it('a cap of 0 forces single-filament recipes', () => {
    let s = emptyState([1, 3], { 1: '#E0A020', 3: '#2040E0' });
    s = { ...s, cap: 0 };
    const sol = solve(s, { 1: 0.5, 3: 0.5 }, DEFAULT_PARAMS, { force: true });
    for (const r of Object.values(sol.recipes)) expect(r.slots).toHaveLength(1);
    expect(sol.mixedCount).toBe(0);
  });
});

describe('corrections edge cases', () => {
  const R: Recipe = { slots: [1, 3], ratios: [0.5, 0.5] };
  it('notifies subscribers, bumps the version, and unsubscribes', () => {
    const fn = vi.fn();
    const off = C.subscribe(fn);
    const v = C.getVersion();
    C.setObservedHex(recipeKey(R), '#336699');
    expect(fn).toHaveBeenCalledTimes(1);
    expect(C.getVersion()).toBe(v + 1);
    expect(C.count()).toBe(1);
    expect(C.getObserved(recipeKey(R))).toBeDefined();
    off();
    C.reset(recipeKey(R));
    expect(fn).toHaveBeenCalledTimes(1);
    expect(C.count()).toBe(0);
    expect(C.labDelta(recipeKey(R))).toBeUndefined();
  });
  it('labDelta is undefined for unknown recipe keys', () => {
    C.setObserved('nonsense', [0.1, 0.2, 0.3]);
    expect(C.labDelta('nonsense')).toBeUndefined();
  });
  it('every nudge changes the color in its named direction and stays in gamut', () => {
    const base = hexToLin('#808080');
    const [L0] = linToLab(base);
    expect(linToLab(C.nudgeLin(base, 'lighter'))[0]).toBeGreaterThan(L0);
    expect(linToLab(C.nudgeLin(base, 'darker'))[0]).toBeLessThan(L0);
    expect(linToLab(C.nudgeLin(base, 'warmer'))[2]).toBeGreaterThan(0);
    expect(linToLab(C.nudgeLin(base, 'cooler'))[2]).toBeLessThan(0);
    const col = hexToLin('#C06040');
    const sat = (l: [number, number, number]) =>
      Math.hypot(linToLab(l)[1], linToLab(l)[2]);
    expect(sat(C.nudgeLin(col, 'moreSaturated'))).toBeGreaterThan(sat(col));
    expect(sat(C.nudgeLin(col, 'lessSaturated'))).toBeLessThan(sat(col));
    const white = hexToLin('#FFFFFF');
    expect(linToLab(C.nudgeLin(white, 'lighter'))[0]).toBeLessThanOrEqual(
      100.01,
    );
  });
  it('importJSON rejects malformed input and replaces when merge=false', () => {
    expect(() => C.importJSON('not json')).toThrow();
    expect(() => C.importJSON('{}')).toThrow(/Not a corrections file/);
    expect(() => C.importJSON('null')).toThrow();
    C.setObservedHex(recipeKey(R), '#336699');
    const json = C.exportJSON();
    C.clearAll();
    expect(C.importJSON(json, false)).toBe(1);
    // hex-only entries are accepted, bad entries skipped
    const key = recipeKey(R);
    const n = C.importJSON(
      JSON.stringify({
        observed: {
          [key]: { hex: '#102030' },
          bad: { hex: '#000' },
          [recipeKey({ slots: [2], ratios: [1] })]: { lin: [1, 2] },
        },
      }),
      false,
    );
    expect(n).toBe(1);
    expect(C.count()).toBe(1);
  });
  it('loadPersisted survives corrupt storage', () => {
    const store: Record<string, string> = { [C.STORAGE_KEY]: '{{{' };
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => void (store[k] = v),
      removeItem: (k: string) => void delete store[k],
    });
    expect(C.loadPersisted()).toBe(0);
  });
});

describe('strip edge cases', () => {
  it('an empty assignment list still plans white and black reference nubs', () => {
    const p = planStrip([]);
    expect(p.nubs.map((n) => n.kind)).toEqual(['white', 'black']);
    expect(p.rows).toBe(1);
    expect(p.cols).toBe(2);
  });
  it('more recipes than perRow wrap into several rows; duplicate recipes share a nub', () => {
    const asg = [];
    for (let i = 0; i < 20; i++)
      asg.push(
        assignmentFor(i + 1, {
          slots: [1, 2],
          ratios: [(i % 9) / 10 + 0.05, 1 - ((i % 9) / 10 + 0.05)],
        }),
      );
    const p = planStrip(asg);
    const distinct = new Set(asg.map((a) => recipeKey(a.recipe))).size;
    expect(p.nubs).toHaveLength(distinct + 2);
    expect(p.rows).toBe(Math.ceil((distinct + 2) / STRIP.perRow));
    const shared = p.nubs.find((n) => n.usedBy.length > 1);
    expect(shared).toBeTruthy();
    const md = stripLegendMarkdown(p, 'my model');
    expect(md).toContain('# Palette strip for my model');
    expect(
      md.split('\n').filter((l) => l.startsWith('| ')).length,
    ).toBeGreaterThanOrEqual(p.nubs.length);
  });
  it('mesh has finite coordinates, a state per triangle, and all nub states', () => {
    const p = planStrip([assignmentFor(1, { slots: [1], ratios: [1] })]);
    const m = buildStripMesh(p, [50, 60]);
    expect(m.states.length).toBe(m.tris.length / 3);
    expect(m.positions.length).toBe(m.tris.length * 3);
    for (const v of m.verts) expect(Number.isFinite(v)).toBe(true);
    expect(new Set(m.states)).toEqual(new Set([1, 2, 3, 4]));
  });
  it('strip 3mf is a valid package with project settings', async () => {
    const { bytes } = await buildStrip([
      assignmentFor(1, { slots: [1, 2], ratios: [0.5, 0.5] }),
    ]);
    const zip = await JSZip.loadAsync(bytes);
    expect(zip.file('3D/3dmodel.model')).toBeTruthy();
    expect(zip.file('Metadata/project_settings.config')).toBeTruthy();
    expect((await load(bytes)).states.length).toBeGreaterThan(20);
  });
});
