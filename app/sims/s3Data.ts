// S3 data access: the Prusa FITTING set only (pre-declaration: project/research/s3-prior-prereg-2026-12-16.md).
// Every file read goes through the injected reader and is checked against ALLOWED, so a read-stub test can prove
// that no other file (holdout, check print, model test print, TK prints, the Dec 13 card, sealed data) is touched.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Reader = (path: string) => string;

/** the only two files S3 reads, relative to the repository root */
export const ALLOWED = [
  'data/benchmark/prusa/fitting-set.jsonl',
  'data/benchmark/prusa/filament-td.json',
] as const;

export const repoRoot = (): string =>
  join(dirname(fileURLToPath(import.meta.url)), '../..');

export const fsReader: Reader = (p) => readFileSync(p, 'utf8');

export interface Material {
  index: number;
  /** palette number of the note ("1 - ...") */
  palette: string;
  /** note without its palette prefix, e.g. "Prusament PLA Jet Black" */
  name: string;
  /** product key: the TD table key, or the name when the product has no TD */
  product: string;
  hex: string;
  /** published TD (mm), absent for the products the table does not list */
  td?: number;
}
export interface Row {
  /** material indices, ascending, and their ratios */
  materials: number[];
  ratios: number[];
  lab: [number, number, number];
  palette: string;
}
export interface S3Data {
  materials: Material[];
  /** one row per solo, in material order */
  solos: Row[];
  mixes: Row[];
}

interface Raw {
  hex: string;
  lab: { L: number; a: number; b: number };
  note?: string;
  combinations: { hex: string; ratio: number }[];
}

/** the TD table key of a note (as in s1_fixtures.ts and data/benchmark/prusa/filament-td.json) */
export function productKey(note: string): string {
  let n = note.replace(/^\d+\s*-\s*/, '').trim();
  if (n.startsWith('Prusament') || n.startsWith('PLA'))
    n = n.replace('Prusament PLA ', '').replace('PLA ', '');
  return n;
}

export function loadS3Data(
  read: Reader = fsReader,
  root: string = repoRoot(),
): S3Data {
  const rows = read(join(root, ALLOWED[0]))
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Raw);
  const td = (
    JSON.parse(read(join(root, ALLOWED[1]))) as { td: Record<string, number> }
  ).td;
  const materials: Material[] = [];
  const index = new Map<string, number>();
  for (const r of rows) {
    if (r.combinations.length !== 1 || !r.note) continue;
    const key = productKey(r.note);
    index.set(r.hex.toLowerCase(), materials.length);
    materials.push({
      index: materials.length,
      palette: r.note.split(' - ')[0],
      name: r.note.replace(/^\d+\s*-\s*/, '').trim(),
      product: key,
      hex: r.hex.toLowerCase(),
      ...(key in td ? { td: td[key] } : {}),
    });
  }
  const mk = (r: Raw): Row => {
    const parts = r.combinations
      .map((c) => ({ i: index.get(c.hex.toLowerCase()), r: c.ratio }))
      .sort((a, b) => a.i! - b.i!);
    return {
      materials: parts.map((p) => p.i!),
      ratios: parts.map((p) => p.r),
      lab: [r.lab.L, r.lab.a, r.lab.b],
      palette: materials[parts[0].i!].palette,
    };
  };
  const solos = rows.filter((r) => r.combinations.length === 1).map(mk);
  const mixes = rows.filter((r) => r.combinations.length > 1).map(mk);
  return { materials, solos, mixes };
}

/**
 * Training rows of the leave-one-material-out fold of `m`: every mix containing m is removed, and so are the solos of
 * m and of every material whose mixes all contained m (an orphan has nothing to fit). Returns the rows and the
 * fitted materials.
 */
export function foldRows(
  d: S3Data,
  m: number,
): { rows: Row[]; free: number[]; orphans: number[] } {
  const mixes = d.mixes.filter((r) => !r.materials.includes(m));
  const used = new Set(mixes.flatMap((r) => r.materials));
  const free = d.materials.map((x) => x.index).filter((i) => used.has(i));
  const orphans = d.materials
    .map((x) => x.index)
    .filter((i) => i !== m && !used.has(i));
  const solos = d.solos.filter((r) => used.has(r.materials[0]));
  return { rows: [...solos, ...mixes], free, orphans };
}

/** Declared constants of S3 (the pre-declaration section 2); their canonical JSON is hashed into the result. */
export const S3_CONFIG = {
  step: 'S3',
  fit: {
    search: 'lm',
    lmRounds: 3,
    lmIters: 4,
    photons:
      'planned (fitTarget of the observations per filament, as fitAll does by default)',
    invertIters: 14,
    angle: 90,
    start:
      'production estimate modelFromSet (engine kernel, BAKE_TARGET) with TD where published',
    laplace:
      'J of the dE00-scaled Lab residuals in ln mu_t, forward step 0.1, common random numbers; scale rss / nu',
  },
  seeds: {
    full: [20261216, 20261317, 20261418],
    fold: 20261216,
    startCheck: 20261216,
  },
  bootstrap: { B: 10000, seed: 2026121801, level: 0.95 },
  estimates: { E1: 'muPrior(hex, no TD)', E2: 'muPrior(hex, published TD)' },
} as const;
