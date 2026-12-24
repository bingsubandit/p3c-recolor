// S1 (d): cold bake time of the built-in CMYKW estimate table, split into the serial optics inversion (main thread in
// the browser) and the parallel bake (chunks of 24 recipes over WORKERS processes running the browser worker's job).
// Variant: WORKERS. Pin the cores outside: `taskset -c 0,1 npx vitest ...` for a 2 core device.
// Writes SIM_OUT/s1_time_w<WORKERS>.json and the table's SHA-256 (the table must not depend on WORKERS).
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import {
  BUILTIN_SET,
  ESTIMATE_SLOPE_PHOTONS,
  modelFromSet,
  recipePlanFor,
} from '../src/lib/filaments';
import { ESTIMATE_SEED } from '../src/lib/genericOptics';
import {
  bakeSnapshot,
  DEFAULT_ANGLES,
  type BakeOptions,
} from '../src/lib/lightmodel/bakeCore';
import { BAKE_TARGET_DE00 } from '../src/lib/lightmodel/photonBudget';

const WORKERS = Number(process.env.WORKERS ?? 3);
const OUT = process.env.SIM_OUT ?? '/tmp/s1';
const CHUNK = 24;

const run = (args: string[]) =>
  new Promise<void>((res, rej) => {
    const p = spawn('node', args, { stdio: 'inherit' });
    p.on('exit', (c) => (c === 0 ? res() : rej(new Error(`exit ${c}`))));
  });

it(`s1 bake time, ${WORKERS} workers`, async () => {
  mkdirSync(OUT, { recursive: true });
  const t0 = performance.now();
  const model = modelFromSet(BUILTIN_SET, {
    kernel: 'engine',
    mcTarget: BAKE_TARGET_DE00,
    seed: ESTIMATE_SEED,
  });
  const tInv = performance.now() - t0;
  const specs = recipePlanFor(BUILTIN_SET).specs;
  const chunks = [];
  for (let i = 0; i < specs.length; i += CHUNK)
    chunks.push(specs.slice(i, i + CHUNK));
  const opts: BakeOptions = {
    photons: ESTIMATE_SLOPE_PHOTONS,
    angles: DEFAULT_ANGLES,
    seed: ESTIMATE_SEED,
    engine90: { mcTarget: BAKE_TARGET_DE00 },
  };
  const jobFile = join(OUT, `job_w${WORKERS}.json`);
  writeFileSync(
    jobFile,
    JSON.stringify({ snapshot: bakeSnapshot(model), chunks, opts }),
  );
  const t1 = performance.now();
  await Promise.all(
    Array.from({ length: WORKERS }, (_, i) =>
      run([
        '--import',
        'tsx',
        '--import',
        './scripts/rawImports.mjs',
        'scripts/s1_bake_part.ts',
        jobFile,
        String(i),
        String(WORKERS),
        join(OUT, `part_w${WORKERS}_${i}.json`),
      ]),
    ),
  );
  const tBake = performance.now() - t1;
  const byChunk: unknown[][] = [];
  for (let i = 0; i < WORKERS; i++)
    Object.assign(
      byChunk,
      JSON.parse(readFileSync(join(OUT, `part_w${WORKERS}_${i}.json`), 'utf8')),
    );
  const hash = createHash('sha256')
    .update(JSON.stringify(byChunk.flat()))
    .digest('hex');
  const rec = {
    workers: WORKERS,
    recipes: specs.length,
    inversionS: tInv / 1000,
    bakeS: tBake / 1000,
    totalS: (tInv + tBake) / 1000,
    tableSha256: hash,
  };
  console.log(JSON.stringify(rec));
  writeFileSync(join(OUT, `s1_time_w${WORKERS}.json`), JSON.stringify(rec));
}, 21_600_000);
