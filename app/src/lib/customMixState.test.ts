// Custom mix: palette state (lock, cap, target edit, reset), session persistence and the exported 3MF.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { check3mf, hasPython } from '../../tests/check3mf';
import { moveRecipe } from './customMix';
import { assignmentFor, hasRecipe } from './optimizer';
import {
  buildGroups,
  editTarget,
  emptyState,
  resetCustomMix,
  setCustomMix,
  setRecipe,
  solve,
  summarize,
  toggleLock,
} from './palette';
import { cleanPalette } from './state/session';
import { exportP3C } from './threemf/export';
import { load } from './threemf/load';

const FIX = fileURLToPath(
  new URL('../../tests/fixtures/files/', import.meta.url),
);
const T = { 1: '#D8402A', 2: '#3A7BC8', 3: '#E8C23A' };
const areas = { 1: 0.5, 2: 0.3, 3: 0.2 };
const CUSTOM = { slots: [1, 2, 3], ratios: [0.4, 0.35, 0.25] };

const start = () => {
  const s0 = emptyState([1, 2, 3], T);
  const s = {
    ...s0,
    recipes: solve(s0, areas, undefined, { force: true }).recipes,
  };
  const groups = buildGroups(s, areas);
  return { s, groups };
};

describe('custom mix state', () => {
  it('the recipe is in the table and the row becomes custom and locked', () => {
    expect(hasRecipe(CUSTOM)).toBe(true);
    const { s, groups } = start();
    const n = setCustomMix(s, groups, 2, CUSTOM);
    const g = buildGroups(n, areas).find((x) => x.id === 2)!;
    expect(n.recipes[2]).toEqual(CUSTOM);
    expect(g.custom && g.locked).toBe(true);
    expect(n.locked).toContain(2);
  });

  it('re-optimize, a forced solve and the palette size keep it', () => {
    const { s, groups } = start();
    const n = setCustomMix(s, groups, 2, CUSTOM);
    expect(solve(n, areas, undefined, { force: true }).recipes[2]).toEqual(
      CUSTOM,
    );
    const capped = solve({ ...n, size: 1 }, areas, undefined, { force: true });
    expect(capped.recipes[2]).toEqual(CUSTOM);
    // it counts in the mix count and the summary
    expect(
      summarize({ ...n, recipes: capped.recipes }, areas).mixedCount,
    ).toBeGreaterThanOrEqual(1);
  });

  it('editing the target colour keeps the hand-set mix', () => {
    const { s, groups } = start();
    const n = setCustomMix(s, groups, 2, CUSTOM);
    const e = editTarget(n, [2], '#112233');
    expect(e.recipes[2]).toEqual(CUSTOM);
    expect(solve(e, areas, undefined, { force: true }).recipes[2]).toEqual(
      CUSTOM,
    );
  });

  it('Reset to optimiser unlocks and the next solve picks the optimiser recipe', () => {
    const { s, groups } = start();
    const optimiser = s.recipes[2];
    const n = setCustomMix(s, groups, 2, CUSTOM);
    const r = resetCustomMix(n, buildGroups(n, areas), 2);
    expect(r.locked).not.toContain(2);
    expect(r.custom).not.toContain(2);
    expect(r.recipes[2]).toBeUndefined();
    expect(solve(r, areas).recipes[2]).toEqual(optimiser);
  });

  it('unlocking by the lock button drops the custom mark; picking from the list too', () => {
    const { s, groups } = start();
    const n = setCustomMix(s, groups, 2, CUSTOM);
    const g = buildGroups(n, areas);
    const u = toggleLock(n, g, 2);
    expect(u.custom ?? []).not.toContain(2);
    expect(u.recipes[2]).toEqual(CUSTOM);
    const p = setRecipe(n, g, 2, { slots: [2], ratios: [1] });
    expect(p.custom ?? []).not.toContain(2);
    expect(p.locked).toContain(2);
  });

  it('survives the session round trip', () => {
    const { s, groups } = start();
    const n = setCustomMix(s, groups, 2, CUSTOM);
    const back = cleanPalette(JSON.parse(JSON.stringify(n)))!;
    expect(back.custom).toEqual([2]);
    expect(back.recipes[2]).toEqual(CUSTOM);
    expect(back.locked).toContain(2);
  });

  it('a custom mark of an unknown extruder is dropped on load', () => {
    const { s } = start();
    expect(cleanPalette({ ...s, custom: [99] })!.custom ?? []).toEqual([]);
  });

  it('slider moves from the optimiser recipe land in the table', () => {
    const { s } = start();
    const r = moveRecipe(s.recipes[1], [1, 2, 3, 4, 5], 5, 20)!;
    expect(r).not.toBeNull();
    expect(hasRecipe(r)).toBe(true);
  });
});

describe('export of a custom mix', () => {
  it('writes the slot plan and the sub-layer ratios exactly, and passes check_3mf', async () => {
    const m = await load(
      new Uint8Array(readFileSync(join(FIX, 'painted_cube.3mf'))),
    );
    const e = m.usedExtruders[0];
    const out = await exportP3C(m, [
      { ...assignmentFor(e, CUSTOM), sourceExtruder: e },
      ...m.usedExtruders
        .slice(1)
        .map((x) => assignmentFor(x, { slots: [4], ratios: [1] })),
    ]);
    const z = await JSZip.loadAsync(out);
    const f = Object.keys(z.files).find((n) =>
      /project_settings\.config$/.test(n),
    )!;
    const s = JSON.parse(await z.file(f)!.async('string'));
    expect(s.filament_mixed_components).toContain('1,2,3');
    expect(s.filament_mixed_sublayer_ratios).toContain('0.4000,0.3500,0.2500');
    if (hasPython()) expect(check3mf(out)).toMatch(/OK/);
  }, 30000);
});
