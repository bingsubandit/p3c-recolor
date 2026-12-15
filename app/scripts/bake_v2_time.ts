// Wall time of the v2 bake on a pool of worker processes (node stand-in for the browser worker pool).
// Usage: npx tsx scripts/bake_v2_time.ts [filaments=5,6] [workers=4] [mode=mc|anchor] ; anchor = anchor-recipe correction (2 stages)
// prints one line per filament count.
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import modelJson from '../tests/fixtures/historical/model_cone.json';
import {
  anchorRowsToSolve,
  bakeRecipesV2,
  fitAnchorCorrection,
  runBakeJobV2,
} from '../src/lib/lightmodel/bakeCoreV2';
import type { AnchorRow } from '../src/lib/lightmodel/v2/anchorGp';
import { printableSpecs } from '../src/lib/lightmodel/bakeSpecsV2';
import { modelFromJson } from '../src/lib/lightmodel/model';
import { v1ToV2 } from '../src/lib/lightmodel/v2/model';
import type { ModelV2 } from '../src/lib/lightmodel/v2/types';

// same as defaultPhotons() in lightmodel/bake.ts (not importable in node: it pulls in the ?worker import)
const defaultPhotons = (w: number) =>
  Math.round(Math.min(6000, Math.max(2000, (90 * w * 4000) / 386)) / 100) * 100;
const ANGLES = [90, 60, 30, 10];
function modelFor(n: number, cavity = false): ModelV2 {
  const m = v1ToV2(modelFromJson(modelJson));
  if (cavity) m.interior = { kind: 'cavity' }; // the cell solver needs the physical (cavity) interior
  // a 6th filament: a copy of slot 3 (cost is the same as a distinct filament)
  while (m.filaments.length < n)
    m.filaments.push({
      ...m.filaments[2],
      mut: [...m.filaments[2].mut],
      alb: [...m.filaments[2].alb],
    });
  return m;
}

type Msg =
  | {
      task?: 'bake';
      n: number;
      chunks: number[];
      photons: number;
      correction?: ReturnType<typeof fitAnchorCorrection>;
    }
  | { task: 'anchors'; n: number; rows: { spec: number; angle: number }[] };
if (process.send) {
  process.on('message', (msg: Msg) => {
    const t = performance.now();
    if (msg.task === 'anchors') {
      const specs = anchorRowsToSolve(msg.n).design.specs;
      const r = runBakeJobV2({
        kind: 'anchors',
        model: modelFor(msg.n, true),
        specs,
        rows: msg.rows,
        cell: 'fast',
      }) as { anchorRows: AnchorRow[] };
      process.send!({
        cpuMs: performance.now() - t,
        n: r.anchorRows.length,
        rows: r.anchorRows,
      });
    } else {
      const specs = printableSpecs(msg.n);
      const mine = msg.chunks.flatMap((i) => specs.slice(i * 24, i * 24 + 24));
      const angles = msg.correction ? [90, 60, 30] : ANGLES;
      const out = bakeRecipesV2(modelFor(msg.n, !!msg.correction), mine, {
        photons: msg.photons,
        angles,
        correction: msg.correction,
      });
      process.send!({ cpuMs: performance.now() - t, n: out.length });
    }
    process.exit(0);
  });
} else {
  const counts = (process.argv[2] ?? '5,6').split(',').map(Number);
  const nw = Number(process.argv[3] ?? 4);
  const anchorMode = process.argv[4] === 'anchor';
  const photons = defaultPhotons(nw);
  /** one batch over nw forked workers; returns the messages */
  const batch = (msgs: Msg[]) =>
    Promise.all(
      msgs.map(
        (m) =>
          new Promise<{ cpuMs: number; n: number; rows?: AnchorRow[] }>(
            (resolve) => {
              const c = fork(fileURLToPath(import.meta.url), [], {
                execArgv: ['--import', 'tsx'],
              });
              c.on('message', resolve);
              c.send(m);
            },
          ),
      ),
    );
  for (const n of counts) {
    const total = printableSpecs(n).length;
    const nChunks = Math.ceil(total / 24);
    const t0 = performance.now();
    let cpu = 0;
    let correction: ReturnType<typeof fitAnchorCorrection> | undefined;
    let tAnchor = 0;
    if (anchorMode) {
      const { rows } = anchorRowsToSolve(n);
      const res = await batch(
        Array.from({ length: nw }, (_, w) => ({
          task: 'anchors' as const,
          n,
          rows: rows.filter((_, i) => i % nw === w),
        })),
      );
      cpu += res.reduce((a, r) => a + r.cpuMs, 0);
      const t1 = performance.now();
      correction = fitAnchorCorrection(
        n,
        res.flatMap((r) => r.rows!),
      );
      tAnchor = (t1 - t0) / 1000 + (performance.now() - t1) / 1000;
    }
    const res = await batch(
      Array.from({ length: nw }, (_, w) => ({
        n,
        photons,
        correction,
        chunks: Array.from({ length: nChunks }, (_, i) => i).filter(
          (i) => i % nw === w,
        ),
      })),
    );
    cpu += res.reduce((a, r) => a + r.cpuMs, 0);
    const done = res.reduce((a, r) => a + r.n, 0);
    const wall = (performance.now() - t0) / 1000;
    console.log(
      `bake v2${anchorMode ? ' anchor-correction' : ''}: ${n} filaments, ${done}/${total} recipes, ${anchorMode ? `anchors+fit ${tAnchor.toFixed(1)} s, ` : `${photons} photons, `}${nw} workers: wall ${wall.toFixed(1)} s, cpu ${(cpu / 1000).toFixed(1)} s`,
    );
  }
}
