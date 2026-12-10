// Wall time of the v2 bake on a pool of worker processes (node stand-in for the browser worker pool).
// Usage: npx tsx scripts/bake_v2_time.ts [filaments=5,6] [workers=4] ; prints one line per filament count.
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import modelJson from '../src/assets/model_cone.json';
import { bakeRecipesV2 } from '../src/lib/lightmodel/bakeCoreV2';
import { printableSpecs } from '../src/lib/lightmodel/bakeSpecsV2';
import { modelFromJson } from '../src/lib/lightmodel/model';
import { v1ToV2 } from '../src/lib/lightmodel/v2/model';
import type { ModelV2 } from '../src/lib/lightmodel/v2/types';

// same as defaultPhotons() in lightmodel/bake.ts (not importable in node: it pulls in the ?worker import)
const defaultPhotons = (w: number) =>
  Math.round(Math.min(6000, Math.max(2000, (90 * w * 4000) / 386)) / 100) * 100;
const ANGLES = [90, 60, 30, 10];
function modelFor(n: number): ModelV2 {
  const m = v1ToV2(modelFromJson(modelJson));
  // a 6th filament: a copy of slot 3 (cost is the same as a distinct filament)
  while (m.filaments.length < n)
    m.filaments.push({
      ...m.filaments[2],
      mut: [...m.filaments[2].mut],
      alb: [...m.filaments[2].alb],
    });
  return m;
}

if (process.send) {
  process.on(
    'message',
    (msg: { n: number; chunks: number[]; photons: number }) => {
      const specs = printableSpecs(msg.n);
      const mine = msg.chunks.flatMap((i) => specs.slice(i * 24, i * 24 + 24));
      const t = performance.now();
      const out = bakeRecipesV2(modelFor(msg.n), mine, {
        photons: msg.photons,
        angles: ANGLES,
      });
      process.send!({ cpuMs: performance.now() - t, n: out.length });
      process.exit(0);
    },
  );
} else {
  const counts = (process.argv[2] ?? '5,6').split(',').map(Number);
  const nw = Number(process.argv[3] ?? 4);
  const photons = defaultPhotons(nw);
  for (const n of counts) {
    const total = printableSpecs(n).length;
    const nChunks = Math.ceil(total / 24);
    const t0 = performance.now();
    let done = 0;
    let cpu = 0;
    await Promise.all(
      Array.from(
        { length: nw },
        (_, w) =>
          new Promise<void>((resolve) => {
            const c = fork(fileURLToPath(import.meta.url), [], {
              execArgv: ['--import', 'tsx'],
            });
            c.on('message', (r: { cpuMs: number; n: number }) => {
              done += r.n;
              cpu += r.cpuMs;
              resolve();
            });
            c.send({
              n,
              photons,
              chunks: Array.from({ length: nChunks }, (_, i) => i).filter(
                (i) => i % nw === w,
              ),
            });
          }),
      ),
    );
    const wall = (performance.now() - t0) / 1000;
    console.log(
      `bake v2: ${n} filaments, ${done}/${total} recipes, ${photons} photons, ${nw} workers: wall ${wall.toFixed(1)} s, cpu ${(cpu / 1000).toFixed(1)} s`,
    );
  }
}
