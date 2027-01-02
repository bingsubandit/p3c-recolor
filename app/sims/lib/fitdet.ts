// What the jobs of the repaired card fit's check share (project/research/detfit2-registration-2027-01.md): the fixed
// numbers, the Prusa fitting-set reader and folds, the synthetic evaluation mixes and the job records.
// Nothing here computes a statistic (fitdetStats.ts) and nothing here reads the Prusa holdout.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { prusaName } from '../../scripts/benchV2Lib';
import { linToLab, type Lab, type RGB } from '../../src/lib/color';
import type { CellOptions } from '../../src/lib/lightmodel/v2/cell2d';
import {
  engineModel,
  engineObs,
  engineRgb,
} from '../../src/lib/lightmodel/engine';
import { planRecipes, type Model } from '../../src/lib/lightmodel/model';
import { FREE, normals, type CardCell } from '../../tests/helpers/detFitSets';

/** The synthetic sets, in the order that numbers their truth draws. */
export const SET_NAMES = ['brown', 'cmy', 'translucent', 'dark', 'matte'];
export const READINGS = [0, 1];
export const NOISE_DE00 = 1.3;
export const EVAL_MIXES = 32;
export const PREDICT_SEED = 7;
const TRUTH_SEED = 20270102;
export const FOLDS = 6;
/** one filament a job */
export const LOFO_PARTS = 24;

export interface Draw {
  seed: number;
  /** factor on every mu_t */
  scale: number;
}
const draws = (first: number): Draw[] =>
  [1, 1, 1, 1, 0.3, 3].map((scale, i) => ({ seed: first + i, scale }));
/** gate 0: the parameter draws of each set */
const GATE0_DRAW_LIST = draws(221);
/** draws of the first check's gate 0, seen: what a rehearsal of it uses */
const REHEARSAL_DRAW_LIST = draws(211);
export const GATE0_DRAWS = GATE0_DRAW_LIST.length;
/** the draws as the GATE0 line names them */
export const drawsText = (list: Draw[]) =>
  list.map((d) => `${d.seed}x${d.scale}`).join();

/** dev-box seconds of the reference fit of a synthetic job (`referenceSeconds` on the dev box) */
export const DEV_REFERENCE_SECONDS = 18.9;

/**
 * D's fine mesh of the reference fit that scales the times: fixed at what `DEV_REFERENCE_SECONDS` was measured with,
 * whatever D's own mesh is.
 */
export const REFERENCE_FINE: CellOptions = {
  n: 6,
  nPhi: 10,
  coneNs: 6,
  conePh: 24,
  tauZ: 0.15,
  tau0: 0.2,
  hx: 0.2,
  tol: 1e-5,
};

/** The reference of E6: finer than `DET_FINE` in every direction, ordinates and solver tolerance. */
export const FINER_CELL: CellOptions = {
  n: 16,
  nPhi: 20,
  coneNs: 3,
  conePh: 96,
  coneDisk: true,
  tauZ: 0.035,
  rhoZ: 1.6,
  hz: 0.02,
  tau0: 0.14,
  hx: 0.14,
  tol: 1e-6,
};

/** The name of a mesh in the records: ordinates and camera cone. */
export const meshName = (c: CellOptions) =>
  `n${c.n}x${c.nPhi}-${c.coneDisk ? 'disk' : ''}${c.coneNs}x${c.conePh}`;
const FOLD_SEED = 20270101;

/** One job of the synthetic part: some cards of one set. */
export interface CardJob {
  set: string;
  truths: number[];
}

/** What a run must hold. The registered numbers; a rehearsal passes others and is labelled as one. */
export interface Spec {
  /** by job name */
  cardJobs: Record<string, CardJob>;
  /** the first this many truth numbers of each set are also fitted with T, the finer mesh and the start at the truth */
  accuracyCards: number;
  gate0Photons: number;
  gate0Draws: Draw[];
  truthPhotons: number;
  predictPhotons: number;
  prusaPhotons: number;
  syntheticSeeds: number[];
  /** seeds of the stored T fits of part P */
  prusaSeeds: number[];
  lofoSeeds: number[];
  /** the commit whose stored T fits part P is compared with */
  storedCommit: string;
  // A fit that runs into a limit ends at its best point, not converged.
  /**
   * D on a card, in dev-box seconds: twice what E3 allows any fit, so it only ends fits that have already failed it
   * (an assumption, like E3's own limit)
   */
  cardLimitSeconds: number;
  /** the card job's other D fits (the time reference, the finer mesh, the start at the truth), in this runner's seconds */
  referenceLimitSeconds: number;
  /** a card job starts no fit after this long, so that it ends and uploads before the runner's 6 h */
  jobBudgetMs: number;
  /** D on Prusa's rows */
  dTimeLimitMs: number;
}

const seeds = (n: number) =>
  Array.from({ length: n }, (_, s) => 20261217 + 101 * s);

/** new truth numbers start here: no rehearsal may draw one */
export const FIRST_NEW_TRUTH = 301;

const numbers = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

/**
 * 24 translucent cards and 9 of each other set. The first cards of a set have every arm, so they come two to a job;
 * no job comes near the runner's 6 h.
 */
function registeredJobs(): Record<string, CardJob> {
  const jobs: Record<string, CardJob> = {};
  const add = (set: string, from: number, to: number) => {
    jobs[`${set}-${from}`] = { set, truths: numbers(from, to) };
  };
  for (const set of SET_NAMES) {
    add(set, 301, 302);
    add(set, 303, 304);
    if (set === 'translucent')
      for (const from of [305, 310, 315, 320]) add(set, from, from + 4);
    else add(set, 305, 309);
  }
  return jobs;
}

export const REGISTERED: Spec = {
  cardJobs: registeredJobs(),
  accuracyCards: 4,
  gate0Photons: 12_000_000,
  gate0Draws: GATE0_DRAW_LIST,
  truthPhotons: 3_000_000,
  predictPhotons: 60_000,
  prusaPhotons: 20_000,
  syntheticSeeds: seeds(3),
  prusaSeeds: seeds(8),
  lofoSeeds: seeds(3),
  storedCommit: 'ffb4c717b5e65c94e21876e4cff5464f79910aa5',
  cardLimitSeconds: 360,
  referenceLimitSeconds: 1200,
  jobBudgetMs: 5 * 3_600_000,
  dTimeLimitMs: 5 * 3_600_000,
};

const list = (text: string | undefined, or: number[]) =>
  text ? text.split(',').map(Number) : or;

/** The spec of a job: the registered one, unless REHEARSE=1 overrides a number by name (TRUTHS="1,2" and so on). */
export function specOf(env: Record<string, string | undefined>): Spec {
  if (env.REHEARSE !== '1') return REGISTERED;
  const one = (name: string, or: number) => Number(env[name] ?? or);
  const truths = list(env.TRUTHS, [1, 2, 3]);
  if (truths.some((t) => t >= FIRST_NEW_TRUTH))
    throw new Error('detfit check: a rehearsal may not draw a new truth');
  return {
    cardJobs: Object.fromEntries(
      SET_NAMES.map((set) => [set, { set, truths }]),
    ),
    accuracyCards: one('ACCURACY_CARDS', REGISTERED.accuracyCards),
    gate0Photons: one('GATE0_PHOTONS', REGISTERED.gate0Photons),
    gate0Draws: REHEARSAL_DRAW_LIST,
    truthPhotons: one('TRUTH_PHOTONS', REGISTERED.truthPhotons),
    predictPhotons: one('PREDICT_PHOTONS', REGISTERED.predictPhotons),
    prusaPhotons: one('PRUSA_PHOTONS', REGISTERED.prusaPhotons),
    syntheticSeeds: list(env.SEEDS, REGISTERED.syntheticSeeds),
    prusaSeeds: list(env.SEEDS, REGISTERED.prusaSeeds),
    lofoSeeds: list(env.SEEDS, REGISTERED.lofoSeeds),
    storedCommit: env.STORED_COMMIT ?? 'local',
    cardLimitSeconds: REGISTERED.cardLimitSeconds,
    referenceLimitSeconds: REGISTERED.referenceLimitSeconds,
    jobBudgetMs: REGISTERED.jobBudgetMs,
    dTimeLimitMs: 60_000 * one('DEADLINE_MIN', 300),
  };
}
/** Inverse of the standard normal distribution for a tail p below 0.02425 (Acklam's rational approximation). */
function normalTail(p: number): number {
  const q = Math.sqrt(-2 * Math.log(p));
  const top = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838,
    -2.549732539343734, 4.374664141464968, 2.938163982698783,
  ].reduce((a, c) => a * q + c, 0);
  const bottom = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996,
    3.754408661907416, 1,
  ].reduce((a, c) => a * q + c, 0);
  return -top / bottom;
}

/**
 * Standard errors gate 0 allows a channel: two-sided 5 % over all its comparisons together (Bonferroni), so that a
 * solver without error fails it in at most 5 % of runs. `cells`: the mixed card cells of all five sets.
 */
export const gate0Sigmas = (cells: number) =>
  normalTail(0.05 / (2 * 3 * GATE0_DRAWS * cells));

export type Arm = 'T' | 'D' | 'Dfine' | 'Dtruth';

export interface FitRecord {
  arm: Arm;
  /** fit seed, arm T only */
  seed?: number;
  seconds: number;
  /** arm D: parameters held on their crease at the end */
  held?: number;
  /** arm D: why the fine stage stopped, and whether that was its tolerance */
  stop?: string;
  converged?: boolean;
}

interface JobRecord {
  commit: string;
  /** D's fine mesh (`meshName`) */
  mesh: string;
  complete: boolean;
  /** why the job's own code ended it (the error); a lost runner leaves none */
  failure?: string;
}

export interface SynthFit extends FitRecord {
  truth: number;
  reading: number;
  /** predictions of the evaluation mixes */
  lab: Lab[];
}

export interface SynthJob extends JobRecord {
  kind: 'synthetic';
  /** the job's name in `Spec.cardJobs` */
  name: string;
  set: string;
  truthPhotons: number;
  predictPhotons: number;
  /** one thread, this runner: the fixed reference fit that scales the times to the dev box */
  referenceSeconds: number;
  /** by truth number: the truth's colours of the evaluation mixes */
  truthLab: Record<string, Lab[]>;
  fits: SynthFit[];
}

export interface PrusaFit extends FitRecord {
  /** dE00 of the split's test mixes, in the order of testIds */
  errors: number[];
}

export interface Split {
  /** fold (P1) or the filament left out (P2) */
  index: number;
  testIds: number[];
  fits: PrusaFit[];
}

export interface PrusaJob extends JobRecord {
  kind: 'prusa' | 'lofo';
  /** fold (P1) or part (P2) */
  job: number;
  predictPhotons: number;
  splits: Split[];
}

export const commitId = () => process.env.GITHUB_SHA ?? 'local';

/** Does a job's work. If it ends in an error, the record says why before the error goes on. */
export async function recording(
  name: string,
  record: SynthJob | PrusaJob,
  work: () => Promise<void>,
): Promise<void> {
  try {
    await work();
  } catch (error) {
    record.failure = String(error);
    writeRecord(name, record);
    throw error;
  }
}

/** Writes a job record to SIM_OUT; called after every fit so a stopped job leaves a record marked incomplete. */
export function writeRecord(name: string, record: SynthJob | PrusaJob): void {
  const out = process.env.SIM_OUT ?? '.';
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, `${name}.json`), JSON.stringify(record));
}

export function predictLab(
  m: Model,
  mixes: CardCell[],
  photons: number,
): Lab[] {
  const engine = engineModel(m);
  return mixes.map((mix) => {
    const o = engineObs(engine, mix.slots, mix.ratios);
    return linToLab(engineRgb(engine, o, photons, PREDICT_SEED).value);
  });
}

/** Colours of the truth by the kernel: card cells (`kind` 0) and evaluation mixes (1) have seeds of their own. */
export function truthLin(
  m: Model,
  mixes: CardCell[],
  photons: number,
  kind: 0 | 1,
): RGB[] {
  const engine = engineModel(m);
  return mixes.map((mix, i) => {
    const o = engineObs(engine, mix.slots, mix.ratios);
    return engineRgb(engine, o, photons, TRUTH_SEED + 10 * (1000 * kind + i))
      .value;
  });
}

/** The draw number of a set's truth: distinct for every set, so the cards are independent units. */
export const drawSeed = (set: string, truth: number) =>
  1000 * (SET_NAMES.indexOf(set) + 1) + truth;

/** Standard normal numbers of one reading of one card: three per cell. */
export const readingNoise = (set: string, truth: number, reading: number) =>
  normals(100000 * (SET_NAMES.indexOf(set) + 1) + 10 * truth + reading);

/** EVAL_MIXES mixes with a free filament that the card does not hold, evenly spaced in the recipe list. */
export function evalMixes(nFilaments: number, cells: CardCell[]): CardCell[] {
  const key = (slots: number[], ratios: number[]) =>
    `${slots.join()}:${ratios.map((r) => r.toFixed(3)).join()}`;
  const onCard = new Set(cells.map((c) => key(c.slots, c.ratios)));
  const all = planRecipes(nFilaments).specs.filter(
    (s) =>
      s.comps.length > 1 &&
      s.comps.some((c) => FREE.includes(c)) &&
      !onCard.has(key(s.comps, s.ratios)),
  );
  return Array.from({ length: EVAL_MIXES }, (_, i) => {
    const s = all[Math.floor((i * all.length) / EVAL_MIXES)];
    return { slots: s.comps, ratios: s.ratios };
  });
}

// ---- Prusa

export interface PrusaMix {
  /** filament indices, in the file's component order */
  slots: number[];
  ratios: number[];
  lab: Lab;
}

export interface PrusaSet {
  /** filament colours in the order of their first mix (the order of the Dec 16 runs) */
  hexes: string[];
  /** published TD (mm), undefined = none */
  tds: (number | undefined)[];
  mixes: PrusaMix[];
}

interface Row {
  hex: string;
  lab: { L: number; a: number; b: number };
  note?: string;
  combinations: { hex: string; ratio: number }[];
}

const PRUSA_DIR = new URL('../../../data/benchmark/prusa/', import.meta.url);

export function parsePrusa(
  text: string,
  tdByName: Record<string, number>,
): PrusaSet {
  const rows = text
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Row);
  const tdByHex = new Map<string, number>();
  for (const r of rows) {
    const name = prusaName(r.note ?? '');
    if (r.combinations.length < 2 && name in tdByName)
      tdByHex.set(r.hex.toLowerCase(), tdByName[name]);
  }
  const hexes: string[] = [];
  const slot = (hex: string) => {
    const h = hex.toLowerCase();
    if (!hexes.includes(h)) hexes.push(h);
    return hexes.indexOf(h);
  };
  const mixes = rows
    .filter((r) => r.combinations.length >= 2)
    .map((r) => ({
      slots: r.combinations.map((c) => slot(c.hex)),
      ratios: r.combinations.map((c) => c.ratio),
      lab: [r.lab.L, r.lab.a, r.lab.b] as Lab,
    }));
  return { hexes, tds: hexes.map((h) => tdByHex.get(h)), mixes };
}

/** The fitting set, by the key of the Dec 16 runs. Every other key is refused: this test never reads the holdout. */
export function readPrusaSet(key: string): PrusaSet {
  if (key !== 'prusa-fitting')
    throw new Error(
      `detfit test: '${key}' is refused; only 'prusa-fitting' is read, never the holdout`,
    );
  const read = (name: string) => readFileSync(new URL(name, PRUSA_DIR), 'utf8');
  const td = JSON.parse(read('filament-td.json')) as {
    td: Record<string, number>;
  };
  return parsePrusa(read('fitting-set.jsonl'), td.td);
}

/** Seeded uniform numbers (mulberry32). */
export function uniforms(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const combinationOf = (m: PrusaMix) =>
  [...new Set(m.slots)].sort((a, b) => a - b).join('+');

/**
 * Test mixes of each of the FOLDS folds: filament combinations in the order of their first mix, shuffled
 * (Fisher-Yates) and dealt in turn. A combination holding a filament found in no other combination is never tested.
 */
export function prusaFolds(set: PrusaSet): number[][] {
  const combinations = [...new Set(set.mixes.map(combinationOf))];
  const uses = new Map<string, number>();
  for (const c of combinations)
    for (const f of c.split('+')) uses.set(f, (uses.get(f) ?? 0) + 1);
  const dealt = combinations.filter((c) =>
    c.split('+').every((f) => (uses.get(f) as number) > 1),
  );
  const u = uniforms(FOLD_SEED);
  for (let i = dealt.length - 1; i > 0; i--) {
    const j = Math.floor(u() * (i + 1));
    [dealt[i], dealt[j]] = [dealt[j], dealt[i]];
  }
  return Array.from({ length: FOLDS }, (_, k) => {
    const held = new Set(dealt.filter((_, i) => i % FOLDS === k));
    return set.mixes.flatMap((m, i) => (held.has(combinationOf(m)) ? [i] : []));
  });
}

/** P2: the filaments of one part, and the test mixes of a left-out filament (every mix that holds it). */
export const lofoFilaments = (set: PrusaSet, part: number) =>
  set.hexes.map((_, f) => f).filter((f) => f % LOFO_PARTS === part);

export const lofoTest = (set: PrusaSet, filament: number) =>
  set.mixes.flatMap((m, i) => (m.slots.includes(filament) ? [i] : []));

// ---- rehearsal rows

const hexByte = (v: number) =>
  Math.round(Math.min(1, Math.max(0, v)) * 255)
    .toString(16)
    .padStart(2, '0');

/**
 * INVENTED rows in the shape of the fitting set (24 filaments, 58 combinations of which 14 of three, 121 mixes, one
 * filament in a single combination), for rehearsals and tests. No number here is measured or taken from Prusa.
 */
export function inventedPrusa(): PrusaSet {
  const u = uniforms(424242);
  const filaments = Array.from({ length: 24 }, (_, i) => {
    const rgb = [u(), u(), u()].map((v) => 0.08 + 0.84 * v);
    return {
      hex: `#${rgb.map(hexByte).join('')}`,
      name: `Invented ${i}`,
      lab: linToLab(rgb.map((v) => v ** 2.2) as RGB),
      lin: rgb.map((v) => v ** 2.2),
    };
  });
  const combos: number[][] = [[23, 0]];
  const seen = new Set<string>();
  const add = (c: number[]) => {
    const key = [...c].sort((a, b) => a - b).join();
    if (new Set(c).size < c.length || seen.has(key)) return;
    seen.add(key);
    combos.push(c);
  };
  for (let f = 1; f < 23; f++) add([f, f - 1]);
  const pick = () => Math.floor(u() * 23);
  while (combos.length < 44) add([pick(), pick()]);
  while (combos.length < 58) add([pick(), pick(), pick()]);
  const ratiosOf = (n: number, k: number) =>
    n === 3
      ? [0.5, 0.25, 0.25]
      : [
          [0.5, 0.5],
          [0.75, 0.25],
          [0.25, 0.75],
        ][k];
  // 121 mixes: one per combination, then further ratios of the pairs, and one more triple
  const recipes = combos.map((c) => ({ c, r: ratiosOf(c.length, 0) }));
  for (let k = 1; recipes.length < 120; k++)
    for (const c of combos.slice(0, 44))
      if (recipes.length < 120 && k < 3) recipes.push({ c, r: ratiosOf(2, k) });
  recipes.push({ c: combos[44], r: [0.25, 0.5, 0.25] });
  const pure = filaments.map((f) => ({
    hex: f.hex,
    note: f.name,
    lab: { L: f.lab[0], a: f.lab[1], b: f.lab[2] },
    combinations: [{ hex: f.hex, ratio: 1 }],
  }));
  const mixes = recipes.map(({ c, r }) => {
    const lin = [0, 1, 2].map(
      (ch) =>
        c.reduce((s, f, i) => s + r[i] * Math.sqrt(filaments[f].lin[ch]), 0) **
        2,
    );
    const lab = linToLab(lin.map((v) => v * (0.9 + 0.2 * u())) as RGB);
    return {
      hex: filaments[c[0]].hex,
      lab: { L: lab[0], a: lab[1], b: lab[2] },
      combinations: c.map((f, i) => ({ hex: filaments[f].hex, ratio: r[i] })),
    };
  });
  const td = Object.fromEntries(
    filaments.flatMap((f, i) => (i % 3 ? [[f.name, 0.4 + 0.25 * i]] : [])),
  );
  return parsePrusa(
    [...pure, ...mixes].map((r) => JSON.stringify(r)).join('\n'),
    td,
  );
}
