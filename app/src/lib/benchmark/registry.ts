// Registry of the physical pieces behind the production scorecard (data/benchmark/production/pieces.json;
// project/research/stage1-plan-2026-12-15.md, section 1 and 3.7). Pure functions: no file access here, the
// caller passes parsed JSON or a read function. Predictor-free: imports nothing from the light model.

export const SCHEMA = 'pieces-v1';
export const ROUTES = ['end-to-end', 'component'] as const;
export const CUSTODY = ['repo-lfs', 'owner', 'sealed'] as const;
export const ELIGIBILITY = [
  'fit',
  'development',
  'validation',
  'confirmation',
  'reference',
] as const;

export interface MissingEntry {
  /** dotted path with [i] or [*]: `materials[*].sku` */
  path: string;
  reason: string;
}

export interface Photo {
  name?: string;
  id?: string;
  storedSha256: string | null;
  originalSha256: string | null;
  custody: (typeof CUSTODY)[number];
  [k: string]: unknown;
}

export interface Region {
  regionId: string;
  kind: 'cell' | 'refK' | 'refW';
  surface: 'wall' | 'top' | 'slope' | 'transparent';
  angleDeg: number;
  recipeIntended: { comps: number[]; ratios: number[] };
  recipeSliced: unknown | null;
  slicedSource: string | null;
  assignedRefs: { k: string; w: string } | null;
  eligibility: { estimate: string; calibrated: string };
}

export interface Piece {
  pieceId: string;
  route: (typeof ROUTES)[number];
  design: {
    file: string;
    sha256: string;
    layoutFile?: string;
    layoutSha256?: string;
    generatorCommit?: string;
  } | null;
  printer: unknown | null;
  materials: unknown[] | null;
  orientation: string | null;
  backing: unknown | null;
  regions: Region[] | null;
  photos: Photo[];
  cost: unknown | null;
  honesty: { status: string | null; usedFor: string[]; source: string | null };
  missing: MissingEntry[];
  [k: string]: unknown;
}

export interface Registry {
  schema: string;
  note: string;
  pieces: Piece[];
}

/** Paths that must never be read, listed or hashed by the benchmark (sealed data, the Palette raw set). */
export const SEALED_PATH = /sealed|palette/i;

export class SealedAccessError extends Error {}

/** Throw when `path` names sealed data. */
export function assertNotSealed(path: string): void {
  if (SEALED_PATH.test(path))
    throw new SealedAccessError(`refusing to read a sealed path: ${path}`);
}

/**
 * Wrap a file-read function (e.g. fs.readFileSync) so that it throws on a sealed path. The benchmark reads
 * through this wrapper only.
 */
export function guardedRead<A extends [string, ...unknown[]], R>(
  read: (...a: A) => R,
): (...a: A) => R {
  return (...a: A): R => {
    assertNotSealed(String(a[0]));
    return read(...a);
  };
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Every path whose value is null, as `a.b[2].c` (the `missing` list itself is skipped). */
export function nullPaths(v: unknown, prefix = ''): string[] {
  if (v === null) return [prefix];
  if (Array.isArray(v))
    return v.flatMap((x, i) => nullPaths(x, `${prefix}[${i}]`));
  if (isObj(v))
    return Object.entries(v).flatMap(([k, x]) =>
      prefix === '' && k === 'missing'
        ? []
        : nullPaths(x, prefix ? `${prefix}.${k}` : k),
    );
  return [];
}

/** Does the `[*]`-pattern match the concrete path? */
export function pathMatches(pattern: string, path: string): boolean {
  const re = new RegExp(
    `^${pattern
      .split('[*]')
      .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('\\[\\d+\\]')}$`,
  );
  return re.test(path);
}

/** Problems found in a registry (empty list: valid). */
export function validateRegistry(reg: unknown): string[] {
  const errs: string[] = [];
  if (!isObj(reg) || reg.schema !== SCHEMA) return [`schema is not ${SCHEMA}`];
  const pieces = reg.pieces;
  if (!Array.isArray(pieces)) return ['pieces is not a list'];
  const ids = new Set<string>();
  for (const p of pieces as Piece[]) {
    const id = String(p.pieceId);
    const at = (m: string) => errs.push(`${id}: ${m}`);
    if (!p.pieceId) at('no pieceId');
    if (ids.has(id)) at('duplicate pieceId');
    ids.add(id);
    if (!(ROUTES as readonly string[]).includes(p.route)) at('bad route');
    if (!Array.isArray(p.missing)) {
      at('missing is not a list');
      continue;
    }
    for (const k of [
      'design',
      'printer',
      'materials',
      'orientation',
      'backing',
      'regions',
      'photos',
      'cost',
      'honesty',
    ])
      if (!(k in p)) at(`no field ${k}`);
    for (const e of p.missing)
      if (!e.path || !e.reason) at(`missing entry without path or reason`);
    const nulls = nullPaths(p);
    for (const n of nulls)
      if (!p.missing.some((e) => pathMatches(e.path, n)))
        at(`${n} is null but not listed in missing`);
    for (const e of p.missing)
      if (!nulls.some((n) => pathMatches(e.path, n)))
        at(`missing lists ${e.path} but no such value is null`);
    for (const ph of p.photos ?? []) {
      if (!(CUSTODY as readonly string[]).includes(ph.custody))
        at('bad custody');
      if (ph.custody === 'sealed' && ('name' in ph || 'path' in ph))
        at('a sealed photo carries a name or path');
    }
    const rid = new Set<string>();
    for (const r of p.regions ?? []) {
      if (rid.has(r.regionId)) at(`duplicate region ${r.regionId}`);
      rid.add(r.regionId);
      if (r.recipeIntended.comps.length !== r.recipeIntended.ratios.length)
        at(`${r.regionId}: comps and ratios differ in length`);
      for (const e of [r.eligibility.estimate, r.eligibility.calibrated])
        if (!(ELIGIBILITY as readonly string[]).includes(e))
          at(`${r.regionId}: bad eligibility ${e}`);
    }
    for (const r of p.regions ?? [])
      for (const ref of r.assignedRefs
        ? [r.assignedRefs.k, r.assignedRefs.w]
        : [])
        if (!rid.has(ref)) at(`${r.regionId}: unknown reference ${ref}`);
  }
  return errs;
}

/** Every file path the registry names (never a sealed piece: those carry no path). */
export function registryPaths(reg: Registry): string[] {
  const out: string[] = [];
  for (const p of reg.pieces) {
    if (p.design) {
      out.push(p.design.file);
      if (p.design.layoutFile) out.push(p.design.layoutFile);
    }
    for (const ph of p.photos)
      if (ph.custody === 'repo-lfs' && ph.name)
        out.push(`data/photos/${ph.name}`);
  }
  return out;
}

/**
 * Parse and validate; throw on problems. A piece with a sealed photo cannot be opened here: sealed data is
 * released only by a stage-5 protocol manifest, which stage 1 does not implement.
 */
export function loadRegistry(text: string): Registry {
  const reg = JSON.parse(text) as Registry;
  const errs = validateRegistry(reg);
  if (errs.length) throw new Error(`pieces.json invalid:\n${errs.join('\n')}`);
  for (const p of reg.pieces)
    if (p.photos.some((ph) => ph.custody === 'sealed'))
      throw new SealedAccessError(`${p.pieceId} has sealed data`);
  for (const path of registryPaths(reg)) assertNotSealed(path);
  return reg;
}
