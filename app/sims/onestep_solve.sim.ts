// Step 2 of the one-step palette (project/research/onestep-palette-2026-12.md): gamut map candidates, p-median
// solver and medoid targets scored on seed set A (development only).
//
//   ONESTEP_MODE=dev     PI=<candidate>  score one gamut-map candidate (or PI=none, no map) on SET=A
//   ONESTEP_MODE=report  SIM_IN=<dir with step2-pi-*.json>  apply the pre-declared order, write the decision
//                        tables and step2-selection.json
//   ONESTEP_MODE=freeze  write step2-frozen-config.json from step2-selection.json (the chosen Π, settings,
//                        hashes of the table, the test sets and the code)
//   PI=frozen            dev mode with the Π of the frozen config; on SET=B (LOCKED_RUN=1) it first checks
//                        that the code files still have the frozen hashes
//
// Candidates (PI): hpminde-cam16-smgbd, hpminde-lab-smgbd, sclip-smgbd, hpminde-cam16-hull, hpminde-lab-hull,
// sclip-hull, none. SET=B is refused unless LOCKED_RUN=1 (the locked run is a later step).
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { deltaE00, type Lab } from '../src/lib/color';
import {
  SMGBD_HELD_OUT_TARGET,
  SMGBD_KS,
  buildBoundary,
  makeGamutMap,
  smgbdHeldOutError,
  type BoundaryKind,
  type GamutMethod,
  type GamutSpace,
} from '../src/lib/gamut';
import { rowMedoids } from '../src/lib/onestep/medoid';
import {
  chromaWeightedHueError,
  deltaHPrime00,
  maxConsecutiveJump,
  weightedMean,
  weightedQuantile,
} from '../src/lib/onestep/metrics';
import {
  assign,
  fasterPamSwaps,
  lazyGreedy,
  lowerBounds,
  solvePMedian,
  type PMedianInput,
} from '../src/lib/onestep/pmedian';
import {
  CLASS_IDS,
  CLASS_NAMES,
  generateSet,
  packedToLab,
  packedToLin,
  type SeedSetName,
} from '../src/lib/onestep/testset';
import {
  candidateRecipes,
  defaultTable,
  predictedLin,
} from '../src/lib/optimizer';

const OUT =
  process.env.SIM_OUT ?? join(process.cwd(), '../project/research/onestep');
const MODE = process.env.ONESTEP_MODE ?? 'dev';
const SET = (process.env.SET ?? 'A') as SeedSetName;
let PI = process.env.PI ?? 'none';
const FROZEN_FILE = join(
  process.cwd(),
  '../project/research/onestep/step2-frozen-config.json',
);
/** Files whose hashes the frozen config pins: a later change to the method has to re-freeze knowingly. */
const FROZEN_CODE = [
  'src/lib/gamut.ts',
  'src/lib/onestep/pmedian.ts',
  'src/lib/onestep/medoid.ts',
  'src/lib/onestep/metrics.ts',
];
const sha = (b: string | Buffer): string =>
  createHash('sha256').update(b).digest('hex');
const codeHashes = (): Record<string, string> =>
  Object.fromEntries(
    FROZEN_CODE.map((f) => [f, sha(readFileSync(join(process.cwd(), f)))]),
  );
if (PI === 'frozen') {
  const cfg = JSON.parse(readFileSync(FROZEN_FILE, 'utf8'));
  PI = cfg.pi.name;
  if ((process.env.SET ?? 'A') === 'B') {
    const now = codeHashes();
    for (const [f, h] of Object.entries(cfg.codeSha256))
      if (now[f] !== h) throw new Error(`frozen config: ${f} has changed`);
  }
}
const NS = [4, 8, 16, 24];
const LAMBDAS = [0.25, 0.5, 1, 2];
mkdirSync(OUT, { recursive: true });
const write = (name: string, data: string) =>
  writeFileSync(join(OUT, name), data);
const fix = (x: number, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : 'n/a');
const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;

export const CANDIDATES: Record<
  string,
  { space: GamutSpace; method: GamutMethod; kind: BoundaryKind }
> = {
  'hpminde-cam16-smgbd': {
    space: 'cam16ucs',
    method: 'hpminde',
    kind: 'smgbd',
  },
  'hpminde-lab-smgbd': { space: 'lab', method: 'hpminde', kind: 'smgbd' },
  'sclip-smgbd': { space: 'lab', method: 'sclip', kind: 'smgbd' },
  'hpminde-cam16-hull': { space: 'cam16ucs', method: 'hpminde', kind: 'hull' },
  'hpminde-lab-hull': { space: 'lab', method: 'hpminde', kind: 'hull' },
  'sclip-hull': { space: 'lab', method: 'sclip', kind: 'hull' },
};

const tableHash = createHash('sha256')
  .update(
    readFileSync(join(process.cwd(), 'tests/fixtures/historical/recipes.json')),
  )
  .digest('hex');

if (SET === 'B' && process.env.LOCKED_RUN !== '1')
  throw new Error(
    'seed set B is the locked test set: refused (set LOCKED_RUN=1 for the one final run)',
  );

/** K of the SMGBD: the smallest K whose held-out boundary error is at most 1.3 in every space used. */
export function chooseK(cands: Lab[]): {
  K: number | null;
  table: { K: number; lab: number; cam16ucs: number }[];
} {
  const table = SMGBD_KS.map((K) => ({
    K,
    lab: smgbdHeldOutError(cands, 'lab', K),
    cam16ucs: smgbdHeldOutError(cands, 'cam16ucs', K),
  }));
  const ok = table.find(
    (r) =>
      r.lab <= SMGBD_HELD_OUT_TARGET && r.cam16ucs <= SMGBD_HELD_OUT_TARGET,
  );
  return { K: ok ? ok.K : null, table };
}

it(`onestep step 2 ${MODE} ${PI} ${SET}`, () => {
  if (MODE === 'report') return report();
  if (MODE === 'freeze') return freeze();
  const t0 = Date.now();
  const cr = candidateRecipes();
  const cands = cr.map((c) => c.lab);
  const m = cands.length;
  const comps = cr.map((c) => c.recipe.slots.length);
  const pure = cr.flatMap((c, j) => (c.recipe.slots.length === 1 ? [j] : []));
  const linOf = cr.map((c) => predictedLin(c.recipe, 90));
  const kSel = chooseK(cands);
  if (kSel.K === null) throw new Error('no K reaches the held-out target');
  const K = kSel.K;
  const map =
    PI === 'none'
      ? (l: Lab) => l
      : (() => {
          const c = CANDIDATES[PI];
          return makeGamutMap(
            buildBoundary(cands, c.space, c.kind, K),
            c.method,
          );
        })();

  // neutral jump of the map: ΔE00 between the map of a neutral and of a near-neutral of every hue
  let jump = 0,
    jumpAt = '';
  for (let L = 0; L <= 100; L += 1)
    for (let h = 0; h < 360; h += 5) {
      const e = 1e-3;
      const a = map([L, 0, 0]),
        b = map([
          L,
          e * Math.cos((h * Math.PI) / 180),
          e * Math.sin((h * Math.PI) / 180),
        ]);
      const dj = deltaE00(a, b);
      if (dj > jump) {
        jump = dj;
        jumpAt = `L ${L} hue ${h}`;
      }
    }

  const cases = generateSet(SET);
  const rows: Record<string, unknown>[] = [];
  const maps: Record<string, unknown>[] = [];
  const medoids: Record<string, unknown>[] = [];
  const lambdaRows: Record<string, unknown>[] = [];
  for (const c of cases) {
    const n = c.colors.length;
    const labs = c.colors.map((x) => packedToLab(x.packed));
    const lins = c.colors.map((x) => packedToLin(x.packed));
    const W = c.colors.reduce((s, x) => s + x.w, 0);
    const w = Float64Array.from(c.colors, (x) => x.w / W);
    const pi = labs.map((l) => map(l));
    const mapDe = pi.map((p, i) => deltaE00(labs[i], p));
    const entry: Record<string, unknown> = {
      caseId: c.id,
      cls: c.cls,
      mapMean: weightedMean(mapDe, w),
      mapP95: weightedQuantile(mapDe, w, 0.95),
      moved: weightedMean(
        mapDe.map((x) => (x > 1e-6 ? 1 : 0)),
        w,
      ),
    };
    if (c.ordered) {
      entry.piRamp = maxConsecutiveJump(pi);
      entry.inRamp = maxConsecutiveJump(labs);
    }
    maps.push(entry);
    // distance matrix, facility-major
    const d = new Float32Array(n * m);
    for (let j = 0; j < m; j++)
      for (let i = 0; i < n; i++) d[j * n + i] = deltaE00(pi[i], cands[j]);
    const freeInp: PMedianInput = { n, m, d, w, open: pure };
    const allInp: PMedianInput = { n, m, d, w };
    const greedyFree = lazyGreedy(freeInp, Math.max(...NS)).order;
    const greedyAll = lazyGreedy(allInp, Math.max(...NS)).order;
    const score = (variant: 'free' | 'all', N: number, free: number[]) => {
      const inp = variant === 'free' ? freeInp : allInp;
      const a = assign(inp, free);
      const out = Array.from(a, (j) => cands[j]);
      const de = labs.map((l, i) => deltaE00(l, out[i]));
      const q = pi.map((p, i) => deltaE00(p, out[i]));
      const lb = lowerBounds(inp, free, N);
      const cost = weightedMean(q, w);
      const usedSet = new Set(a);
      const r: Record<string, unknown> = {
        caseId: c.id,
        cls: c.cls,
        variant,
        N,
        meanDe: weightedMean(de, w),
        p95De: weightedQuantile(de, w, 0.95),
        quantMean: cost,
        dH: weightedMean(
          labs.map((l, i) => Math.abs(deltaHPrime00(l, out[i]))),
          w,
        ),
        hueErrDeg: chromaWeightedHueError(
          lins,
          Array.from(a, (j) => linOf[j]),
          w,
        ),
        usedMixed: [...usedSet].filter((j) => comps[j] > 1).length,
        gapOnline: cost > 0 ? (cost - lb.online) / cost : 0,
        gapFloor: cost - lb.floor,
      };
      if (c.ordered) r.rampOut = maxConsecutiveJump(out);
      rows.push(r);
      return a;
    };
    for (const N of NS) {
      const gFree = fasterPamSwaps(freeInp, greedyFree.slice(0, N));
      const gAll = fasterPamSwaps(allInp, greedyAll.slice(0, N));
      const aFree = score('free', N, gFree.free);
      score('all', N, gAll.free);
      rows.push({
        caseId: c.id,
        cls: c.cls,
        variant: 'greedy-only',
        N,
        quantMean: weightedMean(
          pi.map((p, i) =>
            deltaE00(p, cands[assign(freeInp, greedyFree.slice(0, N))[i]]),
          ),
          w,
        ),
        swapQuantMean: weightedMean(
          pi.map((p, i) => deltaE00(p, cands[aFree[i]])),
          w,
        ),
        swaps: gFree.swaps,
      });
      if (N === 8) {
        const med = rowMedoids(labs, w, Array.from(aFree));
        let toMed = 0,
          medToRecipe = 0;
        for (const [j, r] of med) {
          const members = [...aFree].flatMap((x, i) => (x === j ? [i] : []));
          const rw = members.reduce((s, i) => s + w[i], 0);
          toMed += r.meanDe * rw;
          medToRecipe += rw * deltaE00(labs[r.index], cands[j]);
        }
        medoids.push({
          caseId: c.id,
          cls: c.cls,
          N,
          toMedoid: toMed,
          medoidToRecipe: medToRecipe,
        });
      }
    }
    // lambda sweep at N = 16 (information only: no pre-declared criterion chooses lambda)
    for (const lam of LAMBDAS) {
      const inp: PMedianInput = {
        ...freeInp,
        cost: Float64Array.from(comps, (k) => (k > 1 ? lam * k : 0)),
      };
      const s = solvePMedian(inp, 16);
      const a = assign(inp, s.free);
      lambdaRows.push({
        caseId: c.id,
        cls: c.cls,
        lambda: lam,
        meanDe: weightedMean(
          labs.map((l, i) => deltaE00(l, cands[a[i]])),
          w,
        ),
        distinctMixed: new Set([...a].filter((j) => comps[j] > 1)).size,
        components: weightedMean(
          Array.from(a, (j) => comps[j]),
          w,
        ),
      });
    }
  }
  write(
    `step2-pi-${PI}-${SET}.json`,
    JSON.stringify(
      {
        pi: PI,
        set: SET,
        tableSha256: tableHash,
        tableVersion: defaultTable.version.trim(),
        candidates: m,
        pureFacilities: pure.length,
        K,
        kTable: kSel.table,
        neutralJump: { bound: jump, at: jumpAt },
        seconds: (Date.now() - t0) / 1000,
        maps,
        rows,
        medoids,
        lambdaRows,
      },
      null,
      1,
    ),
  );
});

// ---- report: the pre-declared order and the decision tables -----------------------------------------------

interface PiFile {
  pi: string;
  set: string;
  K: number;
  kTable: { K: number; lab: number; cam16ucs: number }[];
  neutralJump: { bound: number; at: string };
  seconds: number;
  pureFacilities: number;
  candidates: number;
  maps: Record<string, number>[];
  rows: Record<string, number | string>[];
  medoids: Record<string, number>[];
  lambdaRows: Record<string, number>[];
}

function report(): void {
  const dir = process.env.SIM_IN ?? OUT;
  const files: PiFile[] = readdirSync(dir)
    .filter((f) => /^step2-pi-.*-A\.json$/.test(f))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
  const names = Object.keys(CANDIDATES);
  const by = (n: string) => files.find((f) => f.pi === n)!;
  const none = files.find((f) => f.pi === 'none');
  const rowsOf = (f: PiFile, variant: string, cls: number, N: number) =>
    f.rows.filter((r) => r.variant === variant && r.cls === cls && r.N === N);
  const cell = (
    f: PiFile,
    key: string,
    variant: string,
    cls: number,
    N: number,
  ) => mean(rowsOf(f, variant, cls, N).map((r) => r[key] as number));
  const lines: string[] = [
    '# Step 2 on seed set A (development): gamut map candidates, p-median solver',
    '',
    `Table sha256 ${tableHash}. 48 cases; each cell is the mean over the cases of a class; ΔE00 to the original colour, area-weighted. Solver: lazy greedy then FasterPAM swaps, lambda 0. "free" = pure filaments are always-open free facilities and N counts the free mixed recipes (the design); "all" = no free facilities, N counts every palette entry (comparable with B0's N). The error is mapping (ΔE00(t, Π(t))) plus quantisation (ΔE00(Π(t), print)); they are shown separately below.`,
    '',
  ];
  // K table
  const k = files[0];
  lines.push(
    '## SMGBD segments K (candidates only, no target colours)',
    '',
    `Held-out P95 boundary error (fixed 20% split) in ΔE00; the chosen K is the smallest with both at most 1.3: **${k.K}**.`,
    '',
    '| K | CIELAB | CAM16-UCS |',
    '|---|---|---|',
    ...k.kTable.map((r) => `| ${r.K} | ${fix(r.lab)} | ${fix(r.cam16ucs)} |`),
    '',
  );
  // selection criteria
  const crit = names.map((n) => {
    const f = by(n);
    const ramp = mean(
      f.maps.filter((x) => x.piRamp !== undefined).map((x) => x.piRamp),
    );
    const classMeans = (N: number) =>
      mean(CLASS_IDS.map((c) => cell(f, 'meanDe', 'free', c, N)));
    const c2 = mean(NS.map(classMeans));
    const hue = mean(NS.map((N) => cell(f, 'hueErrDeg', 'free', 2, N)));
    return { n, ramp, c2, hue };
  });
  let rest = crit.slice();
  const steps: string[] = [];
  const keys = ['ramp', 'c2', 'hue'] as const;
  const labels = {
    ramp: 'ramp continuity (class 4, largest ΔE00 jump of Π(t))',
    c2: 'mean ΔE00 to the original over all classes (mean over N = 4, 8, 16, 24 of the class means)',
    hue: 'class 2 chroma-weighted CAM16 hue error (degrees, mean over N)',
  };
  for (const key of keys) {
    const lo = Math.min(...rest.map((r) => r[key]));
    rest = rest.filter((r) => r[key] <= lo + 0.01);
    steps.push(
      `${labels[key]}: best ${fix(lo, 3)}; remaining ${rest.map((r) => r.n).join(', ')}`,
    );
  }
  const tie = rest.length > 1;
  lines.push(
    '## Pre-declared order (lexicographic; a difference of 0.01 or less is a tie)',
    '',
    '| candidate | ramp jump of Π(t) (class 4) | mean ΔE00 all classes | class 2 hue error (deg) | neutral jump ΔE00 |',
    '|---|---|---|---|---|',
    ...crit.map(
      (r) =>
        `| ${r.n} | ${fix(r.ramp, 3)} | ${fix(r.c2, 3)} | ${fix(r.hue, 2)} | ${fix(by(r.n).neutralJump.bound)} (${by(r.n).neutralJump.at}) |`,
    ),
    '',
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    '',
    tie
      ? `**TIE after the third criterion: ${rest.map((r) => r.n).join(', ')}. Not broken here.**`
      : `**Chosen Π: ${rest[0].n}**`,
    '',
  );
  // error vs N tables
  for (const variant of ['free', 'all']) {
    lines.push(
      `## Mean ΔE00 to the original against N (${variant})`,
      '',
      '| class | N | ' +
        [...names, 'none (B1)'].join(' | ') +
        ' | B0 pen 1 | B0 pen 0 |',
      '|---|---|' + [...names, 'none'].map(() => '---').join('|') + '|---|---|',
    );
    const b0 = JSON.parse(
      readFileSync(join(dir, 'b0-seedA.json'), 'utf8'),
    ).rows as Record<string, number>[];
    for (const cls of CLASS_IDS)
      for (const N of NS) {
        const cells = [...names, 'none'].map((n) => {
          const f = n === 'none' ? none : by(n);
          return f ? fix(cell(f, 'meanDe', variant, cls, N)) : 'n/a';
        });
        const b = (p: number) =>
          fix(
            mean(
              b0
                .filter((r) => r.cls === cls && r.N === N && r.penalty === p)
                .map((r) => r.meanDe),
            ),
          );
        lines.push(
          `| ${cls} ${CLASS_NAMES[cls]} | ${N} | ${cells.join(' | ')} | ${b(1)} | ${b(0)} |`,
        );
      }
    lines.push('');
  }
  // mapping vs quantisation
  lines.push(
    '## Mapping error and quantisation error (free, N = 16)',
    '',
    "map = ΔE00(t, Π(t)); quant = ΔE00(Π(t), print); P95 of the total; ΔH = |ΔH'00| to the original; gap = (quant - online lower bound) / quant, mean over cases.",
    '',
    '| class | candidate | map | quant | total | P95 | ΔH | hue deg | gap | used mixed |',
    '|---|---|---|---|---|---|---|---|---|---|',
  );
  for (const cls of CLASS_IDS)
    for (const n of [...names, 'none']) {
      const f = n === 'none' ? none : by(n);
      if (!f) continue;
      const mm = mean(
        f.maps.filter((x) => x.cls === cls).map((x) => x.mapMean),
      );
      lines.push(
        `| ${cls} | ${n} | ${fix(mm)} | ${fix(cell(f, 'quantMean', 'free', cls, 16))} | ${fix(cell(f, 'meanDe', 'free', cls, 16))} | ${fix(cell(f, 'p95De', 'free', cls, 16))} | ${fix(cell(f, 'dH', 'free', cls, 16))} | ${fix(cell(f, 'hueErrDeg', 'free', cls, 16), 1)} | ${fix(cell(f, 'gapOnline', 'free', cls, 16), 3)} | ${fix(cell(f, 'usedMixed', 'free', cls, 16), 1)} |`,
      );
    }
  lines.push('');
  // swaps
  lines.push(
    '## Swaps against greedy alone (free; quantisation term, mean over all cases)',
    '',
    '| candidate | N | greedy | greedy + swaps |',
    '|---|---|---|---|',
  );
  for (const n of names)
    for (const N of NS) {
      const f = by(n);
      const g = f.rows.filter((r) => r.variant === 'greedy-only' && r.N === N);
      lines.push(
        `| ${n} | ${N} | ${fix(mean(g.map((r) => r.quantMean as number)))} | ${fix(mean(g.map((r) => r.swapQuantMean as number)))} |`,
      );
    }
  lines.push('');
  lines.push(
    '## Medoid targets (N = 8, free; mean over cases of a class)',
    '',
    "toMedoid = area-weighted mean ΔE00 of the rows' members to their medoid; medoidToRecipe = ΔE00 from the medoid to the recipe's print.",
    '',
    '| class | candidate | toMedoid | medoidToRecipe |',
    '|---|---|---|---|',
  );
  for (const cls of CLASS_IDS)
    for (const n of names) {
      const md = by(n).medoids.filter((x) => x.cls === cls);
      lines.push(
        `| ${cls} | ${n} | ${fix(mean(md.map((x) => x.toMedoid)))} | ${fix(mean(md.map((x) => x.medoidToRecipe)))} |`,
      );
    }
  lines.push('');
  lines.push(
    '## Per-component cost lambda (information only; lambda is not chosen by the pre-declared order)',
    '',
    'Cost lambda · components of a mixed recipe (in mean-ΔE00 units), N = 16, free; chosen Π candidates; mean over all cases.',
    '',
    '| candidate | lambda | mean ΔE00 | distinct mixed | mean components |',
    '|---|---|---|---|---|',
  );
  for (const n of names)
    for (const lam of LAMBDAS) {
      const r = by(n).lambdaRows.filter((x) => x.lambda === lam);
      lines.push(
        `| ${n} | ${lam} | ${fix(mean(r.map((x) => x.meanDe)))} | ${fix(mean(r.map((x) => x.distinctMixed)), 1)} | ${fix(mean(r.map((x) => x.components)))} |`,
      );
    }
  lines.push('');
  lines.push(
    `Runtimes (s, whole seed A, 48 cases, dev box or runner): ${files.map((f) => `${f.pi} ${fix(f.seconds, 0)}`).join(', ')}.`,
    '',
  );
  write('step2-seedA-tables.md', lines.join('\n'));
  write(
    'step2-selection.json',
    JSON.stringify(
      {
        criteria: crit,
        steps,
        tie,
        chosen: tie ? null : rest[0].n,
        tied: tie ? rest.map((r) => r.n) : [],
        K: k.K,
      },
      null,
      1,
    ),
  );
}

// ---- freeze: the single locked run on seed set B is fixed in advance ---------------------------------------

/** Canonical JSON (sorted keys) for hashing. */
function canonical(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(canonical).join(',')}]`;
  if (x && typeof x === 'object')
    return `{${Object.entries(x as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(',')}}`;
  return JSON.stringify(x);
}

function freeze(): void {
  const dir = process.env.SIM_IN ?? OUT;
  const sel = JSON.parse(
    readFileSync(join(dir, 'step2-selection.json'), 'utf8'),
  );
  // CHOSEN overrides the pre-declared order (owner decision, recorded in the config as a revision)
  const chosen: string | null = process.env.CHOSEN ?? sel.chosen;
  if (!chosen) throw new Error('no chosen candidate (tie): not frozen');
  const manifest = JSON.parse(readFileSync(join(OUT, 'manifest.json'), 'utf8'));
  const c = CANDIDATES[chosen];
  const body = {
    version: process.env.CHOSEN ? 2 : 1,
    revision: process.env.CHOSEN
      ? 'Dec 13 2026, after seeing seed A results: the owner chose hpminde-cam16-hull over the pre-declared order pick sclip-hull (hue preference; ramp gap 0.165). First freeze configSha256 ceb205c3edcaede20771b50e13ae926386cdbf2aa46348613d0b58d1e77c1ce4.'
      : undefined,
    frozenOn: 'seed set A only; seed set B has not been scored or looked at',
    note: 'project/research/onestep/step2-seedA.md',
    pi: {
      name: chosen,
      space: c.space,
      method: c.method,
      boundary: c.kind,
      smgbdK: sel.K,
      boundaryPoints:
        'effLab90 predictions of the feasible recipes of the shipped table (candidateRecipes())',
      neutralRule:
        'zero chroma in the space: along the lightness axis, clamped to the gamut axis interval',
      focalPoint:
        'SCLIP focal point and SMGBD centre: axis point at the mean lightness of the predictions',
      selectionOrder: sel.steps,
    },
    solver: {
      clients: 'unique model colours with area weights, after Π',
      facilities:
        'feasible recipes of the shipped table, predicted at walls (effLab90)',
      distance: 'ΔE00(Π(t), predicted print colour)',
      alwaysOpenFree: 'pure filaments (single-slot recipes)',
      greedy: 'lazy greedy (Minoux)',
      swaps: 'FasterPAM-style eager swaps from the greedy prefix of size N',
      lambda: 0,
      lambdaNote:
        'the per-component cost is opt-in (slider); no pre-declared criterion chooses a value',
      N: NS,
      variants: [
        'free (N counts free mixed recipes; primary)',
        'all (N counts every palette entry)',
      ],
      rowTarget: 'weighted ΔE00 medoid of the original member colours',
    },
    metrics:
      "area-weighted mean and P95 ΔE00 to the original t, split into mapping ΔE00(t, Π(t)) and quantisation ΔE00(Π(t), print); ΔH'00; chroma-weighted CAM16 hue error; ramp continuity; online lower-bound gap",
    sets: {
      A: manifest.hashes.A,
      B: manifest.hashes.B,
      generatorVersion: manifest.generatorVersion,
    },
    tableSha256: tableHash,
    codeSha256: codeHashes(),
    seedATablesSha256: sha(readFileSync(join(dir, 'step2-seedA-tables.md'))),
  };
  write(
    'step2-frozen-config.json',
    JSON.stringify({ ...body, configSha256: sha(canonical(body)) }, null, 1),
  );
}
