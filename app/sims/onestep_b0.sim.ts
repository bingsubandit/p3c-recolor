// Step 1 of the one-step palette (project/research/onestep-palette-2026-12.md): manifest of the pre-registered
// test sets, B0 baseline scores and diagnostics on seed set A.
//
//   ONESTEP_MODE=manifest  write manifest.json (hashes of sets A and B; nothing is scored)
//   ONESTEP_MODE=b0        score B0 on SET=A (B0 = today's reducePalette + optimizeColor, penalty 1 and 0)
//   ONESTEP_MODE=diag      hull excess, unique colours, neutral-jump bound on SET=A
//
// SET=B is refused unless LOCKED_RUN=1: seed set B is the locked test set and is scored once, at the end.
// Output goes to SIM_OUT (default project/research/onestep/).
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { scoreB0, type B0Metrics } from '../src/lib/onestep/b0';
import {
  buildHull,
  caseGeometry,
  hullExcess,
  neutralJumpBound,
  uniqueColours,
} from '../src/lib/onestep/diagnostics';
import {
  CLASS_IDS,
  CLASS_NAMES,
  REPEAT_NOISE_DE00,
  buildManifest,
  generateSet,
  type SeedSetName,
} from '../src/lib/onestep/testset';
import { candidateRecipes, defaultTable } from '../src/lib/optimizer';

const OUT =
  process.env.SIM_OUT ?? join(process.cwd(), '../project/research/onestep');
const MODE = process.env.ONESTEP_MODE ?? 'b0';
const SET = (process.env.SET ?? 'A') as SeedSetName;
const NS = [4, 8, 16, 24];
const PENALTIES = [1, 0];
mkdirSync(OUT, { recursive: true });
const write = (name: string, data: string) =>
  writeFileSync(join(OUT, name), data);
const fix = (x: number, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : 'n/a');
const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;

const tableHash = createHash('sha256')
  .update(
    readFileSync(join(process.cwd(), 'tests/fixtures/historical/recipes.json')),
  )
  .digest('hex');

if (SET === 'B' && MODE !== 'manifest' && process.env.LOCKED_RUN !== '1')
  throw new Error(
    'seed set B is the locked test set: refused (set LOCKED_RUN=1 for the one final run)',
  );

it(`onestep ${MODE} ${SET}`, () => {
  const cands = candidateRecipes().map((c) => c.lab);
  if (MODE === 'manifest') {
    write(
      'manifest.json',
      JSON.stringify(
        {
          ...buildManifest(),
          tables: {
            shippedRecipesJson: {
              version: defaultTable.version.trim(),
              sha256: tableHash,
            },
          },
        },
        null,
        1,
      ),
    );
    return;
  }
  const cases = generateSet(SET);
  const hull = buildHull(cands);
  const geos = cases.map((c) => caseGeometry(c, cands, hull));
  if (MODE === 'diag') {
    const neutral = neutralJumpBound(hull);
    const perClass = CLASS_IDS.map((cls) => {
      const idx = cases.flatMap((c, i) => (c.cls === cls ? [i] : []));
      const ex = idx.map((i) => hullExcess(geos[i]));
      const ok = ex.filter((e) => e.insideShare > 0);
      return {
        cls,
        name: CLASS_NAMES[cls],
        uniqueColours: idx.map((i) => uniqueColours(cases[i])),
        insideShareMean: mean(ex.map((e) => e.insideShare)),
        excessMean: ok.length ? mean(ok.map((e) => e.mean)) : null,
        excessP95: ok.length ? mean(ok.map((e) => e.p95)) : null,
        excessMax: ok.length ? Math.max(...ok.map((e) => e.max)) : null,
        reachableShare: mean(idx.map((i) => share(geos[i]))),
        reachFloorMean: mean(idx.map((i) => mean_w(geos[i].reach, geos[i].w))),
      };
    });
    write(
      `diag-seed${SET}.json`,
      JSON.stringify(
        {
          set: SET,
          candidates: cands.length,
          tableSha256: tableHash,
          neutral,
          perClass,
        },
        null,
        1,
      ),
    );
    return;
  }
  const rows: B0Metrics[] = [];
  cases.forEach((c, i) => {
    for (const N of NS)
      for (const p of PENALTIES) rows.push(scoreB0(c, geos[i], N, p));
  });
  write(
    `b0-seed${SET}.json`,
    JSON.stringify({ set: SET, tableSha256: tableHash, rows }, null, 1),
  );
  const lines = [
    `# B0 on seed set ${SET} (today's two-step: reducePalette + optimizeColor)`,
    '',
    `Table sha256 ${tableHash}; ${cases.length} cases; each cell is the mean over the cases of a class.`,
    'meanΔE / P95 = area-weighted ΔE00 of the printed prediction to the original colour; floor = N-free reach floor',
    "(min ΔE00 to any candidate); ΔH = mean |ΔH'00|; hue = chroma-weighted CAM16 |Δh| in degrees; pal = palette size",
    'returned; waste = N minus distinct recipes; ramp = largest output jump (input jump in brackets).',
    '',
  ];
  for (const p of PENALTIES) {
    lines.push(`## simplicityPenalty ${p}`, '');
    lines.push(
      '| class | N | meanΔE | P95 | floor | ΔH | hue | pal | waste | mixed | ramp |',
    );
    lines.push('|---|---|---|---|---|---|---|---|---|---|---|');
    for (const cls of CLASS_IDS)
      for (const N of NS) {
        const r = rows.filter(
          (x) => x.cls === cls && x.N === N && x.penalty === p,
        );
        const ramp = r.every((x) => x.rampOutJump !== undefined)
          ? `${fix(mean(r.map((x) => x.rampOutJump!)))} (${fix(mean(r.map((x) => x.rampInJump!)))})`
          : '';
        lines.push(
          `| ${cls} ${CLASS_NAMES[cls]} | ${N} | ${fix(mean(r.map((x) => x.meanDe)))} | ${fix(mean(r.map((x) => x.p95De)))} | ${fix(mean(r.map((x) => x.reachFloorMean)))} | ${fix(mean(r.map((x) => x.meanDH00)))} | ${fix(mean(r.map((x) => x.hueErrDeg)), 1)} | ${fix(mean(r.map((x) => x.paletteSize)), 1)} | ${fix(mean(r.map((x) => x.wasted)), 1)} | ${fix(mean(r.map((x) => x.mixedUsed)), 1)} | ${ramp} |`,
        );
      }
    lines.push('');
  }
  write(`b0-seed${SET}.md`, lines.join('\n'));
});

const share = (g: { reach: number[]; w: number[] }): number =>
  g.reach.reduce((s, x, i) => s + (x <= REPEAT_NOISE_DE00 ? g.w[i] : 0), 0) /
  g.w.reduce((s, x) => s + x, 0);

function mean_w(v: number[], w: number[]): number {
  let s = 0,
    t = 0;
  v.forEach((x, i) => {
    s += x * w[i];
    t += w[i];
  });
  return s / t;
}
