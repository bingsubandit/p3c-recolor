// Stage 3B export: upward faces below 78.75 degrees take the mix of their band (topFaceRule.ts). The app's model export
// asks for it (`ctx.topRecipe`); an export that does not (calibration and test prints) is byte-identical without it.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assignmentFor,
  defaultTable,
  midRecipeFor,
  slopeMixesFor,
  recipeKey,
  resetTable,
  setSlopeColumn,
  setTopColumn,
  topRecipeFor,
} from '../../src/lib/optimizer';
import { ensureTopRecipes, shippedTopColumn } from '../../src/lib/topRecipe';
import {
  exportP3C,
  planSlots,
  planTopSlots,
  topRecipesOf,
  type TopExportReport,
} from '../../src/lib/threemf/export';
import { load } from '../../src/lib/threemf/load';
import { MAX_STUDIO_MIXED } from '../../src/lib/printers';
import { decodePaint } from '../../src/lib/threemf/paint';
import type { Recipe } from '../../src/lib/types';
import { check3mf, hasPython } from '../check3mf';
import { fixtureBytes } from '../helpers';

const R: Recipe = { slots: [1, 2, 4], ratios: [0.4, 0.25, 0.35] };

/** The 20 mm cube fixture with its build transform replaced (rotation, scale, position). */
async function cube(transform?: string): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(fixtureBytes('unpainted_cube.3mf'));
  if (transform) {
    const t = await zip.file('3D/3dmodel.model')!.async('string');
    zip.file(
      '3D/3dmodel.model',
      t.replace(/(<item [^>]*transform=")[^"]*"/, `$1${transform}"`),
    );
  }
  return zip.generateAsync({ type: 'uint8array' });
}

/** The 20 x 20 x 10 mm cube with an internal cavity [9,12]^2 from z = 2 to `ceiling` (inward normals). */
async function cubeWithCavity(ceiling: number): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(fixtureBytes('unpainted_cube.3mf'));
  const t = await zip.file('3D/3dmodel.model')!.async('string');
  const box = (x0: number, x1: number, z0: number, z1: number) =>
    [
      [x0, x0, z0],
      [x1, x0, z0],
      [x1, x1, z0],
      [x0, x1, z0],
      [x0, x0, z1],
      [x1, x0, z1],
      [x1, x1, z1],
      [x0, x1, z1],
    ] as number[][];
  const outer = box(0, 20, 0, 10);
  const inner = box(9, 12, 2, ceiling);
  const verts = [...outer, ...inner]
    .map((v) => `<vertex x="${v[0]}" y="${v[1]}" z="${v[2]}"/>`)
    .join('');
  const cubeTris = [
    [0, 2, 1],
    [0, 3, 2],
    [4, 5, 6],
    [4, 6, 7],
    [0, 1, 5],
    [0, 5, 4],
    [1, 2, 6],
    [1, 6, 5],
    [2, 3, 7],
    [2, 7, 6],
    [3, 0, 4],
    [3, 4, 7],
  ];
  const tris = [
    ...cubeTris,
    ...cubeTris.map(([a, b, c]) => [a + 8, c + 8, b + 8]),
  ]
    .map((v) => `<triangle v1="${v[0]}" v2="${v[1]}" v3="${v[2]}"/>`)
    .join('');
  zip.file(
    '3D/3dmodel.model',
    t.replace(
      /<mesh>[\s\S]*<\/mesh>/,
      `<mesh><vertices>${verts}</vertices><triangles>${tris}</triangles></mesh>`,
    ),
  );
  return zip.generateAsync({ type: 'uint8array' });
}

const files = async (b: Uint8Array) => {
  const z = await JSZip.loadAsync(b);
  const o: Record<string, string> = {};
  for (const n of Object.keys(z.files))
    if (!z.files[n].dir) o[n] = await z.file(n)!.async('string');
  return o;
};

/** paint_color string of each triangle of the first object of a model file, in order */
const paints = (xml: string) =>
  [...xml.matchAll(/<triangle\b[^>]*>/g)].map(
    (m) => /paint_color="([^"]*)"/.exec(m[0])?.[1] ?? '',
  );
const stateOf = (p: string) =>
  p === '' ? 0 : (decodePaint(p) as { state: number }).state;

let report: TopExportReport | undefined;
const run = async (
  bytes: Uint8Array,
  topRecipe: boolean | undefined,
  recipe: Recipe = R,
  projectOverrides?: Record<string, string>,
) => {
  const m = await load(bytes);
  report = undefined;
  return exportP3C(m, [assignmentFor(1, recipe)], {
    topRecipe: topRecipe ?? true,
    topCapCounts: true,
    projectOverrides,
    onTopReport: (r) => (report = r),
  });
};

beforeAll(async () => {
  setTopColumn(shippedTopColumn());
  await ensureTopRecipes([]);
});
afterAll(() => {
  setTopColumn(null);
  setSlopeColumn(null);
  resetTable();
});

describe('top-recipe export', () => {
  it('not asked for: the export is byte-identical with and without the option', async () => {
    const b = await cube();
    const plain = await files(
      await exportP3C(await load(b), [assignmentFor(1, R)]),
    );
    const off = await run(b, false);
    expect(await files(off)).toEqual(plain);
    expect(report).toBeUndefined();
  });

  it('asked for: the top faces carry the top recipe, the walls keep R, check_3mf is OK', async () => {
    const S = topRecipeFor(R)!.recipe;
    expect(recipeKey(S)).not.toBe(recipeKey(R));
    const bytes = await run(await cube(), undefined);
    expect(report).toMatchObject({
      candidates: 2,
      repainted: 2,
      thin: 0,
      shared: 0,
      recipes: 1,
      overBudget: 0,
    });
    const f = await files(bytes);
    const ps = paints(f['3D/3dmodel.model']);
    expect(ps).toHaveLength(12);
    // mixed slots: R is 6, S is 7 (5 physical + 1, + 2)
    const top = ps.filter((p) => p !== '');
    expect(top).toHaveLength(2);
    expect(top.every((p) => stateOf(p) === 7)).toBe(true);
    expect(ps[2]).not.toBe('');
    expect(ps[3]).not.toBe('');
    expect(f['Metadata/model_settings.config']).toContain(
      'key="extruder" value="6"',
    );
    const settings = JSON.parse(f['Metadata/project_settings.config']);
    // R and S as mixed slots; no face of a flat cube takes a slope mix, so it gets none
    expect(settings.filament_colour).toHaveLength(7);
    if (hasPython())
      expect(check3mf(bytes)).not.toContain('WARNING mixed filament');
    if (hasPython()) expect(check3mf(bytes)).toMatch(/OK/);
  });

  it('applies the item transform: a cube lying on its side has two side faces up of 90 deg only', async () => {
    // rotated 90 deg about x: the old top face is a wall, no face is flatter than 30 deg except the new top (old +y)
    const bytes = await run(
      await cube('1 0 0 0 0 1 0 -1 0 100 100 20'),
      undefined,
    );
    const ps = paints((await files(bytes))['3D/3dmodel.model']);
    // old +y face (triangles 8, 9) is now the top
    expect(report).toMatchObject({ candidates: 2, repainted: 2 });
    expect(ps.map((p, i) => (p ? i : -1)).filter((i) => i >= 0)).toEqual([
      8, 9,
    ]);
  });

  it('keeps R on a thin roof (less than the top shell under the face)', async () => {
    // 20 x 20 x 0.6 mm plate
    const bytes = await run(
      await cube('1 0 0 0 1 0 0 0 0.03 100 100 0'),
      undefined,
    );
    expect(report).toMatchObject({
      candidates: 2,
      thin: 2,
      repainted: 0,
    });
    expect(
      paints((await files(bytes))['3D/3dmodel.model']).every((p) => p === ''),
    ).toBe(true);
  });

  it('thin roof: the depth is top_color_penetration_layers layer midplanes, from the project settings', async () => {
    // 20 x 20 x 0.8 mm plate: layers of 0.2 mm, midplanes at 0.1, 0.3, 0.5, 0.7 -> 4 layers under the top
    const plate = await cube('1 0 0 0 1 0 0 0 0.04 100 100 0');
    await run(plate, undefined);
    expect(report).toMatchObject({ candidates: 2, thin: 2, repainted: 0 });
    // N = 3 from the settings: the same plate is deep enough
    await run(plate, undefined, R, { top_color_penetration_layers: '3' });
    expect(report).toMatchObject({ candidates: 2, thin: 0, repainted: 2 });
    // a finer layer height: 0.8 mm is 7 layers (first 0.2, then 0.1 mm), N = 5 is met
    await run(plate, undefined, R, { layer_height: '0.1' });
    expect(report).toMatchObject({ thin: 0, repainted: 2 });
  });

  it('a plate of exactly N layers is painted (not thin), N - 1 layers is thin', async () => {
    await run(await cube('1 0 0 0 1 0 0 0 0.05 100 100 0'), undefined); // 1.0 mm = 5 layers
    expect(report).toMatchObject({ thin: 0, repainted: 2 });
  });

  it('a triangle straddling a cavity with a thin lid keeps the regular recipe (judged at more than its centroid)', async () => {
    const lid = (ceiling: number) => cubeWithCavity(ceiling);
    // lid of 0.6 mm (3 layers) over a small cavity under the diagonal's midpoint; both top triangles touch it
    await run(await lid(9.4), undefined);
    // (the cavity floor also faces up and is deep enough: it is painted)
    expect(report).toMatchObject({ candidates: 4, thin: 2, repainted: 2 });
    // lid of 1.2 mm (6 layers): painted, the cap depth is the full N (information)
    const bytes = await run(await lid(8.8), undefined);
    expect(report).toMatchObject({ candidates: 4, thin: 0, repainted: 4 });
    expect(report!.capCounts.reduce((a, b) => a + b, 0)).toBe(4);
    expect(hasPython() ? check3mf(bytes) : 'OK').toMatch(/OK/);
  });

  it('tipped 40 deg: both upward faces (40 and 50 deg) take the 45 deg mix; tipped 68 deg: the 22.5 and 67.5 deg mixes', async () => {
    const tilted = async (deg: number) => {
      const c = Math.cos((deg * Math.PI) / 180),
        s = Math.sin((deg * Math.PI) / 180);
      const bytes = await run(
        await cube(`1 0 0 0 ${c} ${s} 0 ${-s} ${c} 100 100 20`),
        undefined,
      );
      const f = await files(bytes);
      return {
        bytes,
        paint: paints(f['3D/3dmodel.model']).map(stateOf),
        colours: JSON.parse(
          f['Metadata/project_settings.config'],
        ).filament_colour as string[],
      };
    };
    const [, b22, b45, b67] = slopeMixesFor(R)!.map((c) => c.recipe);
    // the mixes the painted faces name: a single filament its slot, the others appended behind R (6)
    const slotsOf = (mixes: Recipe[]) => {
      const keys = [recipeKey(R)];
      return mixes.map((m) => {
        if (m.slots.length === 1) return m.slots[0];
        if (!keys.includes(recipeKey(m))) keys.push(recipeKey(m));
        return 6 + keys.indexOf(recipeKey(m));
      });
    };
    const painted = (paint: number[]) =>
      paint.filter((s) => s !== 0).sort((a, b) => a - b);
    const at40 = await tilted(40);
    expect(report).toMatchObject({ candidates: 4, repainted: 4 });
    expect(report!.bands).toEqual([0, 0, 4, 0]);
    const [m45] = slotsOf([b45]);
    // (a face whose mix is R itself keeps its slot unpainted)
    expect(painted(at40.paint).every((v) => v === m45)).toBe(true);
    const at68 = await tilted(68);
    expect(report).toMatchObject({ candidates: 4 });
    expect(report!.bands).toEqual([
      0,
      recipeKey(b22) === recipeKey(R) ? 0 : 2,
      0,
      recipeKey(b67) === recipeKey(R) ? 0 : 2,
    ]);
    for (const b of [at40.bytes, at68.bytes])
      if (hasPython())
        expect(check3mf(b)).not.toContain('WARNING mixed filament');
  });

  /** R and other mixes on the object, `free` of Studio's mixed slots left for R's mixes; only R gets any. */
  const crowded = (free: number) => {
    const mine = [
      R,
      topRecipeFor(R)!.recipe,
      midRecipeFor(R)!.recipe,
      ...slopeMixesFor(R)!.map((c) => c.recipe),
    ];
    const others = defaultTable.recipes
      .map((t) => ({ slots: t.c, ratios: t.r }))
      .filter(
        (r) =>
          r.slots.length > 1 &&
          !mine.some((x) => recipeKey(x) === recipeKey(r)),
      );
    const assignments = [
      assignmentFor(1, R),
      ...others.slice(0, MAX_STUDIO_MIXED - 1 - free).map((r, i) => ({
        ...assignmentFor(1, R),
        sourceExtruder: i + 2,
        recipe: r,
      })),
    ];
    const model = {
      raw: {},
      usedExtruders: assignments.map((a) => a.sourceExtruder),
    };
    const base = planSlots(assignments, 5, model.usedExtruders);
    // the preview and estimate print what the plan of the same colours does
    const all = planTopSlots(base, assignments);
    const shown = topRecipesOf(model, assignments);
    expect(shown.slices.map((of) => of[1] !== undefined)).toEqual(
      all.bandOf.map((of) => of.has(base.map.get(1)!)),
    );
    return planTopSlots(base, [assignments[0]]);
  };
  /** the mix each slice prints, by `recipeKey` (R where no other slot is painted) */
  const printedBy = ({
    plan,
    bandOf,
  }: ReturnType<typeof planTopSlots>): string[] =>
    bandOf.map((of) => {
      const [to] = of.values();
      if (to === undefined) return recipeKey(R);
      return recipeKey(
        to > plan.physical
          ? plan.mixed[to - plan.physical - 1].recipe
          : { slots: [to], ratios: [1] },
      );
    });

  it('without room for five mixes, a model that fits with three gets exactly the three', () => {
    const S = recipeKey(topRecipeFor(R)!.recipe);
    const M = recipeKey(midRecipeFor(R)!.recipe);
    const Rk = recipeKey(R);
    expect(new Set([S, M, Rk]).size).toBe(3);
    const five = slopeMixesFor(R)!.map((c) => recipeKey(c.recipe));
    expect(five[0]).toBe(S);
    expect(new Set(five.filter((k) => k !== Rk)).size).toBeGreaterThan(2);
    const got = crowded(2);
    expect(got.plan.mixed).toHaveLength(MAX_STUDIO_MIXED);
    // S up to 22.5 degrees, M up to 67.5, R above
    expect(printedBy(got)).toEqual([S, S, M, M, M, M, Rk]);
    expect(got.overBudget).toBeGreaterThan(0);
  });

  it('with room for the flat mix alone, the dropped bands take the nearest design angle left', () => {
    const S = recipeKey(topRecipeFor(R)!.recipe);
    const Rk = recipeKey(R);
    const got = crowded(1);
    expect(got.plan.mixed).toHaveLength(MAX_STUDIO_MIXED);
    // of the flat mix and R, the nearer: they change at 45 degrees
    expect(printedBy(got)).toEqual([S, S, S, S, Rk, Rk, Rk]);
  });
});

/** Filament (mm of E) per tool and feature from the moves of a sliced plate. */
function extrusion(gcode: string): Record<string, number> {
  const out: Record<string, number> = {};
  let tool = -1;
  let feature = '';
  for (const l of gcode.split('\n')) {
    if (/^T\d+$/.test(l)) tool = +l.slice(1);
    else if (l.startsWith('; FEATURE:')) feature = l.slice(10).trim();
    else if (l.startsWith('G1') && / E/.test(l) && /[XY]/.test(l)) {
      const e = / E(-?[\d.]+)/.exec(l);
      if (e && +e[1] > 0)
        out[`${tool}:${feature}`] = (out[`${tool}:${feature}`] ?? 0) + +e[1];
    }
  }
  return out;
}

const hasStudio = spawnSync('which', ['bambu-studio-cli']).status === 0;

// Needs the headless Bambu Studio of tools/install_bambu_studio.sh (docs/bambu-studio-headless.md); skipped without it.
describe.skipIf(!hasStudio)('slice of the top-recipe export', () => {
  const share = (
    e: Record<string, number>,
    feature: string,
    tools: number[],
  ) => {
    const v = tools.map((t) => e[`${t}:${feature}`] ?? 0);
    const sum = v.reduce((a, b) => a + b, 0);
    return v.map((x) => x / sum);
  };
  const slice = (bytes: Uint8Array) => {
    const dir = mkdtempSync(join(tmpdir(), 'topslice-'));
    writeFileSync(join(dir, 'in.3mf'), bytes);
    const r = spawnSync(
      'bambu-studio-cli',
      ['--slice', '0', '--outputdir', dir, join(dir, 'in.3mf')],
      { encoding: 'utf8', cwd: dir },
    );
    expect(r.status).toBe(0);
    return extrusion(readFileSync(join(dir, 'plate_1.gcode'), 'utf8'));
  };
  it('the top surface prints in the top recipe, the outer wall in R', async () => {
    const S = topRecipeFor(R)!.recipe;
    const on = slice(await run(await cube(), undefined));
    const off = slice(await run(await cube(), false));
    // tools of the physical slots 1, 2, 4 are T0, T1, T3
    const tools = R.slots.map((s) => s - 1);
    const near = (a: number[], b: number[]) =>
      a.forEach((x, i) => expect(Math.abs(x - b[i])).toBeLessThan(0.05));
    // S lists its components in slot order; both recipes use slots 1, 2, 4
    expect(S.slots).toEqual(R.slots);
    near(share(on, 'Top surface', tools), S.ratios);
    near(share(off, 'Top surface', tools), R.ratios);
    near(share(on, 'Outer wall', tools), R.ratios);
  }, 120_000);
});
