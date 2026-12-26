// Measurement (no app behaviour change): how far the fast partial-bake export (Sets.finishEstimate(needed), e064402)
// is from a solve on the full estimate. Run: PHOTONS=2000 CASES=a,b npx tsx scripts/partial_export_measure.ts
// Run: npx vitest run -c sims/vitest.sims.config.ts sims/partial_export.sim.ts (env PHOTONS, CASES, OUT). Output: JSON lines to OUT (default stdout). See project/research/partial-export-2026-12-15/README.md.
import { it } from 'vitest';
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { deltaE00, hexToLab, type Lab } from '../src/lib/color';
import {
  BUILTIN_SET,
  type FilamentSet,
  type SetFilament,
} from '../src/lib/filaments';
import { fromEntry } from '../src/lib/filaments/slotEdit';
import { searchFilaments } from '../src/lib/filaments/openprinttag';
import * as Sets from '../src/lib/sets';
import * as Cal from '../src/lib/calibration/store';
import { recipeKey, recipeLab, DEFAULT_PARAMS } from '../src/lib/optimizer';
import { emptyState, solve, surfaceAreas } from '../src/lib/palette';
import type { Recipe } from '../src/lib/palette';
import { load } from '../src/lib/threemf/load';
import { loadSource, convertSource } from '../src/lib/textured';
import { installNodeImageDecoder } from '../src/lib/textured/nodeImage';
import type { LoadedModel } from '../src/lib/types';

const mem = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};
// the full estimate that finishEstimate starts in the background waits here for ever (it is not part of the measurement)
const HOLD = new Promise(() => {});
const W: { __p3cHoldEstimate?: Promise<unknown> } = {};
(globalThis as any).window = W;

const PHOTONS = Number(process.env.PHOTONS ?? 2000);
const OUT = process.env.OUT;
const emit = (o: unknown) =>
  OUT
    ? appendFileSync(OUT, JSON.stringify(o) + '\n')
    : console.log(JSON.stringify(o));
if (OUT) writeFileSync(OUT, '');
const FX = new URL('../tests/fixtures/files/', import.meta.url).pathname;

// ---- filament sets ------------------------------------------------------------------------------------------
const pick = (brand: string, name: string, material = 'PLA') => {
  const e = searchFilaments(name, { material, limit: 50 }).find(
    (x) => x.brand === brand && x.name.includes(name),
  );
  if (!e) throw new Error(`catalogue: ${brand} ${name}`);
  return e;
};
const swap =
  (slot: number, brand: string, name: string) =>
  (fs: SetFilament[]) =>
    fs.map((f) => (f.slot === slot ? fromEntry(slot, pick(brand, name)) : f));
interface Case {
  id: string;
  /** forked from the built-in set (the app seeds the unaffected recipes from the shipped table) or a fresh custom set */
  fork: boolean;
  make: () => SetFilament[];
}
const base = () => BUILTIN_SET.filaments.map((f) => ({ ...f }));
const five =
  (list: [string, string][]) =>
  () =>
    list.map(([b, n], i) => fromEntry(i + 1, pick(b, n)));
const CASES: Case[] = [
  {
    id: 'cmykw_Y_to_JadeWhite',
    fork: true,
    make: () => swap(3, 'BambuLab', 'Jade White')(base()),
  },
  {
    id: 'cmykw_W_to_SunriseOrange_td2.9',
    fork: true,
    make: () => swap(5, 'Polymaker', 'Sunrise Orange')(base()),
  },
  {
    id: 'cmykw_K_to_ArmyPurple_td0.2',
    fork: true,
    make: () => swap(4, 'Polymaker', 'Army Purple')(base()),
  },
  {
    id: 'custom_R_G_B_P_W_midTD',
    fork: false,
    make: five([
      ['Prusament', 'Lipstick Red'],
      ['Prusament', 'Opal Green'],
      ['Prusament', 'Royal Blue'],
      ['Polymaker', 'Army Purple'],
      ['BambuLab', 'Jade White'],
    ]),
  },
  {
    id: 'custom_highTD',
    fork: false,
    make: five([
      ['Prusament', 'Prusa Orange'],
      ['Prusament', 'Azure Blue'],
      ['Prusament', 'Ms. Pink'],
      ['Prusament', 'Galaxy Purple'],
      ['BambuLab', 'Jade White'],
    ]),
  },
];

// ---- palettes -----------------------------------------------------------------------------------------------
interface Pal {
  id: string;
  targets: Record<number, string>;
  areas: Record<number, number>;
}
const fromModel = (id: string, m: LoadedModel): Pal => {
  const targets: Record<number, string> = {};
  for (const e of m.usedExtruders)
    targets[e] = m.sourcePalette[e - 1] ?? '#808080';
  return {
    id,
    targets,
    areas: surfaceAreas(m.positions, m.states, m.usedExtruders[0] ?? 1),
  };
};
function synth(id: string, n: number, seed: number): Pal {
  let s = seed >>> 0;
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const targets: Record<number, string> = {},
    areas: Record<number, number> = {};
  for (let i = 1; i <= n; i++) {
    targets[i] =
      '#' +
      [0, 1, 2]
        .map(() =>
          Math.round(25 + rnd() * 215)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('');
    areas[i] = 1 + rnd() * 9;
  }
  return { id, targets, areas };
}
async function palettes(): Promise<Pal[]> {
  installNodeImageDecoder();
  const out: Pal[] = [];
  out.push(
    fromModel(
      'painted_cube.3mf',
      await load(new Uint8Array(readFileSync(FX + 'painted_cube.3mf'))),
    ),
  );
  const tex = async (id: string, files: string[], k: number) => {
    const src = await loadSource(
      files.map((n) => ({
        name: n.split('/').pop()!,
        data: new Uint8Array(readFileSync(FX + n)),
      })),
    );
    out.push(
      fromModel(id, convertSource(src, { sizeMm: 40, paletteSize: k }).model),
    );
  };
  await tex('textured_cube.glb(k=5)', ['textured_cube.glb'], 5);
  await tex('sphere_vertex_colors.ply(k=6)', ['sphere_vertex_colors.ply'], 6);
  out.push(
    synth('synth4', 4, 11),
    synth('synth8', 8, 22),
    synth('synth12', 12, 33),
  );
  return out;
}

// ---- measurement --------------------------------------------------------------------------------------------
const labs = (): Map<string, Lab> => {
  const m = new Map<string, Lab>();
  for (const r of Cal.currentTable().recipes) {
    const rec: Recipe = { slots: r.c, ratios: r.r };
    m.set(recipeKey(rec), recipeLab(rec));
  }
  return m;
};
const solveFor = (p: Pal) =>
  solve(
    emptyState(Object.keys(p.targets).map(Number), p.targets),
    p.areas,
    DEFAULT_PARAMS,
    { force: true },
  ).recipes;
const mkSet = (c: Case, tag: string): FilamentSet => ({
  id: `${c.id}-${tag}`,
  name: c.id,
  filaments: c.make(),
});
async function fresh(c: Case, tag: string) {
  mem.clear();
  await Sets.resetSetupForTests({ old: true });
  Sets.configureEstimate({
    auto: false,
    delayMs: 600_000,
    options: { photons: PHOTONS, workers: 0 },
  });
  await Sets.saveSet(mkSet(c, tag), true, c.fork ? BUILTIN_SET : undefined);
}

async function main() {
  const only = process.env.CASES?.split(',');
  const pals = await palettes();
  for (const c of CASES) {
    if (only && !only.some((o) => c.id.startsWith(o))) continue;
    // (b) full bake + full solve
    await fresh(c, 'full');
    const baseVersion = Cal.currentTable().version;
    W.__p3cHoldEstimate = undefined;
    const t0 = Date.now();
    const st = await Sets.finishEstimate();
    await new Promise((r) => setTimeout(r, 0));
    const fullSec = (Date.now() - t0) / 1000;
    const full = labs();
    const fullTable = Cal.currentTable();
    const fullSol = new Map(pals.map((p) => [p.id, solveFor(p)]));
    emit({
      kind: 'full',
      case: c.id,
      state: st,
      fullSec,
      startTable: baseVersion,
      fullTable: fullTable.version,
      recipes: fullTable.recipes.length,
    });
    for (const p of pals) {
      W.__p3cHoldEstimate = HOLD;
      // (a) the export's partial fixed point, exactly as App.requestExport calls it
      await fresh(c, 'part-' + p.id.replace(/\W/g, ''));
      const quick = labs();
      const needed = () =>
        Object.values(
          solve(
            emptyState(Object.keys(p.targets).map(Number), p.targets),
            p.areas,
            DEFAULT_PARAMS,
            { force: true },
          ).recipes,
        );
      const t1 = Date.now();
      const st2 = await Sets.finishEstimate(needed);
      const partSec = (Date.now() - t1) / 1000;
      const exported = solveFor(p); // the assignment the export is made with
      const partTable = Cal.currentTable();
      const partial = labs();
      Sets.cancelRebake();
      const fs = fullSol.get(p.id)!;
      const rows = Object.keys(p.targets)
        .map(Number)
        .map((e) => {
          const tgt = hexToLab(p.targets[e]);
          const ke = recipeKey(exported[e]),
            kf = recipeKey(fs[e]);
          const trueE = full.get(ke)!,
            trueF = full.get(kf)!;
          return {
            e,
            same: ke === kf,
            exported: ke,
            fullRecipe: kf,
            deExportedTrue: deltaE00(trueE, tgt),
            deFull: deltaE00(trueF, tgt),
            deBetween: deltaE00(trueE, trueF),
            // quick (table in effect before the export) vs true value of the exported recipe
            deExportedQuick: deltaE00(quick.get(ke)!, tgt),
            deExportedPartialPredicted: deltaE00(partial.get(ke)!, tgt),
            partialMatchesFull: deltaE00(partial.get(ke)!, trueE) < 1e-9,
          };
        });
      emit({
        kind: 'palette',
        case: c.id,
        palette: p.id,
        n: rows.length,
        state: st2,
        partSec,
        partVersion: partTable.version,
        rows,
      });
    }
  }
}
it('partial export vs full estimate', main, 3_600_000);
