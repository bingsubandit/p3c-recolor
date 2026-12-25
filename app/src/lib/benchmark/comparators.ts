// The hex-only comparators of the production scorecard: Bambu FilamentMixer, Prusa ColorMix as published and
// Prusa ColorMix refit on Prusa's own fitting set. The formulas are the ones of tools/bench.py (tools/bench/bmm.py,
// tools/bench/prusa.py), reached through tools/bench/comparators.py; nothing is reimplemented here. Node only
// (a child process); the python side takes slot hexes and recipes and returns Lab per recipe.
//
// Each comparator is an arm whose table is the recipe plan of the set with the comparator's colour for every recipe
// (the same shape as the E0 quick table: one colour for all four angles, since these formulas know no angle). That
// makes assignment and export work through the optimizer exactly as for E0. The Lab is clipped to the displayable
// range by labToLin (a hex preview cannot show more).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { labToLin, type Lab } from '../color';
import { quickTable, type FilamentSet } from '../filaments';
import { noPredict } from '../lightmodel/predictApi';
import type { Table } from '../optimizer';
import type { ArmDef } from './arms';

export const COMPARATOR_METHODS = ['bambu', 'prusa', 'prusa_refit'] as const;
export type ComparatorMethod = (typeof COMPARATOR_METHODS)[number];

export interface RefitProvenance {
  fittingSet: string;
  fittingSetSha256: string;
  mixes: number;
  constants: Record<string, number>;
}
export interface ComparatorLabs {
  methods: Record<ComparatorMethod, Lab[]>;
  refit: RefitProvenance;
}

/** (hexes, recipes) -> Lab per recipe and method. Injectable so tests need no child process. */
export type ComparatorRunner = (
  hexes: string[],
  recipes: { c: number[]; r: number[] }[],
) => ComparatorLabs;

const REPO = resolve(__dirname, '../../../..');

/** Run tools/bench/comparators.py predict (python3 on the PATH; the formulas live there). */
export const pythonRunner: ComparatorRunner = (hexes, recipes) => {
  const dir = mkdtempSync(join(tmpdir(), 'comparators-'));
  try {
    const job = join(dir, 'job.json');
    const out = join(dir, 'out.json');
    writeFileSync(job, JSON.stringify({ hexes, recipes }));
    execFileSync(
      'python3',
      [join(REPO, 'tools/bench/comparators.py'), 'predict', job, out],
      { stdio: ['ignore', 'ignore', 'inherit'] },
    );
    return JSON.parse(readFileSync(out, 'utf8')) as ComparatorLabs;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/** One table per method for the set, from one runner call (the recipes of `quickTable` are the plan of the set). */
export function comparatorTables(
  set: FilamentSet,
  run: ComparatorRunner = pythonRunner,
): { tables: Record<ComparatorMethod, Table>; refit: RefitProvenance } {
  const base = quickTable(set, undefined, 1);
  const res = run(
    set.filaments.map((f) => f.hex),
    base.recipes.map((r) => ({ c: r.c, r: r.r })),
  );
  const tables = {} as Record<ComparatorMethod, Table>;
  for (const m of COMPARATOR_METHODS) {
    const labs = res.methods[m];
    if (labs.length !== base.recipes.length)
      throw new Error(
        `comparator ${m}: ${labs.length} colours for ${base.recipes.length} recipes`,
      );
    tables[m] = {
      ...base,
      version: `${m} comparator (hex-only formula, ${labs.length} recipes)`,
      recipes: base.recipes.map((r, i) => {
        const lin = labToLin(labs[i]);
        return { ...r, lin: [lin, lin, lin, lin] };
      }),
    };
  }
  return { tables, refit: res.refit };
}

const LABELS: Record<ComparatorMethod, { id: string; label: string }> = {
  bambu: {
    id: 'bambu',
    label: 'Bambu Studio FilamentMixer (polynomial on hex, as published)',
  },
  prusa: {
    id: 'prusa',
    label: 'Prusa ColorMix (Yule-Nielsen n=3 plus corrections, as published)',
  },
  prusa_refit: {
    id: 'prusa-refit',
    label:
      "Prusa ColorMix refit (eleven constants fitted on Prusa's fitting set only)",
  },
};

/**
 * The three comparator arms. They share one python call (made on the first build). Assignment and export work
 * because the table has a colour for every recipe of the set's plan; their prediction route is `noPredict` (not the
 * light model).
 */
export function comparatorArms(
  set: FilamentSet,
  run: ComparatorRunner = pythonRunner,
): ArmDef[] {
  let cache: ReturnType<typeof comparatorTables> | undefined;
  const get = () => (cache ??= comparatorTables(set, run));
  return COMPARATOR_METHODS.map((m) => ({
    id: LABELS[m].id,
    label: LABELS[m].label,
    family: 'comparator' as const,
    route: `tools/bench/comparators.py (${m}; formula of tools/bench/${m === 'bambu' ? 'bmm' : 'prusa'}.py), then lib/optimizer.predictedLin on a table with one colour per recipe`,
    photons: null,
    workers: null,
    seed: null,
    notes:
      m === 'prusa_refit'
        ? [
            'constants in data/benchmark/production/comparators/prusa-refit-fitting-set.json, fitted on data/benchmark/prusa/fitting-set.jsonl only (never on the Dec 13 card)',
          ]
        : m === 'bambu'
          ? [
              'ratios reach the polynomial as integer percents, as in tools/bench.py',
            ]
          : ['constants as published (tools/bench/prusa.py PUBLISHED)'],
    predict: noPredict(
      'hex-only formula: the light model is not run, no predict route',
    ),
    matchLevel: 1,
    build: async () => get().tables[m],
  }));
}
