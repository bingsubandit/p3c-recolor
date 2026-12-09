// Across-replica equivalence of the GPU and CPU kernels for heavy-tailed tallies, where the within-run sd (from the
// partial sums of a few photons each) is unreliable. Per configuration and tally: REPS independent seeds, the paired
// differences cpu - gpu, and the paired t = mean / (sd / sqrt(REPS)) using the spread of the differences themselves.
// A control with the same machinery: cpu - cpu' (two CPU seeds), which has the same tails and no backend difference.
// A bias would show as |t| of gpu-vs-cpu clearly above the control's. Env: ONLY (name substring), PHOTONS, REPS, SEED0 (seed offset), LOG.
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { createGpuKernel } from '../src/lib/lightmodel/v2/gpu/kernelGpu';
import { nodeGpu } from '../src/lib/lightmodel/v2/gpu/gpuNode';
import { prepareKernel } from '../src/lib/lightmodel/v2/kernel';
import { cpuTallies, equivConfigs, tallyName } from '../tests/helpers/gpuEquiv';

const log = (s: string) => {
  console.log(s);
  if (process.env.LOG) appendFileSync(process.env.LOG, s + '\n');
};
const S0 = Number(process.env.SEED0 ?? 0);
const tstat = (d: number[]) => {
  const n = d.length;
  const m = d.reduce((a, b) => a + b, 0) / n;
  const v = d.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1);
  return v > 0 ? m / Math.sqrt(v / n) : 0;
};

it('gpu vs cpu across replicas', async () => {
  const gpu = (await createGpuKernel((await nodeGpu())!))!;
  const photons = Number(process.env.PHOTONS ?? 250_000);
  const reps = Number(process.env.REPS ?? 32);
  for (const c of equivConfigs(photons, 5)) {
    if (!c.name.includes(process.env.ONLY ?? '')) continue;
    const nm = c.input.materials.mut.length;
    const inputs = Array.from(
      { length: reps },
      (_, r) => prepareKernel({ ...c.input, seed: 7000 + S0 + r }).input,
    );
    const g = await gpu.batchTallies(inputs);
    const a = Array.from({ length: reps }, (_, r) =>
      cpuTallies(c.input, 1000 + S0 + r),
    );
    const b = Array.from({ length: reps }, (_, r) =>
      cpuTallies(c.input, 3000 + S0 + r),
    );
    const len = g[0].length;
    const rows: string[] = [];
    let mg = 0;
    let mc = 0;
    for (let i = 0; i < len; i++) {
      if (i === 5) continue;
      const tg = tstat(a.map((x, r) => x[i] - g[r][i]));
      const tc = tstat(a.map((x, r) => x[i] - b[r][i]));
      mg = Math.max(mg, Math.abs(tg));
      mc = Math.max(mc, Math.abs(tc));
      if (Math.abs(tg) > 2.5 || Math.abs(tc) > 2.5)
        rows.push(
          `${tallyName(i, nm)}: t(cpu-gpu) ${tg.toFixed(1)} t(cpu-cpu') ${tc.toFixed(1)}`,
        );
    }
    log(
      `${c.name}: ${reps} reps x ${photons}: max|t| cpu-gpu ${mg.toFixed(2)}, control cpu-cpu' ${mc.toFixed(2)}${rows.length ? '\n  ' + rows.join('\n  ') : ''}`,
    );
  }
  gpu.destroy();
}, 3_600_000);
