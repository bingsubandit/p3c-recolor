// One bake worker of sims/s1_bake_time.sim.ts: reads a job file, bakes its share of the chunks (round robin), writes
// the recipes. The same `runBakeJob` as the browser's bake worker. Usage:
//   node --import tsx --import ./scripts/rawImports.mjs scripts/s1_bake_part.ts JOB.json INDEX WORKERS OUT.json
import { readFileSync, writeFileSync } from 'node:fs';
import { runBakeJob, type BakeJob } from '../src/lib/lightmodel/bakeCore.ts';

const [file, index, workers, out] = process.argv.slice(2);
const job = JSON.parse(readFileSync(file, 'utf8')) as Omit<
  BakeJob,
  'specs' | 'id'
> & { chunks: BakeJob['specs'][] };
const results: Record<number, unknown> = {};
for (let i = Number(index); i < job.chunks.length; i += Number(workers))
  results[i] = runBakeJob({
    id: i,
    snapshot: job.snapshot,
    specs: job.chunks[i],
    opts: job.opts,
  }).recipes;
writeFileSync(out, JSON.stringify(results));
