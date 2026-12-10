// Replicated equivalence check of one configuration: REPS independent seeds, per tally the mean z (should be 0) and the
// mean z^2 (should be 1), and Stouffer's combined z = sum z / sqrt(REPS). Env: ONLY (name substring), PHOTONS, REPS.
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';

// vitest swallows console output when Dawn is loaded: also append to LOG
const log = (s: string) => {
  console.log(s);
  if (process.env.LOG) appendFileSync(process.env.LOG, s + '\n');
};
import { createGpuKernel } from '../src/lib/lightmodel/v2/gpu/kernelGpu';
import { nodeGpu } from '../src/lib/lightmodel/v2/gpu/gpuNode';
import {
  compareConfig,
  equivConfigs,
  tallyName,
} from '../tests/helpers/gpuEquiv';

it('gpu equivalence, replicated', async () => {
  const gpu = (await createGpuKernel((await nodeGpu())!))!;
  const photons = Number(process.env.PHOTONS ?? 250_000);
  const reps = Number(process.env.REPS ?? 12);
  for (const c of equivConfigs(photons, 5)) {
    if (!c.name.includes(process.env.ONLY ?? '')) continue;
    const nm = c.input.materials.mut.length;
    const sum = new Map<number, number>();
    const sq = new Map<number, number>();
    for (let r = 0; r < reps; r++) {
      const res = await compareConfig(
        gpu,
        c,
        1000 + r * 2,
        5000 + r * 2,
        photons / 16,
      );
      for (const q of res.zs) {
        sum.set(q.index, (sum.get(q.index) ?? 0) + q.z);
        sq.set(q.index, (sq.get(q.index) ?? 0) + q.z * q.z);
      }
    }
    const rows = [...sum.keys()].map(
      (i) =>
        `${tallyName(i, nm)}:S${(sum.get(i)! / Math.sqrt(reps)).toFixed(1)}/m${(sq.get(i)! / reps).toFixed(1)}`,
    );
    const stouffer = [...sum.keys()].map((i) => sum.get(i)! / Math.sqrt(reps));
    const maxS = Math.max(...stouffer.map(Math.abs));
    const meanSq = [...sq.values()].reduce((a, b) => a + b, 0) / sq.size / reps;
    log(
      `${c.name}: max|Stouffer z|=${maxS.toFixed(2)} mean z^2=${meanSq.toFixed(2)}\n  ${rows.join(' ')}`,
    );
  }
  gpu.destroy();
}, 3_600_000);
